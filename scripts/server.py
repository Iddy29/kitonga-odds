import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(ROOT_DIR, "dist")
DEFAULT_AI_URL = os.environ.get("AI_API_URL", "https://api.river.ai/v1/chat/completions")
DEFAULT_AI_KEY = os.environ.get("AI_API_KEY", "rv_vBSIi2QZ-fkdrwCPJL3_YrZgXoO0HJeWKd3_94_hvcs")
DEFAULT_AI_MODEL = os.environ.get("AI_MODEL", "deepseek-ai/DeepSeek-V4.1-Flash")

# ---------------------------------------------------------------------------
# Admin panel storage + auth
# ---------------------------------------------------------------------------
# DATA_DIR should point at a persistent location in production
# (e.g. a Render persistent disk mounted at /var/data). On Render's free plan
# the filesystem is wiped on every deploy/restart.
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(ROOT_DIR, "data"))
STORE_FILE = os.path.join(DATA_DIR, "store.json")
ADMIN_FILE = os.path.join(DATA_DIR, "admin.json")
TOKEN_TTL_SECONDS = 12 * 60 * 60
MAX_BODY_BYTES = 4 * 1024 * 1024

# Keys every visitor can read (site content managed in the admin panel).
PUBLIC_KEYS = {
    "kitonga-custom-matches",
    "kitonga-custom-results",
    "kitonga-pricing",
    "kitonga-free-package",
    "kitonga-n8n-url",
}
# Keys only a logged-in admin can read (contain API keys / customer contacts).
PRIVATE_KEYS = {
    "kitonga-api-profiles",
    "kitonga-ai-config",
    "kitonga-payments",
}
ALL_KEYS = PUBLIC_KEYS | PRIVATE_KEYS

# Default admin password (stored only as a salted PBKDF2 hash, since this repo is
# public). Used when ADMIN_PASSWORD is not set and the password has not been
# changed in the admin panel.
DEFAULT_PW_SALT = "0d2dfb7bb7423535dbe850f50ff23103"
DEFAULT_PW_HASH = "483671ff7285379f081f9f7393318a362cdd99e7afe12dc4f4921491088dcda7"

_lock = threading.Lock()


def _read_json(path: str, fallback):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return fallback


def _write_json(path: str, data) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False)
    os.replace(tmp, path)


def load_store() -> dict:
    data = _read_json(STORE_FILE, {})
    return data if isinstance(data, dict) else {}


def save_store_key(key: str, value) -> None:
    with _lock:
        store = load_store()
        if value is None:
            store.pop(key, None)
        else:
            store[key] = value
        _write_json(STORE_FILE, store)


def load_admin() -> dict:
    with _lock:
        data = _read_json(ADMIN_FILE, {})
        if not isinstance(data, dict):
            data = {}
        if not data.get("secret"):
            data["secret"] = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
            _write_json(ADMIN_FILE, data)
        return data


def _hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()


def check_password(password: str) -> bool:
    admin = load_admin()
    if admin.get("pw_hash") and admin.get("pw_salt"):
        return hmac.compare_digest(_hash_password(password, admin["pw_salt"]), admin["pw_hash"])
    expected = os.environ.get("ADMIN_PASSWORD")
    if expected:
        return hmac.compare_digest(password.encode("utf-8"), expected.encode("utf-8"))
    return hmac.compare_digest(_hash_password(password, DEFAULT_PW_SALT), DEFAULT_PW_HASH)


def set_password(password: str) -> None:
    admin = load_admin()
    salt = secrets.token_hex(16)
    admin["pw_salt"] = salt
    admin["pw_hash"] = _hash_password(password, salt)
    with _lock:
        _write_json(ADMIN_FILE, admin)


def _signing_key() -> bytes:
    admin = load_admin()
    # Including the password hash means changing the password logs out old sessions.
    fingerprint = admin.get("pw_hash") or os.environ.get("ADMIN_PASSWORD") or DEFAULT_PW_HASH
    return (admin["secret"] + ":" + fingerprint).encode("utf-8")


def make_token() -> str:
    exp = str(int(time.time()) + TOKEN_TTL_SECONDS)
    sig = hmac.new(_signing_key(), exp.encode("utf-8"), hashlib.sha256).hexdigest()
    return exp + "." + sig


