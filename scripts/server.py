import json
import os
import re
import urllib.error
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(ROOT_DIR, "dist")
DEFAULT_AI_URL = os.environ.get("AI_API_URL", "https://api.river.ai/v1/chat/completions")
DEFAULT_AI_KEY = os.environ.get("AI_API_KEY", "rv_vBSIi2QZ-fkdrwCPJL3_YrZgXoO0HJeWKd3_94_hvcs")
DEFAULT_AI_MODEL = os.environ.get("AI_MODEL", "deepseek-ai/DeepSeek-V4.1-Flash")


def strip_code_fences(text: str) -> str:
    text = text.strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", text)
    return match.group(1).strip() if match else text


def analyze_matches_with_ai(payload: dict) -> list:
    api_url = (payload.get("apiUrl") or DEFAULT_AI_URL).strip()
    api_key = (payload.get("apiKey") or DEFAULT_AI_KEY).strip()
    model = (payload.get("model") or DEFAULT_AI_MODEL).strip()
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


class KitongaHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        if self.path != "/api/ai-analyze":
            self.send_error(404, "Not Found")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            payload = json.loads(raw.decode("utf-8"))
            predictions = analyze_matches_with_ai(payload)
            body = json.dumps({"ok": True, "predictions": predictions}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except urllib.error.HTTPError as err:
            err_body = err.read().decode("utf-8", errors="replace")
            body = json.dumps({"ok": False, "error": f"AI API HTTP {err.code}: {err_body[:300]}"}).encode("utf-8")
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as exc:
            body = json.dumps({"ok": False, "error": str(exc)}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    handler = partial(KitongaHandler, directory=DIST_DIR)
    server = ThreadingHTTPServer(("0.0.0.0", port), handler)
    print(f"KITONGA ODDS server running on http://0.0.0.0:{port} (serving dist/ + /api/ai-analyze)")
    server.serve_forever()
