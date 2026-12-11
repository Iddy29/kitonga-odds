/*
 * KITONGA ODDS – server sync layer.
 *
 * The site and admin panel keep their data in localStorage. This script makes
 * the server the source of truth:
 *  - On every page load, site content saved by the admin is pulled from the
 *    server into localStorage (before the page scripts run).
 *  - On the admin page, when a logged-in admin changes a managed key, the
 *    change is pushed to the server so every visitor sees it.
 *  - On the public site, new payments are reported to the server.
 *
 * Load this right after config.js and before any page script.
 */
(function () {
  var PUBLIC_KEYS = ['kitonga-custom-matches', 'kitonga-custom-results', 'kitonga-pricing', 'kitonga-free-package', 'kitonga-n8n-url'];
  var PRIVATE_KEYS = ['kitonga-api-profiles', 'kitonga-ai-config', 'kitonga-payments'];
  var TOKEN_KEY = 'kitonga-admin-token';
  var isAdminPage = !!window.KITONGA_ADMIN_PAGE;

  var nativeSet = Storage.prototype.setItem;
  var nativeRemove = Storage.prototype.removeItem;

  function getToken() { return sessionStorage.getItem(TOKEN_KEY) || ''; }

  // Synchronous fetch so data is in place before page scripts read it.
  function syncGet(url, token) {
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, false);
      if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.send(null);
      return { status: xhr.status, body: xhr.status === 200 ? JSON.parse(xhr.responseText) : null };
    } catch (e) {
      return { status: 0, body: null };
    }
  }

  function applyKeys(keys, data) {
    keys.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(data, k) && data[k] != null) nativeSet.call(localStorage, k, data[k]);
      else nativeRemove.call(localStorage, k);
    });
  }

  var serverOnline = false;
  var token = isAdminPage ? getToken() : '';
  var res = token ? syncGet('/api/admin/store', token) : syncGet('/api/store');

  if (res.status === 401) {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem('kitonga-admin-auth');
    token = '';
    res = syncGet('/api/store');
  }
  if (res.status === 200 && res.body && res.body.ok) {
    serverOnline = true;
    applyKeys(PUBLIC_KEYS, res.body.data || {});
    if (token) applyKeys(PRIVATE_KEYS, res.body.data || {});
    else if (isAdminPage) PRIVATE_KEYS.forEach(function (k) { nativeRemove.call(localStorage, k); });
  }

  function push(key, value) {
    var t = getToken();
    if (!t) return;
    fetch('/api/admin/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
      body: JSON.stringify({ key: key, value: value })
    }).then(function (r) {
      if (r.status === 401) {
        sessionStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem('kitonga-admin-auth');
        alert('Your admin session expired. Please sign in again.');
        location.reload();
      } else if (!r.ok) {
        console.warn('Failed to save ' + key + ' to server (HTTP ' + r.status + ')');
      }
    }).catch(function (e) { console.warn('Failed to save ' + key + ' to server:', e.message); });
  }

  var managed = PUBLIC_KEYS.concat(PRIVATE_KEYS);

  Storage.prototype.setItem = function (key, value) {
    var prev = this === localStorage ? localStorage.getItem(key) : null;
    nativeSet.call(this, key, value);
    if (this !== localStorage || !serverOnline) return;
    if (isAdminPage && managed.indexOf(key) !== -1) {
      push(key, String(value));
    } else if (!isAdminPage && key === 'kitonga-payments') {
      // Report the newest payment entry to the server.
      try {
        var list = JSON.parse(value);
        var prevList = prev ? JSON.parse(prev) : [];
        if (Array.isArray(list) && list.length && list.length >= prevList.length) {
          fetch('/api/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(list[0])
          }).catch(function () {});
        }
      } catch (e) {}
    }
  };

  Storage.prototype.removeItem = function (key) {
    nativeRemove.call(this, key);
    if (this === localStorage && serverOnline && isAdminPage && managed.indexOf(key) !== -1) push(key, null);
  };

  window.KITONGA_SERVER = {
    online: serverOnline,
    getToken: getToken,
    isLoggedIn: function () { return !!getToken(); },
    login: function (password) {
      return fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password })
      }).then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Server error' }; }); })
        .then(function (data) {
          if (data.ok && data.token) {
            sessionStorage.setItem(TOKEN_KEY, data.token);
            sessionStorage.setItem('kitonga-admin-auth', 'yes');
          }
          return data;
        });
    },
    changePassword: function (password) {
      return fetch('/api/admin/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
        body: JSON.stringify({ password: password })
      }).then(function (r) { return r.json(); }).then(function (data) {
        if (data.ok && data.token) sessionStorage.setItem(TOKEN_KEY, data.token);
        return data;
      });
    },
    logout: function () {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem('kitonga-admin-auth');
      PRIVATE_KEYS.forEach(function (k) { nativeRemove.call(localStorage, k); });
    }
  };
})();
