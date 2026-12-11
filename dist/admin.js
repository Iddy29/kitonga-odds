(function () {
  const esc = (str) => String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  let activeTab = 'matches';
  let editingIndex = -1;
  let editingApiIndex = -1;

  function getAdminPin() {
    return localStorage.getItem('kitonga-admin-pin') || 'admin123';
  }

  function getAiConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem('kitonga-ai-config') || 'null');
      if (saved && saved.apiUrl) return saved;
    } catch {}
    const cfg = window.KITONGA_CONFIG || {};
    return {
      apiUrl: cfg.aiApiUrl || 'https://api.river.ai/v1/chat/completions',
      apiKey: cfg.aiApiKey || '',
      model: cfg.aiModel || 'deepseek-ai/DeepSeek-V4.1-Flash'
    };
  }

  function getApiProfiles() {
    try {
      const saved = JSON.parse(localStorage.getItem('kitonga-api-profiles') || 'null');
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {}
    const ai = getAiConfig();
    return [
      {
        name: 'River.ai (Default Analysis)',
        type: 'analysis',
        apiUrl: ai.apiUrl,
        apiKey: ai.apiKey,
        model: ai.model,
        active: true
      },
      {
        name: 'n8n Daily Matches & Odds',
        type: 'odds',
        apiUrl: (window.KITONGA_CONFIG && window.KITONGA_CONFIG.n8nWebhookUrl) || 'http://localhost:5678/webhook/daily-matches',
        apiKey: '',
        model: '',
        active: true
      }
    ];
  }

  function saveApiProfiles(list) {
    localStorage.setItem('kitonga-api-profiles', JSON.stringify(list));
  }

  function getFreePackage() {
    try {
      const saved = JSON.parse(localStorage.getItem('kitonga-free-package') || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch {}
    return { enabled: false, count: '0', label: 'Free pick', summary: 'Preview free daily match picks before unlocking the full package.' };
  }

  function saveFreePackage(pkg) {
    localStorage.setItem('kitonga-free-package', JSON.stringify(pkg));
  }

  async function runAiAnalysis(targetMatches) {
    const ai = getAiConfig();
    const res = await fetch('/api/ai-analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiUrl: ai.apiUrl,
        apiKey: ai.apiKey,
        model: ai.model,
        matches: targetMatches
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'AI analysis failed');
    return data.predictions || [];
  }

  const server = window.KITONGA_SERVER;

  function isAuthed() {
    if (server && server.online) return server.isLoggedIn();
    return sessionStorage.getItem('kitonga-admin-auth') === 'yes';
  }

  function renderAdmin(page, app) {
    if (!isAuthed()) {
      page.innerHTML =
        app.header('Admin Panel', 'Sign in to manage daily matches, winning picks, results, pricing, and n8n settings.') +
        '<div class="page-body">' +
        '<form class="admin-login" id="admin-login-form">' +
        '<h2 style="font-size:1.75rem;margin-bottom:10px">Admin Sign In</h2>' +
        '<p style="color:var(--muted);font-size:.88rem;margin-bottom:14px">' +
        (server && server.online
          ? 'Enter the admin password. Changes you make here are saved on the server and shown to every visitor.'
          : 'Server not detected – running in local-only mode (changes stay in this browser). Default PIN: <code>admin123</code>.') +
        '</p>' +
        '<div class="admin-field"><label for="admin-pin-input">Admin Password</label>' +
        '<input class="admin-input" id="admin-pin-input" type="password" placeholder="Enter admin password" autocomplete="current-password" required></div>' +
        '<p id="admin-login-err" style="color:#ff8f8f;font-size:.85rem;margin:8px 0 0;display:none">Incorrect password.</p>' +
        '<div class="admin-actions"><button class="btn" type="submit" id="admin-login-btn">Sign In</button></div>' +
        '</form></div>';

      page.querySelector('#admin-login-form').onsubmit = async (e) => {
        e.preventDefault();
        const val = page.querySelector('#admin-pin-input').value;
        const errEl = page.querySelector('#admin-login-err');
        const btn = page.querySelector('#admin-login-btn');
        errEl.style.display = 'none';
        if (server && server.online) {
          btn.disabled = true;
          btn.textContent = 'Signing in…';
          try {
            const data = await server.login(val);
            if (data.ok) {
              // Reload so the server's private admin data (API keys, payments) is loaded.
              location.reload();
              return;
            }
            errEl.textContent = data.error || 'Incorrect password.';
          } catch (err) {
            errEl.textContent = 'Could not reach server: ' + err.message;
          }
          errEl.style.display = 'block';
          btn.disabled = false;
          btn.textContent = 'Sign In';
          return;
        }
        if (val === getAdminPin()) {
          sessionStorage.setItem('kitonga-admin-auth', 'yes');
          renderAdmin(page, app);
        } else {
          errEl.style.display = 'block';
        }
      };
      return;
    }

    const matches = app.getMatches();
    const results = app.getResults();
    const pricing = app.getPricing();
    const freePkg = getFreePackage();
    const apiProfiles = getApiProfiles();
    const payments = app.getPayments();
    const isUnlocked = app.isUnlocked();
    const hasCustomMatches = !!localStorage.getItem('kitonga-custom-matches');

    const tabsHtml = [
      ['matches', 'Matches & Picks (' + matches.length + ')'],
      ['results', 'Results (' + results.length + ')'],
      ['pricing', 'Packages & Payments (' + payments.length + ')'],
      ['apis', 'APIs & Exchange (' + apiProfiles.length + ')'],
      ['settings', 'Admin Security']
    ].map(([id, label]) =>
      '<button class="filter" type="button" data-admin-tab="' + id + '" aria-pressed="' + (activeTab === id) + '">' + label + '</button>'
    ).join('');

    const statsHtml =
      '<div class="admin-stats">' +
      '<div class="admin-stat"><span>Active Matches</span><strong>' + matches.length + '</strong></div>' +
      '<div class="admin-stat"><span>Package Price</span><strong>' + esc(pricing.price) + '</strong></div>' +
      '<div class="admin-stat"><span>Today’s Payments</span><strong>' + payments.length + '</strong></div>' +
      '<div class="admin-stat"><span>Browser Access</span><strong>' + (isUnlocked ? 'Unlocked' : 'Locked') + '</strong></div>' +
      '</div>';

    let bodyHtml = '';

    if (activeTab === 'matches') {
      const m = editingIndex >= 0 && matches[editingIndex] ? matches[editingIndex] : null;
      bodyHtml =
        '<div class="admin-panel">' +
        '<h2>' + (m ? 'Edit Match #' + (editingIndex + 1) : 'Add New Match') + '</h2>' +
        '<form class="admin-form" id="admin-match-form">' +
        '<div class="admin-field"><label>League</label><input class="admin-input" name="league" value="' + esc(m ? m.league : 'Premier League') + '" required></div>' +
        '<div class="admin-field"><label>Kickoff (UTC)</label><input class="admin-input" name="time" value="' + esc(m ? m.time : '19:00') + '" placeholder="HH:MM" required></div>' +
        '<div class="admin-field"><label>Home Team</label><input class="admin-input" name="homeName" value="' + esc(m ? m.home.name : '') + '" placeholder="e.g. Arsenal" required></div>' +
        '<div class="admin-field"><label>Home Logo URL</label><input class="admin-input" name="homeLogo" value="' + esc(m ? m.home.logo : '') + '" placeholder="https://..."></div>' +
        '<div class="admin-field"><label>Away Team</label><input class="admin-input" name="awayName" value="' + esc(m ? m.away.name : '') + '" placeholder="e.g. Chelsea" required></div>' +
        '<div class="admin-field"><label>Away Logo URL</label><input class="admin-input" name="awayLogo" value="' + esc(m ? m.away.logo : '') + '" placeholder="https://..."></div>' +
        '<div class="admin-field"><label>Winning Pick (Paid)</label><input class="admin-input" name="pick" value="' + esc(m ? m.pick : '') + '" placeholder="e.g. Arsenal to win" required></div>' +
        '<div class="admin-field"><label>Decimal Odds (Paid)</label><input class="admin-input" name="odds" value="' + esc(m ? m.odds : '1.85') + '" required></div>' +
        '<div class="admin-field full"><label>Match Analysis (Paid)</label><textarea class="admin-textarea" name="analysis" required>' + esc(m ? m.analysis : '') + '</textarea></div>' +
        '<div class="admin-field full"><div class="admin-actions">' +
        '<button class="btn" type="submit">' + (m ? 'Save Match Changes' : 'Add Match') + '</button>' +
        (m ? '<button class="btn outline" type="button" id="cancel-edit-match">Cancel Edit</button>' : '') +
        '<button class="btn outline" type="button" id="admin-ai-analyze-all">AI Analyze & Predict All</button>' +
        '<button class="btn outline" type="button" id="admin-sync-live">Sync n8n / Live Feed</button>' +
        (hasCustomMatches ? '<button class="btn danger sm" type="button" id="admin-reset-matches">Reset to Live Feed</button>' : '') +
        '<span id="ai-admin-status" style="color:var(--lime);font-size:.86rem"></span>' +
        '</div></div></form></div>' +
        '<div class="history-panel"><table><thead><tr>' +
        '<th>Time</th><th>League</th><th>Match</th><th>Winning Pick</th><th>Odds</th><th>Access</th><th>Actions</th>' +
        '</tr></thead><tbody>' +
        matches.map((item, idx) =>
          '<tr>' +
          '<td>' + esc(item.time) + '</td>' +
          '<td>' + esc(item.league) + '</td>' +
          '<td><strong>' + esc(item.home.name) + ' vs ' + esc(item.away.name) + '</strong></td>' +
          '<td>' + esc(item.pick) + '</td>' +
          '<td><strong>' + esc(item.odds) + '</strong></td>' +
          '<td><button class="btn ' + (item.isFree ? '' : 'outline') + ' sm" type="button" data-toggle-free="' + idx + '">' + (item.isFree ? 'Free' : 'Paid') + '</button></td>' +
          '<td><div style="display:flex;gap:6px">' +
          '<button class="btn outline sm" type="button" data-ai-match="' + idx + '">AI</button>' +
          '<button class="btn outline sm" type="button" data-edit-match="' + idx + '">Edit</button>' +
          '<button class="btn danger sm" type="button" data-del-match="' + idx + '">Delete</button>' +
          '</div></td></tr>'
        ).join('') +
        '</tbody></table></div>';
    } else if (activeTab === 'results') {
      bodyHtml =
        '<div class="admin-panel">' +
        '<h2>Add Settled Result</h2>' +
        '<form class="admin-form" id="admin-result-form">' +
        '<div class="admin-field"><label>Date</label><input class="admin-input" name="date" value="Nov 25" required></div>' +
        '<div class="admin-field"><label>Match</label><input class="admin-input" name="match" placeholder="Arsenal vs Brighton" required></div>' +
        '<div class="admin-field"><label>Selection</label><input class="admin-input" name="pick" placeholder="Arsenal to win" required></div>' +
        '<div class="admin-field"><label>Odds</label><input class="admin-input" name="odds" value="1.80" required></div>' +
        '<div class="admin-field"><label>Score</label><input class="admin-input" name="score" placeholder="2–1" required></div>' +
        '<div class="admin-field"><label>Status</label><select class="admin-select" name="status"><option value="Won">Won</option><option value="Lost">Lost</option><option value="Void">Void</option></select></div>' +
        '<div class="admin-field full"><div class="admin-actions"><button class="btn" type="submit">Add Result</button></div></div>' +
        '</form></div>' +
        '<div class="history-panel"><table><thead><tr><th>Date</th><th>Match</th><th>Selection</th><th>Odds</th><th>Score</th><th>Result</th><th>Action</th></tr></thead><tbody>' +
        results.map((r, idx) =>
          '<tr><td>' + esc(r.date) + '</td><td><strong>' + esc(r.match) + '</strong></td><td>' + esc(r.pick) + '</td><td>' + esc(r.odds) + '</td><td>' + esc(r.score) + '</td>' +
          '<td><span class="result ' + esc(r.status.toLowerCase()) + '">' + esc(r.status) + '</span></td>' +
          '<td><button class="btn danger sm" type="button" data-del-result="' + idx + '">Delete</button></td></tr>'
        ).join('') +
        '</tbody></table></div>';
    } else if (activeTab === 'pricing') {
      bodyHtml =
        '<div class="admin-panel">' +
        '<h2>Free Daily Package</h2>' +
        '<form class="admin-form" id="admin-free-form">' +
        '<div class="admin-field"><label>Enable Free Daily Package</label><select class="admin-select" name="enabled">' +
        '<option value="yes"' + (freePkg.enabled ? ' selected' : '') + '>Yes · Show Free Picks</option>' +
        '<option value="no"' + (!freePkg.enabled ? ' selected' : '') + '>No · All Picks Require Payment</option>' +
        '</select></div>' +
        '<div class="admin-field"><label>Free Daily Matches Count</label><select class="admin-select" name="count">' +
        ['0', '1', '2', '3', '5', 'all'].map((n) => '<option value="' + n + '"' + (String(freePkg.count) === n ? ' selected' : '') + '>' + (n === 'all' ? 'All Matches Free' : n + ' Free Match' + (n === '1' ? '' : 'es')) + '</option>').join('') +
        '</select></div>' +
        '<div class="admin-field"><label>Free Tag / Label</label><input class="admin-input" name="label" value="' + esc(freePkg.label || 'Free pick') + '" required></div>' +
        '<div class="admin-field full"><label>Free Package Description</label><input class="admin-input" name="summary" value="' + esc(freePkg.summary || '') + '" required></div>' +
        '<div class="admin-field full"><div class="admin-actions"><button class="btn" type="submit">Save Free Daily Package</button></div></div>' +
        '</form></div>' +
        '<div class="admin-panel">' +
        '<h2>Paid Daily Package</h2>' +
        '<form class="admin-form" id="admin-pricing-form">' +
        '<div class="admin-field"><label>Package Title</label><input class="admin-input" name="title" value="' + esc(pricing.title) + '" required></div>' +
        '<div class="admin-field"><label>Price Display</label><input class="admin-input" name="price" value="' + esc(pricing.price) + '" required></div>' +
        '<div class="admin-field full"><label>Package Summary</label><input class="admin-input" name="summary" value="' + esc(pricing.summary) + '" required></div>' +
        '<div class="admin-field full"><div class="admin-actions">' +
        '<button class="btn" type="submit">Save Paid Package</button>' +
        '<button class="btn outline" type="button" id="admin-toggle-lock">' + (isUnlocked ? 'Lock Site (Test Paywall)' : 'Unlock Site Now') + '</button>' +
        '</div></div></form></div>' +
        '<div class="admin-panel"><h2>Payment Log</h2>' +
        (payments.length
          ? '<div class="history-panel"><table><thead><tr><th>Date</th><th>Method</th><th>Phone / Email</th><th>Amount</th><th>Time</th></tr></thead><tbody>' +
            payments.map((p) => '<tr><td>' + esc(p.date) + '</td><td>' + esc(p.method) + '</td><td><strong>' + esc(p.contact) + '</strong></td><td>' + esc(p.amount) + '</td><td>' + esc(p.time) + '</td></tr>').join('') +
            '</tbody></table></div>'
          : '<p style="color:var(--muted)">No payments recorded yet in this browser.</p>') +
        '</div>';
    } else if (activeTab === 'apis') {
      const apiItem = editingApiIndex >= 0 && apiProfiles[editingApiIndex] ? apiProfiles[editingApiIndex] : null;
      bodyHtml =
        '<div class="admin-panel">' +
        '<h2>' + (apiItem ? 'Edit API Profile' : 'Add Analysis / Betting / Odds API') + '</h2>' +
        '<form class="admin-form" id="admin-api-form">' +
        '<div class="admin-field"><label>Provider Name</label><input class="admin-input" name="name" value="' + esc(apiItem ? apiItem.name : '') + '" placeholder="e.g. River.ai, Groq, OpenAI, Odds API" required></div>' +
        '<div class="admin-field"><label>API Type</label><select class="admin-select" name="type">' +
        '<option value="analysis"' + (!apiItem || apiItem.type === 'analysis' ? ' selected' : '') + '>Analysis & Winner Prediction AI</option>' +
        '<option value="odds"' + (apiItem && apiItem.type === 'odds' ? ' selected' : '') + '>Betting / Odds & Matches Feed (n8n)</option>' +
        '</select></div>' +
        '<div class="admin-field full"><label>Endpoint URL</label><input class="admin-input" name="apiUrl" value="' + esc(apiItem ? apiItem.apiUrl : '') + '" placeholder="https://api.river.ai/v1/chat/completions" required></div>' +
        '<div class="admin-field"><label>API Key (optional for public/n8n)</label><input class="admin-input" name="apiKey" type="password" value="' + esc(apiItem ? apiItem.apiKey : '') + '" placeholder="rv_... or sk-..."></div>' +
        '<div class="admin-field"><label>Model Name (for AI Analysis)</label><input class="admin-input" name="model" value="' + esc(apiItem ? apiItem.model : 'deepseek-ai/DeepSeek-V4.1-Flash') + '" placeholder="e.g. deepseek-ai/DeepSeek-V4.1-Flash"></div>' +
        '<div class="admin-field full"><div class="admin-actions">' +
        '<button class="btn" type="submit">' + (apiItem ? 'Save API Profile' : 'Add API Profile') + '</button>' +
        (apiItem ? '<button class="btn outline" type="button" id="cancel-edit-api">Cancel</button>' : '') +
        '</div></div></form></div>' +
        '<div class="history-panel"><table><thead><tr><th>Provider</th><th>Type</th><th>Endpoint URL</th><th>Model</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
        apiProfiles.map((p, idx) =>
          '<tr>' +
          '<td><strong>' + esc(p.name) + '</strong></td>' +
          '<td>' + (p.type === 'odds' ? 'Betting / Odds Feed' : 'AI Analysis') + '</td>' +
          '<td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.apiUrl) + '</td>' +
          '<td>' + esc(p.model || '—') + '</td>' +
          '<td><span class="result ' + (p.active ? 'won' : 'void') + '">' + (p.active ? 'Active' : 'Standby') + '</span></td>' +
          '<td><div style="display:flex;gap:6px">' +
          (!p.active ? '<button class="btn sm" type="button" data-activate-api="' + idx + '">Use This API</button>' : '') +
          '<button class="btn outline sm" type="button" data-edit-api="' + idx + '">Edit</button>' +
          '<button class="btn danger sm" type="button" data-del-api="' + idx + '">Delete</button>' +
          '</div></td></tr>'
        ).join('') +
        '</tbody></table></div>';
    } else if (activeTab === 'settings') {
      bodyHtml =
        '<div class="admin-panel">' +
        '<h2>Admin Security & Reset</h2>' +
        '<form class="admin-form" id="admin-settings-form">' +
        '<div class="admin-field"><label>New Admin Password (min 6 characters)</label><input class="admin-input" name="newPin" type="password" placeholder="New password" autocomplete="new-password"></div>' +
        '<div class="admin-field"><label>Confirm New Password</label><input class="admin-input" name="confirmPin" type="password" placeholder="Repeat new password" autocomplete="new-password"></div>' +
        '<div class="admin-field full"><p id="admin-pw-status" style="margin:0;font-size:.86rem;color:var(--lime)"></p></div>' +
        '<div class="admin-field full"><div class="admin-actions">' +
        '<button class="btn" type="submit">Save Password</button>' +
        '<button class="btn outline" type="button" id="admin-logout">Sign Out</button>' +
        '<button class="btn danger" type="button" id="admin-factory-reset">' + (server && server.online ? 'Reset All Site Data' : 'Reset All Local Data') + '</button>' +
        '</div></div></form></div>';
    }

    page.innerHTML =
      app.header('Admin Panel', 'Manage daily matches, winning picks, odds, analysis, results, pricing, and n8n API settings.') +
      '<div class="page-body">' + statsHtml + '<div class="admin-tabs">' + tabsHtml + '</div>' + bodyHtml + '</div>';

    page.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.adminTab;
        editingIndex = -1;
        renderAdmin(page, app);
      };
    });

    if (activeTab === 'matches') {
      page.querySelector('#admin-match-form').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const list = app.getMatches().slice();
        const existing = editingIndex >= 0 ? list[editingIndex] : null;
        const entry = {
          league: fd.get('league').trim(),
          time: fd.get('time').trim(),
          home: {
            name: fd.get('homeName').trim(),
            initials: existing && existing.home.name === fd.get('homeName').trim() ? existing.home.initials : '',
            color: existing ? existing.home.color : '#2b5f42',
            logo: fd.get('homeLogo').trim()
          },
          away: {
            name: fd.get('awayName').trim(),
            initials: existing && existing.away.name === fd.get('awayName').trim() ? existing.away.initials : '',
            color: existing ? existing.away.color : '#24569c',
            logo: fd.get('awayLogo').trim()
          },
          pick: fd.get('pick').trim(),
          odds: fd.get('odds').trim(),
          analysis: fd.get('analysis').trim(),
          isFree: existing ? !!existing.isFree : false
        };
        if (editingIndex >= 0) list[editingIndex] = entry;
        else list.unshift(entry);
        app.saveCustomMatches(list);
        editingIndex = -1;
        renderAdmin(page, app);
      };

      page.querySelector('#cancel-edit-match')?.addEventListener('click', () => {
        editingIndex = -1;
        renderAdmin(page, app);
      });

      page.querySelector('#admin-sync-live')?.addEventListener('click', async () => {
        localStorage.removeItem('kitonga-custom-matches');
        await app.syncLive();
        editingIndex = -1;
        renderAdmin(page, app);
      });

      page.querySelector('#admin-ai-analyze-all')?.addEventListener('click', async () => {
        const statusEl = page.querySelector('#ai-admin-status');
        const list = app.getMatches().slice();
        if (!list.length) return;
        statusEl.textContent = 'Running AI analysis on ' + list.length + ' matches…';
        try {
          const preds = await runAiAnalysis(list);
          for (const p of preds) {
            const idx = Number(p.index);
            if (list[idx]) {
              if (p.pick) list[idx].pick = String(p.pick);
              if (p.odds) list[idx].odds = String(p.odds);
              if (p.analysis) list[idx].analysis = String(p.analysis);
            }
          }
          app.saveCustomMatches(list);
          renderAdmin(page, app);
        } catch (err) {
          statusEl.textContent = 'AI Error: ' + err.message;
        }
      });

      page.querySelectorAll('[data-ai-match]').forEach((btn) => {
        btn.onclick = async () => {
          const idx = Number(btn.dataset.aiMatch);
          const list = app.getMatches().slice();
          const target = list[idx];
          if (!target) return;
          const statusEl = page.querySelector('#ai-admin-status');
          statusEl.textContent = 'Analyzing ' + target.home.name + ' vs ' + target.away.name + '…';
          try {
            const preds = await runAiAnalysis([target]);
            const p = preds[0];
            if (p) {
              if (p.pick) list[idx].pick = String(p.pick);
              if (p.odds) list[idx].odds = String(p.odds);
              if (p.analysis) list[idx].analysis = String(p.analysis);
              app.saveCustomMatches(list);
            }
            renderAdmin(page, app);
          } catch (err) {
            statusEl.textContent = 'AI Error: ' + err.message;
          }
        };
      });

      page.querySelectorAll('[data-toggle-free]').forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.toggleFree);
          const list = app.getMatches().slice();
          if (list[idx]) {
            list[idx].isFree = !list[idx].isFree;
            app.saveCustomMatches(list);
            renderAdmin(page, app);
          }
        };
      });

      page.querySelector('#admin-reset-matches')?.addEventListener('click', async () => {
        localStorage.removeItem('kitonga-custom-matches');
        await app.syncLive();
        editingIndex = -1;
        renderAdmin(page, app);
      });

      page.querySelectorAll('[data-edit-match]').forEach((btn) => {
        btn.onclick = () => {
          editingIndex = Number(btn.dataset.editMatch);
          renderAdmin(page, app);
          page.querySelector('#admin-match-form').scrollIntoView({ behavior: 'smooth' });
        };
      });

      page.querySelectorAll('[data-del-match]').forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.delMatch);
          const list = app.getMatches().slice();
          list.splice(idx, 1);
          app.saveCustomMatches(list);
          if (editingIndex === idx) editingIndex = -1;
          renderAdmin(page, app);
        };
      });
    } else if (activeTab === 'results') {
      page.querySelector('#admin-result-form').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const list = app.getResults().slice();
        list.unshift({
          date: fd.get('date').trim(),
          match: fd.get('match').trim(),
          pick: fd.get('pick').trim(),
          odds: fd.get('odds').trim(),
          score: fd.get('score').trim(),
          status: fd.get('status')
        });
        app.saveResults(list);
        renderAdmin(page, app);
      };
      page.querySelectorAll('[data-del-result]').forEach((btn) => {
        btn.onclick = () => {
          const list = app.getResults().slice();
          list.splice(Number(btn.dataset.delResult), 1);
          app.saveResults(list);
          renderAdmin(page, app);
        };
      });
    } else if (activeTab === 'pricing') {
      page.querySelector('#admin-free-form').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        saveFreePackage({
          enabled: fd.get('enabled') === 'yes',
          count: fd.get('count'),
          label: fd.get('label').trim() || 'Free pick',
          summary: fd.get('summary').trim()
        });
        renderAdmin(page, app);
      };
      page.querySelector('#admin-pricing-form').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        app.savePricing({
          title: fd.get('title').trim(),
          price: fd.get('price').trim(),
          summary: fd.get('summary').trim()
        });
        renderAdmin(page, app);
      };
      page.querySelector('#admin-toggle-lock').onclick = () => {
        app.setUnlocked(!app.isUnlocked());
        renderAdmin(page, app);
      };
    } else if (activeTab === 'apis') {
      page.querySelector('#admin-api-form').onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const list = getApiProfiles().slice();
        const entry = {
          name: fd.get('name').trim(),
          type: fd.get('type'),
          apiUrl: fd.get('apiUrl').trim(),
          apiKey: fd.get('apiKey').trim(),
          model: fd.get('model').trim(),
          active: editingApiIndex >= 0 ? !!list[editingApiIndex]?.active : false
        };
        if (editingApiIndex >= 0) list[editingApiIndex] = entry;
        else list.push(entry);
        saveApiProfiles(list);
        if (entry.active) {
          if (entry.type === 'analysis') {
            localStorage.setItem('kitonga-ai-config', JSON.stringify({ apiUrl: entry.apiUrl, apiKey: entry.apiKey, model: entry.model }));
            localStorage.removeItem('kitonga-ai-cache');
          } else {
            localStorage.setItem('kitonga-n8n-url', entry.apiUrl);
          }
        }
        editingApiIndex = -1;
        renderAdmin(page, app);
      };
      page.querySelector('#cancel-edit-api')?.addEventListener('click', () => {
        editingApiIndex = -1;
        renderAdmin(page, app);
      });
      page.querySelectorAll('[data-activate-api]').forEach((btn) => {
        btn.onclick = async () => {
          const idx = Number(btn.dataset.activateApi);
          const list = getApiProfiles().slice();
          const chosen = list[idx];
          if (!chosen) return;
          list.forEach((p, i) => {
            if (p.type === chosen.type) p.active = (i === idx);
          });
          saveApiProfiles(list);
          if (chosen.type === 'analysis') {
            localStorage.setItem('kitonga-ai-config', JSON.stringify({ apiUrl: chosen.apiUrl, apiKey: chosen.apiKey, model: chosen.model }));
            localStorage.removeItem('kitonga-ai-cache');
          } else {
            localStorage.setItem('kitonga-n8n-url', chosen.apiUrl);
            await app.syncLive();
          }
          renderAdmin(page, app);
        };
      });
      page.querySelectorAll('[data-edit-api]').forEach((btn) => {
        btn.onclick = () => {
          editingApiIndex = Number(btn.dataset.editApi);
          renderAdmin(page, app);
        };
      });
      page.querySelectorAll('[data-del-api]').forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.delApi);
          const list = getApiProfiles().slice();
          list.splice(idx, 1);
          saveApiProfiles(list);
          if (editingApiIndex === idx) editingApiIndex = -1;
          renderAdmin(page, app);
        };
      });
    } else if (activeTab === 'settings') {
      page.querySelector('#admin-settings-form').onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const newPin = fd.get('newPin').trim();
        const confirmPin = fd.get('confirmPin').trim();
        const statusEl = page.querySelector('#admin-pw-status');
        const showStatus = (msg, ok) => { statusEl.textContent = msg; statusEl.style.color = ok ? 'var(--lime)' : '#ff8f8f'; };
        if (!newPin) return showStatus('Enter a new password.', false);
        if (newPin !== confirmPin) return showStatus('Passwords do not match.', false);
        if (server && server.online) {
          try {
            const data = await server.changePassword(newPin);
            if (!data.ok) return showStatus(data.error || 'Could not change password.', false);
            e.target.reset();
            showStatus('Password updated. Other signed-in sessions have been logged out.', true);
          } catch (err) {
            showStatus('Could not reach server: ' + err.message, false);
          }
          return;
        }
        localStorage.setItem('kitonga-admin-pin', newPin);
        e.target.reset();
        showStatus('PIN updated (this browser only).', true);
      };
      page.querySelector('#admin-logout').onclick = () => {
        if (server) server.logout();
        sessionStorage.removeItem('kitonga-admin-auth');
        renderAdmin(page, app);
      };
      page.querySelector('#admin-factory-reset').onclick = async () => {
        localStorage.removeItem('kitonga-custom-matches');
        localStorage.removeItem('kitonga-custom-results');
        localStorage.removeItem('kitonga-pricing');
        localStorage.removeItem('kitonga-free-package');
        localStorage.removeItem('kitonga-api-profiles');
        localStorage.removeItem('kitonga-payments');
        localStorage.removeItem('kitonga-paid-date');
        localStorage.removeItem('kitonga-n8n-url');
        localStorage.removeItem('kitonga-ai-config');
        localStorage.removeItem('kitonga-ai-cache');
        await app.syncLive();
        renderAdmin(page, app);
      };
    }
  }

  window.KITONGA_ADMIN = { render: renderAdmin };
})();