def verify_token(token: str) -> bool:
    try:
        exp, sig = token.split(".", 1)
        if int(exp) < time.time():
            return False
    except (ValueError, AttributeError):
        return False
    expected = hmac.new(_signing_key(), exp.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, expected)


# ---------------------------------------------------------------------------
# AI analysis
# ---------------------------------------------------------------------------
def strip_code_fences(text: str) -> str:
    text = text.strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
    return match.group(1).strip() if match else text


def resolve_ai_config(payload: dict) -> tuple:
    """Use the caller's key only if they supplied one; otherwise use the
    admin-saved config (or env defaults) and never send the server's key to a
    caller-chosen URL."""
    if (payload.get("apiKey") or "").strip():
        return (
            (payload.get("apiUrl") or DEFAULT_AI_URL).strip(),
            payload["apiKey"].strip(),
            (payload.get("model") or DEFAULT_AI_MODEL).strip(),
        )
    saved = {}
    try:
        saved = json.loads(load_store().get("kitonga-ai-config") or "{}") or {}
    except ValueError:
        saved = {}
    if saved.get("apiKey"):
        return (
            saved.get("apiUrl") or DEFAULT_AI_URL,
            saved["apiKey"],
            saved.get("model") or DEFAULT_AI_MODEL,
        )
    return DEFAULT_AI_URL, DEFAULT_AI_KEY, (payload.get("model") or DEFAULT_AI_MODEL).strip()


