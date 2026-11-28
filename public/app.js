(function () {
  'use strict';

  const state = { bots: [], selectedId: null, editingId: null, page: 'bots', pollTimer: null };

  const el = (id) => document.getElementById(id);

  function esc(value) {
    return String(value == null ? '' : value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  let toastTimer = null;
  function toast(message, kind) {
    const box = el('toast');
    box.textContent = message;
    box.className = 'toast ' + (kind || '');
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 3800);
  }

  function showLogin() {
    el('app').hidden = true;
    el('loginScreen').hidden = false;
    el('passwordInput').value = '';
    el('passwordInput').focus();
  }

  function showApp() {
    el('loginScreen').hidden = true;
    el('app').hidden = false;
  }

  async function api(path, options) {
    const opts = Object.assign({ method: 'GET', headers: {} }, options || {});
    if (opts.body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch('/api' + path, opts);
    let data = {};
    try { data = await res.json(); } catch (err) { data = {}; }
    if (res.status === 401 && path !== '/login') {
      showLogin();
      const error = new Error('unauthorized');
      error.unauthorized = true;
      throw error;
    }
    if (!res.ok) throw new Error(data.error || 'حصل خطأ، جرّب تاني');
    return data;
  }

  const STATUS_LABEL = {
    online: 'متصل',
    stopped: 'متوقف',
    starting: 'بيبدأ…',
    error: 'مشكلة'
  };

  function statusPill(runtime) {
    const status = (runtime && runtime.status) || 'stopped';
    return '<span class="pill ' + esc(status) + '">' + esc(STATUS_LABEL[status] || status) + '</span>';
  }

  function avatarHtml(bot, size) {
    const cls = size === 'small' ? 'avatar' : 'avatar';
    if (bot.avatarUrl) {
      return '<div class="' + cls + '"><img src="' + esc(bot.avatarUrl) + '" alt="" /></div>';
    }
    const letter = (bot.displayName || bot.username || '?').trim().charAt(0).toUpperCase();
    return '<div class="' + cls + '">' + esc(letter) + '</div>';
  }

  function selectedBot() {
    return state.bots.find((b) => b.id === state.selectedId) || null;
  }

  function renderPicker() {
    const select = el('botSelect');
    if (!state.bots.length) {
      select.innerHTML = '<option value="">مفيش بوتات</option>';
      select.disabled = true;
      return;
    }
    select.disabled = false;
    select.innerHTML = state.bots
      .map((bot) => '<option value="' + esc(bot.id) + '">' + esc(bot.displayName || bot.username) + ' · ' + esc(STATUS_LABEL[(bot.runtime && bot.runtime.status) || 'stopped'] || '') + '</option>')
      .join('');
    if (!state.selectedId || !state.bots.some((b) => b.id === state.selectedId)) {
      state.selectedId = state.bots[0].id;
    }
    select.value = state.selectedId;
  }

  function renderBots() {
    const grid = el('botGrid');
    el('botsEmpty').hidden = state.bots.length > 0;
    grid.innerHTML = state.bots.map((bot) => {
      const runtime = bot.runtime || {};
      const errorBox = runtime.error ? '<div class="bot-error">' + esc(runtime.error) + '</div>' : '';
      const warnBox = runtime.needsMessageContent
        ? '<div class="bot-warn">البوت متصل بس مش هيقرا الرسايل: فعّل Message Content Intent من الديفيلوبر بورتال وأعد التشغيل.</div>'
        : '';
      return '' +
        '<article class="bot-card">' +
          '<div class="bot-top">' +
            avatarHtml(bot) +
            '<div class="bot-meta">' +
              '<strong>' + esc(bot.displayName || bot.username) + '</strong>' +
              '<small>@' + esc(bot.username) + ' · ****' + esc(bot.tokenHint || '') + '</small>' +
            '</div>' +
            statusPill(runtime) +
          '</div>' +
          '<div class="bot-stats">' +
            '<span>' + esc(String(runtime.guilds || 0)) + ' سيرفر</span>' +
            '<span>' + esc(String(bot.commandCount || 0)) + ' أمر</span>' +
            '<span>' + esc(bot.autoStart === false ? 'تشغيل يدوي' : 'تشغيل تلقائي') + '</span>' +
          '</div>' +
          warnBox + errorBox +
          '<div class="bot-actions">' +
            '<button class="btn ghost small" data-act="start" data-id="' + esc(bot.id) + '">تشغيل</button>' +
            '<button class="btn ghost small" data-act="stop" data-id="' + esc(bot.id) + '">إيقاف</button>' +
            '<button class="btn ghost small" data-act="restart" data-id="' + esc(bot.id) + '">إعادة تشغيل</button>' +
            '<button class="btn primary small" data-act="config" data-id="' + esc(bot.id) + '">ضبط البوت</button>' +
            '<button class="btn danger small" data-act="delete" data-id="' + esc(bot.id) + '">حذف</button>' +
          '</div>' +
        '</article>';
    }).join('');
  }

  const MODE_LABEL = { exact: 'الرسالة كلها', starts: 'تبدأ بـ', contains: 'فيها' };

  function renderConfig() {
    const bot = selectedBot();
    const body = el('configBody');
    const empty = el('configEmpty');
    if (!bot) {
      body.hidden = true;
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    body.hidden = false;

    el('configBotMini').innerHTML = avatarHtml(bot) +
      '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong>' +
      '<small>@' + esc(bot.username) + '</small></div>';

    const runtime = bot.runtime || {};
    const bits = [STATUS_LABEL[runtime.status] || 'متوقف'];
    if (runtime.tag) bits.push(runtime.tag);
    if (runtime.guilds) bits.push(runtime.guilds + ' سيرفر');
    el('configStatus').textContent = bits.join(' · ') + (runtime.error ? ' — ' + runtime.error : '');
    loadCommands(bot.id);
  }

  async function loadCommands(botId) {
    try {
      const data = await api('/bots/' + encodeURIComponent(botId) + '/commands');
      if (state.selectedId !== botId) return;
      renderCommands(data.commands || []);
    } catch (err) {
      if (!err.unauthorized) toast(err.message, 'err');
    }
  }

  let currentCommands = [];

  function renderCommands(commands) {
    currentCommands = commands;
    el('cmdCount').textContent = commands.length + ' أمر';
    el('cmdEmpty').hidden = commands.length > 0;
    el('cmdList').innerHTML = commands.map((cmd) => '' +
      '<div class="cmd-row' + (cmd.enabled === false ? ' disabled' : '') + '">' +
        '<div class="cmd-main">' +
          '<div class="cmd-trigger">' + esc(cmd.trigger) + '</div>' +
          '<div class="cmd-mode">المطابقة: ' + esc(MODE_LABEL[cmd.match] || MODE_LABEL.exact) + (cmd.enabled === false ? ' · معطّل' : '') + '</div>' +
          '<div class="cmd-response">' + esc(cmd.response) + '</div>' +
        '</div>' +
        '<div class="cmd-actions">' +
          '<button class="btn ghost small" data-cmd="toggle" data-id="' + esc(cmd.id) + '">' + (cmd.enabled === false ? 'تفعيل' : 'تعطيل') + '</button>' +
          '<button class="btn ghost small" data-cmd="edit" data-id="' + esc(cmd.id) + '">تعديل</button>' +
          '<button class="btn danger small" data-cmd="delete" data-id="' + esc(cmd.id) + '">حذف</button>' +
        '</div>' +
      '</div>').join('');
  }

  async function saveCommands(next, successMessage) {
    const bot = selectedBot();
    if (!bot) return;
    try {
      const data = await api('/bots/' + encodeURIComponent(bot.id) + '/commands', { method: 'PUT', body: { commands: next } });
      renderCommands(data.commands || []);
      await refreshBots(true);
      if (successMessage) toast(successMessage, 'ok');
    } catch (err) {
      if (!err.unauthorized) el('cmdError').textContent = err.message;
    }
  }

  function resetCommandForm() {
    state.editingId = null;
    el('cmdTrigger').value = '';
    el('cmdResponse').value = '';
    el('cmdMatch').value = 'exact';
    el('saveCmdBtn').textContent = 'حفظ الأمر';
    el('cancelEditBtn').hidden = true;
    el('cmdError').textContent = '';
  }

  function goPage(page) {
    state.page = page;
    document.querySelectorAll('.page').forEach((section) => {
      section.hidden = section.id !== 'page-' + page;
    });
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.page === page);
    });
    el('pageTitle').textContent = page === 'bots' ? 'قائمة بوتاتي' : page === 'add' ? 'إضافة بوت' : 'ضبط البوت';
    if (page === 'config') renderConfig();
    if (page === 'bots') renderBots();
  }

  async function refreshBots(silent) {
    try {
      const data = await api('/bots');
      state.bots = data.bots || [];
      if (state.selectedId && !state.bots.some((b) => b.id === state.selectedId)) state.selectedId = null;
      if (!state.selectedId && state.bots.length) state.selectedId = state.bots[0].id;
      renderPicker();
      if (state.page === 'bots') renderBots();
      if (state.page === 'config') renderConfig();
      const online = state.bots.filter((b) => b.runtime && b.runtime.status === 'online').length;
      el('serverDot').className = 'dot ' + (online ? 'on' : 'off');
      el('serverState').textContent = state.bots.length
        ? online + ' من ' + state.bots.length + ' شغالين'
        : 'مفيش بوتات مضافة';
    } catch (err) {
      if (!err.unauthorized && !silent) toast(err.message, 'err');
      el('serverDot').className = 'dot off';
      el('serverState').textContent = 'مش قادر أوصل للسيرفر';
    }
  }

  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(() => {
      if (!document.hidden) refreshBots(true);
    }, 6000);
  }

  async function handleBotAction(action, botId) {
    const bot = state.bots.find((b) => b.id === botId);
    if (!bot) return;
    if (action === 'config') {
      state.selectedId = botId;
      renderPicker();
      goPage('config');
      return;
    }
    if (action === 'delete') {
      if (!window.confirm('تحذف البوت «' + (bot.displayName || bot.username) + '» من اللوحة؟ البوت نفسه على ديسكورد مش هيتأثر.')) return;
      try {
        await api('/bots/' + encodeURIComponent(botId), { method: 'DELETE' });
        toast('البوت اتحذف', 'ok');
        await refreshBots(true);
        goPage('bots');
      } catch (err) {
        if (!err.unauthorized) toast(err.message, 'err');
      }
      return;
    }
    try {
      await api('/bots/' + encodeURIComponent(botId) + '/' + action, { method: 'POST' });
      await refreshBots(true);
      const fresh = state.bots.find((b) => b.id === botId);
      const runtime = (fresh && fresh.runtime) || {};
      if (runtime.status === 'error') toast(runtime.error || 'البوت مش شغال', 'err');
      else toast(action === 'stop' ? 'البوت اتوقف' : 'البوت شغال', 'ok');
    } catch (err) {
      if (!err.unauthorized) toast(err.message, 'err');
    }
  }

  async function addBot() {
    const input = el('tokenInput');
    const button = el('addBotBtn');
    const token = input.value.trim();
    el('addError').textContent = '';
    el('addedCard').hidden = true;
    if (!token) {
      el('addError').textContent = 'اكتب توكن البوت الأول';
      return;
    }
    button.disabled = true;
    button.textContent = 'بيضيف ويشغّل…';
    try {
      const data = await api('/bots', { method: 'POST', body: { token } });
      const bot = data.bot;
      input.value = '';
      el('addedCard').innerHTML = avatarHtml(bot) +
        '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong>' +
        '<small>@' + esc(bot.username) + ' · ' + esc(STATUS_LABEL[(bot.runtime && bot.runtime.status) || 'stopped'] || '') + '</small></div>';
      el('addedCard').hidden = false;
      state.selectedId = bot.id;
      await refreshBots(true);
      const runtime = (bot.runtime || {});
      if (runtime.status === 'error') toast(runtime.error || 'البوت اتضاف بس مش شغال', 'err');
      else toast('البوت اتضاف وشغال ✅', 'ok');
      setTimeout(() => goPage('bots'), 1400);
    } catch (err) {
      if (!err.unauthorized) el('addError').textContent = err.message;
    } finally {
      button.disabled = false;
      button.textContent = 'إضافة البوت';
    }
  }

  function bindEvents() {
    el('loginForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      el('loginError').textContent = '';
      try {
        await api('/login', { method: 'POST', body: { password: el('passwordInput').value } });
        showApp();
        await refreshBots(true);
        goPage('bots');
        startPolling();
      } catch (err) {
        el('loginError').textContent = err.message;
      }
    });

    el('logoutBtn').addEventListener('click', async () => {
      try { await api('/logout', { method: 'POST' }); } catch (err) { /* ignore */ }
      if (state.pollTimer) clearInterval(state.pollTimer);
      showLogin();
    });

    document.querySelectorAll('.nav-item').forEach((item) => {
      item.addEventListener('click', () => goPage(item.dataset.page));
    });

    document.querySelectorAll('[data-goto]').forEach((button) => {
      button.addEventListener('click', () => goPage(button.dataset.goto));
    });

    el('botGrid').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-act]');
      if (!button) return;
      handleBotAction(button.dataset.act, button.dataset.id);
    });

    el('botSelect').addEventListener('change', (event) => {
      state.selectedId = event.target.value || null;
      if (state.page === 'config') renderConfig();
    });

    el('toggleToken').addEventListener('click', () => {
      const input = el('tokenInput');
      input.type = input.type === 'password' ? 'text' : 'password';
    });

    el('addBotBtn').addEventListener('click', addBot);
    el('tokenInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') addBot();
    });

    el('saveCmdBtn').addEventListener('click', () => {
      const trigger = el('cmdTrigger').value.trim();
      const response = el('cmdResponse').value.trim();
      const match = el('cmdMatch').value;
      el('cmdError').textContent = '';
      if (!trigger) { el('cmdError').textContent = 'اكتب كلمة التشغيل'; return; }
      if (!response) { el('cmdError').textContent = 'اكتب رد البوت'; return; }
      let next;
      if (state.editingId) {
        next = currentCommands.map((cmd) => cmd.id === state.editingId
          ? Object.assign({}, cmd, { trigger, response, match })
          : cmd);
      } else {
        next = currentCommands.concat([{ trigger, response, match, enabled: true }]);
      }
      saveCommands(next, state.editingId ? 'الأمر اتعدّل' : 'الأمر اتضاف').then(() => resetCommandForm());
    });

    el('cancelEditBtn').addEventListener('click', resetCommandForm);

    el('cmdList').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-cmd]');
      if (!button) return;
      const command = currentCommands.find((c) => c.id === button.dataset.id);
      if (!command) return;
      const action = button.dataset.cmd;
      if (action === 'delete') {
        saveCommands(currentCommands.filter((c) => c.id !== command.id), 'الأمر اتحذف');
        return;
      }
      if (action === 'toggle') {
        saveCommands(currentCommands.map((c) => c.id === command.id ? Object.assign({}, c, { enabled: c.enabled === false }) : c), 'تم');
        return;
      }
      if (action === 'edit') {
        state.editingId = command.id;
        el('cmdTrigger').value = command.trigger;
        el('cmdResponse').value = command.response;
        el('cmdMatch').value = command.match || 'exact';
        el('saveCmdBtn').textContent = 'حفظ التعديل';
        el('cancelEditBtn').hidden = false;
        el('cmdTrigger').focus();
      }
    });

    ['configStart', 'configStop', 'configRestart'].forEach((id) => {
      el(id).addEventListener('click', () => {
        const bot = selectedBot();
        if (!bot) return;
        const action = id === 'configStart' ? 'start' : id === 'configStop' ? 'stop' : 'restart';
        handleBotAction(action, bot.id);
      });
    });
  }

  async function boot() {
    bindEvents();
    try {
      await api('/session');
      showApp();
      await refreshBots(true);
      goPage('bots');
      startPolling();
    } catch (err) {
      if (!err.unauthorized) showLogin();
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