def analyze_matches_with_ai(payload: dict) -> list:
    api_url, api_key, model = resolve_ai_config(payload)
    matches = payload.get("matches") or []
    if not matches:
        return []

    fixture_lines = []
    for idx, m in enumerate(matches):
        home = m.get("home", {})
        away = m.get("away", {})
        home_name = home.get("name") if isinstance(home, dict) else str(home)
        away_name = away.get("name") if isinstance(away, dict) else str(away)
        fixture_lines.append(
            f"{idx}. [{m.get('league', 'Football')}] {home_name} vs {away_name} (Kickoff {m.get('time', '00:00')} UTC)"
        )

    system_prompt = (
        "Wewe ni mchambuzi mahiri wa soka na mtaalamu wa kutabiri matokeo na odds. "
        "Kwa kila mechi uliyopewa:\n"
        "1. Tabiri timu itakayoshinda au chaguo bora la ushindi kwa Kiswahili cha kawaida (mfano: 'Arsenal Kushinda', 'Inter Milan Kushinda au Sare', 'Timu Zote Kufunga (GG)').\n"
        "2. Toa decimal odds halisi zinazoendana na uwezekano wa matokeo hayo (mfano: '1.72', '1.95', '2.10').\n"
        "3. Andika uchambuzi ulioelezewa vizuri sana kwa Kiswahili cha kawaida na rahisi kueleweka (maneno 110-160), ukigawanywa katika aya 3 fupi zilizotenganishwa na \\n\\n:\n"
        "   - Hali ya Timu: Linganisha ubora wa sasa wa timu zote mbili, faida ya uwanja wa nyumbani/ugenini, na mwenendo wao wa kufunga na kulinda.\n"
        "   - Mbinu za Mechi: Eleza namna mbinu zao zinavyokutana uwanjani (kumiliki mpira, mashambulizi ya kushtukiza, mipira ya adhabu, au udhaifu wa ulinzi).\n"
        "   - Utabiri na Thamani ya Odds: Eleza wazi kwa nini timu uliyoitabiri itashinda na kwa nini odds hizo zina thamani nzuri.\n"
        "Jibu KWA JSON array pekee yenye objects zenye keys hizi: "
        '"index" (number), "pick" (string), "odds" (string), "analysis" (string).'
    )
    user_prompt = "Analyze these daily matches and predict the winner and analysis for each:\n" + "\n".join(fixture_lines)

    req_body = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.4,
    }).encode("utf-8")

    req = urllib.request.Request(
        api_url,
        data=req_body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "KitongaOdds/1.0",
        },
        method="POST",
    )

    with urllib.request.urlopen(req, timeout=90) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    content = data["choices"][0]["message"]["content"]
    cleaned = strip_code_fences(content)
    parsed = json.loads(cleaned)
    if isinstance(parsed, dict) and "predictions" in parsed:
        parsed = parsed["predictions"]
    return parsed if isinstance(parsed, list) else []


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------
class KitongaHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        super().end_headers()

    # -- helpers --------------------------------------------------------
    def _send_json(self, status: int, obj) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length > MAX_BODY_BYTES:
            raise ValueError("Request body too large")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        data = json.loads(raw.decode("utf-8") or "{}")
        return data if isinstance(data, dict) else {}

    def _is_admin(self) -> bool:
        auth = self.headers.get("Authorization", "")
        return auth.startswith("Bearer ") and verify_token(auth[7:].strip())

    # -- routes ---------------------------------------------------------
    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path.rstrip("/") in ("/admin", "/login"):
            self.send_response(302)
            self.send_header("Location", "/admin.html")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/store":
            store = load_store()
            return self._send_json(200, {"ok": True, "data": {k: v for k, v in store.items() if k in PUBLIC_KEYS}})
        if path == "/api/admin/store":
            if not self._is_admin():
                return self._send_json(401, {"ok": False, "error": "Unauthorized"})
            store = load_store()
            return self._send_json(200, {"ok": True, "data": {k: v for k, v in store.items() if k in ALL_KEYS}})
        if path == "/api/admin/check":
            return self._send_json(200 if self._is_admin() else 401, {"ok": self._is_admin()})
        if path.startswith("/api/"):
            return self._send_json(404, {"ok": False, "error": "Not Found"})
        return super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/ai-analyze":
                return self._handle_ai(self._read_body())

            if path == "/api/admin/login":
                body = self._read_body()
                time.sleep(0.4)  # slow down brute-force attempts
                if check_password(str(body.get("password", ""))):
                    return self._send_json(200, {"ok": True, "token": make_token()})
                return self._send_json(401, {"ok": False, "error": "Incorrect password"})

            if path == "/api/admin/password":
                if not self._is_admin():
                    return self._send_json(401, {"ok": False, "error": "Unauthorized"})
                new_pw = str(self._read_body().get("password", "")).strip()
                if len(new_pw) < 6:
                    return self._send_json(400, {"ok": False, "error": "Password must be at least 6 characters"})
                set_password(new_pw)
                return self._send_json(200, {"ok": True, "token": make_token()})

            if path == "/api/admin/store":
                if not self._is_admin():
                    return self._send_json(401, {"ok": False, "error": "Unauthorized"})
                body = self._read_body()
                key = body.get("key")
                value = body.get("value")
                if key not in ALL_KEYS:
                    return self._send_json(400, {"ok": False, "error": "Unknown key"})
                if value is not None and not isinstance(value, str):
                    return self._send_json(400, {"ok": False, "error": "Value must be a string"})
                save_store_key(key, value)
                return self._send_json(200, {"ok": True})

            if path == "/api/payments":
                body = self._read_body()
                entry = {
                    k: str(body.get(k, ""))[:120]
                    for k in ("date", "method", "contact", "amount", "time")
                }
                if not entry["contact"]:
                    return self._send_json(400, {"ok": False, "error": "Missing contact"})
                with _lock:
                    store = load_store()
                    try:
                        payments = json.loads(store.get("kitonga-payments") or "[]")
                    except ValueError:
                        payments = []
                    payments.insert(0, entry)
                    store["kitonga-payments"] = json.dumps(payments[:1000])
                    _write_json(STORE_FILE, store)
                return self._send_json(200, {"ok": True})

            return self._send_json(404, {"ok": False, "error": "Not Found"})
        except ValueError as exc:
            return self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:
            return self._send_json(500, {"ok": False, "error": str(exc)})

    def _handle_ai(self, payload: dict):
        try:
            predictions = analyze_matches_with_ai(payload)
            self._send_json(200, {"ok": True, "predictions": predictions})
        except urllib.error.HTTPError as err:
            err_body = err.read().decode("utf-8", errors="replace")
            self._send_json(502, {"ok": False, "error": f"AI API HTTP {err.code}: {err_body[:300]}"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    handler = partial(KitongaHandler, directory=DIST_DIR)
    server = ThreadingHTTPServer(("0.0.0.0", port), handler)
    if not os.environ.get("ADMIN_PASSWORD") and not load_admin().get("pw_hash"):
        print("Admin login uses the built-in default password (set ADMIN_PASSWORD to override).")
    print(f"KITONGA ODDS server running on http://0.0.0.0:{port} (serving dist/ + /api/*)")
    print(f"Admin data directory: {DATA_DIR}")
    server.serve_forever()
