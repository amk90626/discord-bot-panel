(function () {
  'use strict';

  const t = (k, p) => window.I18N.t(k, p);
  const state = {
    bots: [], selectedId: null, page: 'bots', pollTimer: null,
    catalog: null, staff: { owner: false, sections: {} }, acct: { emails: {}, temps: {} },
    syncNote: '', revealed: {}, shown: { total: 0, online: 0, offline: 0, problem: 0 }
  };
  const el = (id) => document.getElementById(id);
  const PAGE_TITLES = {
    bots: 'nav.bots', add: 'nav.add', commands: 'nav.commands', status: 'nav.status',
    plans: 'nav.plans', 'staff-plans': 'nav.staffPlans', devs: 'nav.devs', filter: 'nav.filter', autoreplies: 'nav.autoreplies', about: 'nav.about', 'staff-admin': 'nav.siteAdmin', 'staff-visits': 'nav.siteVisits', 'staff-accounts': 'nav.siteAccounts', 'staff-perms': 'nav.sitePerms', welcome: 'nav.welcome', replies: 'nav.replies', settings: 'nav.settings', radio: 'nav.radio'
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
  }

  let toastTimer = null;
  function toast(message, kind) {
    const box = el('toast');
    box.textContent = message;
    box.className = 'toast ' + (kind || '');
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 4200);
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

  function showBanned() {
    if (document.getElementById('bannedScreen')) return;
    const ar = !(window.I18N && window.I18N.lang === 'en');
    const d = document.createElement('div'); d.id = 'bannedScreen';
    d.innerHTML = '<main class="ban-card"><div class="ban-ic"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#ff5f6d" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg></div>' +
      '<h1>تم حظرك من الموقع</h1><div class="ban-site">ستديو نخلة · لوحة بوتات ديسكورد</div>' +
      '<p>تم حظر حسابك ولا يمكنك استخدام الموقع. إذا كنت ترى أن هذا حدث بالخطأ، تواصل مع صاحب الموقع.</p>' +
      '<p class="ban-en">You have been banned from Studio Nakhla. If you think this is a mistake, contact the site owner.</p>' +
      '<button class="btn ghost small" id="banLogout" type="button">تسجيل الخروج / Log out</button></main>';
    document.body.appendChild(d);
    document.getElementById('banLogout').addEventListener('click', async () => { try { await fetch('/api/logout', { method: 'POST' }); } catch (e) { /* ignore */ } location.reload(); });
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
    if (res.status === 401 && path !== '/login' && path !== '/staff/unlock' && !path.startsWith('/auth/')) {
      showLogin();
      const error = new Error('unauthorized');
      error.unauthorized = true;
      throw error;
    }
    if (res.status === 403 && data.code === 'banned') { showBanned(); const be = new Error('banned'); be.unauthorized = true; throw be; }
    if (!res.ok) {
      const error = new Error(errText(data));
      error.code = data.code;
      throw error;
    }
    return data;
  }

  function errText(data) {
    if (data && data.code && I18N_HAS('err.' + data.code)) return t('err.' + data.code);
    if (window.I18N.lang === 'en' && !(data && data.code)) return (data && data.error && /^[\x00-\x7f]*$/.test(data.error)) ? data.error : t('err.generic');
    return (data && data.error) || t('err.generic');
  }
  function I18N_HAS(key) { return t(key) !== key; }

  function statusLabel(status) { return t('state.' + (status || 'stopped')); }
  function statusPill(runtime) {
    const status = (runtime && runtime.status) || 'stopped';
    return '<span class="pill ' + esc(status) + '">' + esc(statusLabel(status)) + '</span>';
  }
  function avatarHtml(bot) {
    if (bot.avatarUrl) return '<div class="avatar"><img src="' + esc(bot.avatarUrl) + '" alt="" /></div>';
    const letter = (bot.displayName || bot.username || '?').trim().charAt(0).toUpperCase();
    return '<div class="avatar">' + esc(letter) + '</div>';
  }
  function selectedBot() { return state.bots.find((b) => b.id === state.selectedId) || null; }
  function locale() { return window.I18N.lang === 'ar' ? 'ar-EG' : 'en-GB'; }
  function fmtDateTime(ms) {
    return new Date(ms).toLocaleString(locale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function fmtDuration(ms) {
    let s = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    const ar = window.I18N.lang === 'ar';
    const parts = [];
    if (d) parts.push(d + (ar ? ' يوم' : 'd'));
    if (d || h) parts.push(h + (ar ? ' ساعة' : 'h'));
    if (d || h || m) parts.push(m + (ar ? ' دقيقة' : 'm'));
    parts.push(s + (ar ? ' ثانية' : 's'));
    return parts.join(ar ? ' و ' : ' ');
  }

  // ---------- picker ----------
  function renderPicker() {
    const select = el('botSelect');
    if (!state.bots.length) {
      select.innerHTML = '<option value="">' + esc(t('picker.none')) + '</option>';
      select.disabled = true;
      return;
    }
    select.disabled = false;
    select.innerHTML = state.bots.map((bot) =>
      '<option value="' + esc(bot.id) + '">' + esc(bot.displayName || bot.username) + ' · ' + esc(statusLabel(bot.runtime && bot.runtime.status)) + '</option>').join('');
    if (!state.selectedId || !state.bots.some((b) => b.id === state.selectedId)) state.selectedId = state.bots[0].id;
    select.value = state.selectedId;
  }

  // ---------- banner ----------
  function counts() {
    const total = state.bots.length;
    let online = 0, problem = 0;
    state.bots.forEach((b) => {
      const s = b.runtime && b.runtime.status;
      if (s === 'online') online++;
      else if (s === 'error') problem++;
    });
    return { total, online, problem, offline: total - online - problem };
  }
  function countUp(id, to) {
    const node = el(id);
    const from = state.shown[id] != null ? state.shown[id] : 0;
    if (from === to && node.textContent === String(to)) return;
    const start = performance.now();
    const dur = 700;
    function frame(now) {
      const p = Math.min(1, (now - start) / dur);
      node.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function renderBanner() {
    const c = counts();
    countUp('statTotal', c.total); state.shown.statTotal = c.total;
    countUp('statOnline', c.online); state.shown.statOnline = c.online;
    countUp('statOffline', c.offline); state.shown.statOffline = c.offline;
    countUp('statProblem', c.problem); state.shown.statProblem = c.problem;
    const text = t('stats.ticker', c);
    const item = '<span>' + esc(text) + '</span>';
    el('tickerTrack').innerHTML = item.repeat(6);
  }

  // ---------- bots list ----------
  function renderBots() {
    renderBanner();
    el('botsEmpty').hidden = state.bots.length > 0;
    el('botGrid').innerHTML = state.bots.map((bot) => {
      const runtime = bot.runtime || {};
      const errorBox = runtime.error ? '<div class="bot-error">' + esc(runtime.error) + '</div>' : '';
      return '<article class="bot-card">' +
        '<div class="bot-top">' + avatarHtml(bot) +
        '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong><small>@' + esc(bot.username) + ' · ****' + esc(bot.tokenHint || '') + '</small></div>' +
        statusPill(runtime) + '</div>' +
        '<div class="bot-stats"><span>' + esc(t('bots.guilds', { n: runtime.guilds || 0 })) + '</span><span>' + esc(t('bots.cmds', { n: bot.commandCount || 0 })) + '</span><span>' + esc(bot.autoStart === false ? t('bots.manual') : t('bots.auto')) + '</span></div>' +
        errorBox +
        '<div class="bot-actions">' +
        '<button class="btn ghost small" data-act="start" data-id="' + esc(bot.id) + '">' + esc(t('act.start')) + '</button>' +
        '<button class="btn ghost small" data-act="stop" data-id="' + esc(bot.id) + '">' + esc(t('act.stop')) + '</button>' +
        '<button class="btn ghost small" data-act="restart" data-id="' + esc(bot.id) + '">' + esc(t('act.restart')) + '</button>' +
        '<button class="btn primary small" data-act="commands" data-id="' + esc(bot.id) + '">' + esc(t('bots.manage')) + '</button>' +
        '<button class="btn ghost small" data-act="status" data-id="' + esc(bot.id) + '">' + esc(t('bots.statusBtn')) + '</button>' +
        '<button class="btn danger small" data-act="delete" data-id="' + esc(bot.id) + '">' + esc(t('act.delete')) + '</button>' +
        '</div></article>';
    }).join('');
  }

  // ---------- commands page ----------
  function inviteUrl(bot) {
    return 'https://discord.com/oauth2/authorize?client_id=' + encodeURIComponent(bot.id) + '&scope=bot%20applications.commands&permissions=1099511720982';
  }
  async function renderCommands() {
    const bot = selectedBot();
    el('cmdEmptyBots').hidden = !!bot;
    el('cmdBody').hidden = !bot;
    if (!bot) return;
    if (!state.catalog) {
      try { state.catalog = (await api('/catalog')).categories; } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return; }
    }
    const enabled = new Set(bot.enabledCommands || []);
    el('cmdBotMini').innerHTML = avatarHtml(bot) + '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong><small>@' + esc(bot.username) + '</small></div>';
    el('cmdEnabledCount').textContent = t('commands.enabledCount', { n: enabled.size });
    el('inviteLink').value = inviteUrl(bot);
    el('cmdSyncNote').textContent = state.syncNote || '';
    const lang = window.I18N.lang;
    state.openCats = state.openCats || new Set();
    el('catalogList').innerHTML = state.catalog.map((cat) => {
      const cards = cat.commands.map((cmd) => {
        const on = enabled.has(cmd.id);
        const opts = (cmd.options || []).map((o) =>
          '<code>' + esc(o.name) + '</code> <small>(' + esc(o.required ? t('commands.required') : t('commands.optional')) + ')</small>').join(' · ');
        return '<li class="cmd-line' + (on ? ' on' : '') + '">' +
          '<div class="cmd-line-main"><span class="cmd-bullet">°</span> <span class="cmd-trigger" dir="ltr">' + esc(cmd.slash) + '</span>' +
          '<span class="cmd-desc muted"> - ' + esc(cmd.description[lang] || cmd.description.ar) + '</span>' +
          (opts ? '<div class="cmd-opts muted small">' + esc(t('commands.params')) + ' ' + opts + '</div>' : '') + '</div>' +
          '<div class="cmd-card-act">' + (on ? '<span class="chip ok">' + esc(t('commands.enabled')) + '</span>' : '') +
          '<button class="btn ' + (on ? 'danger' : 'primary') + ' small" data-cmd="' + (on ? 'remove' : 'add') + '" data-id="' + esc(cmd.id) + '">' + esc(on ? t('commands.remove') : t('commands.add')) + '</button></div></li>';
      }).join('');
      const n = cat.commands.length;
      const body = n ? '<ul class="cmd-lines">' + cards + '</ul>' : '<p class="muted" style="padding:8px 4px">' + esc(L('فاضية حالياً، قريباً إن شاء الله.', 'Empty for now, coming soon.')) + '</p>';
      return '<details class="card cat cat-fold"' + (state.openCats && state.openCats.has(cat.id) ? ' open' : '') + ' data-cat="' + esc(cat.id) + '"><summary><span class="cat-name">' + esc(cat.name[lang] || cat.name.ar) + '</span> <span class="chip">' + n + '</span></summary>' + body + '</details>';
    }).join('');
  }

  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d && d.matches && d.matches('details.cat-fold')) { state.openCats = state.openCats || new Set(); if (d.open) state.openCats.add(d.dataset.cat); else state.openCats.delete(d.dataset.cat); }
  }, true);

  function syncMessage(sync) {
    if (!sync) return '';
    if (!sync.applied) return t('commands.syncOffline');
    const guilds = sync.guilds || [];
    if (!guilds.length) return t('commands.syncNoGuilds');
    const ok = guilds.filter((g) => g.ok).length;
    const bad = guilds.filter((g) => !g.ok);
    let msg = ok ? t('commands.syncOk', { n: ok }) : '';
    if (bad.length) {
      const missing = bad.filter((g) => g.error === 'missing_scope').length;
      msg += (msg ? ' ' : '') + (missing ? t('commands.syncMissing', { n: missing }) : t('commands.syncFail', { n: bad.length }));
    }
    return msg;
  }

  async function toggleCommand(cmdId, enable) {
    const bot = selectedBot();
    if (!bot) return;
    const before = (bot.enabledCommands || []).slice();
    bot.enabledCommands = enable ? Array.from(new Set(before.concat(cmdId))) : before.filter((x) => x !== cmdId);
    bot.commandCount = bot.enabledCommands.length;
    renderCommands();
    try {
      const data = await api('/bots/' + encodeURIComponent(bot.id) + '/commands/' + encodeURIComponent(cmdId), { method: enable ? 'POST' : 'DELETE' });
      bot.enabledCommands = data.enabledCommands || [];
      bot.commandCount = bot.enabledCommands.length;
      state.syncNote = syncMessage(data.sync);
      toast(t(enable ? 'commands.added' : 'commands.removed', { cmd: '/' + cmdId }) + (state.syncNote ? ' — ' + state.syncNote : ''), 'ok');
      renderCommands();
    } catch (err) { bot.enabledCommands = before; bot.commandCount = before.length; renderCommands(); if (!err.unauthorized) toast(err.message, 'err'); }
  }

  // ---------- الخطط والإعلانات ----------
  const PLAN_NAMES = { free: ['مجانية', 'Free'], starter: ['خطة الانطلاق', 'Starter'], premium: ['بريميوم', 'Premium'], owner: ['المالك', 'Owner'] };
  const planName = (id) => (PLAN_NAMES[id] || PLAN_NAMES.free)[window.I18N.lang === 'ar' ? 0 : 1];
  const myPlan = () => (state.sess && state.sess.plan) || { id: 'free', limits: { bots: 2, rules: 5, adMin: 5, status: false, text: false }, usage: { bots: 0, rules: 0 } };
  async function refreshPlan() { try { state.sess.plan = (await api('/plans')).current; } catch (e) { /* ignore */ } }
  function limitMsgHtml(msg) { return '<span>' + esc(msg) + '</span> <button type="button" class="btn primary small" data-goto-plans>' + esc(L('عرض الخطط', 'View plans')) + '</button>'; }

  async function renderPlans() {
    setPageHtml('plans', '<div class="card"><p class="muted">…</p></div>');
    let data;
    try { data = await api('/plans'); } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return; }
    state.sess.plan = data.current;
    const cur = data.current;
    const yes = (v) => v ? '✅' : '🔒';
    const feats = (p) => [
      L('عدد البوتات: ' + p.bots, 'Bots: ' + p.bots),
      L('الردود التلقائية: ' + p.rules, 'Auto-replies: ' + p.rules),
      p.adMin ? L('إعلان كل ' + p.adMin + ' دقائق', 'An ad every ' + p.adMin + ' minutes') : L('إعلان واحد فقط عند تسجيل الدخول', 'One ad only at login'),
      yes(p.status) + ' ' + L('تغيير حالة الاتصال (متصل / خامل / غير مرئي)', 'Change online status'),
      yes(p.text) + ' ' + L('تغيير الحالة المخصصة (النص)', 'Change custom text status')
    ];
    const cards = data.plans.map((p) => {
      const isCur = cur.id === p.id;
      const isReq = cur.request && cur.request.plan === p.id;
      const btn = isCur ? '<button class="btn ghost full" disabled>' + esc(L('خطتك الحالية', 'Your current plan')) + '</button>'
        : !p.price || cur.id === 'owner' ? ''
        : isReq ? '<button class="btn ghost full" disabled>' + esc(L('تم إرسال طلبك', 'Request sent')) + '</button>'
        : '<button class="btn primary full" data-plan-req="' + p.id + '">' + esc(L('اشترك الآن', 'Subscribe')) + '</button>';
      return '<div class="card plan-card' + (isCur ? ' current' : '') + (p.id === 'premium' ? ' best' : '') + '">' +
        '<h3>' + esc(planName(p.id)) + '</h3>' +
        '<div class="plan-price">' + (p.price ? '$' + p.price + '<small>' + esc(L(' / شهرياً', ' / month')) + '</small>' : esc(L('مجاناً', 'Free')) + ' <small>$0</small>') + '</div>' +
        '<ul class="plan-list">' + feats(p).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' + btn + '</div>';
    }).join('');
    setPageHtml('plans',
      '<div class="card"><p>' + esc(L('خطتك الحالية: ', 'Current plan: ')) + '<strong>' + esc(planName(cur.id)) + '</strong> · ' + esc(L('البوتات ', 'Bots ')) + cur.usage.bots + '/' + (cur.limits.bots > 9999 ? '∞' : cur.limits.bots) + ' · ' + esc(L('الردود التلقائية ', 'Auto-replies ')) + cur.usage.rules + '/' + (cur.limits.rules > 9999 ? '∞' : cur.limits.rules) + (cur.end ? ' · ' + esc(L('ينتهي الاشتراك: ', 'Ends: ')) + esc(fmtDateTime(cur.end)) : '') + '</p>' +
      '<p class="muted small">' + esc(L('الدفع الإلكتروني غير مفعّل بعد. عند الضغط على «اشترك الآن» يصل طلبك إلى إدارة الموقع وسيتم التواصل معك.', 'Online payment is not active yet. Subscribing sends a request to the site admin, who will contact you.')) + '</p></div>' +
      '<div class="plans-grid">' + cards + '</div>');
  }

  // ---- إعلانات (مكان مؤقت بدون شبكة إعلانات)
  const AD_COUNT = 10; // عدد صور الإعلانات في public/ads/1.jpg ...
  const ad = { timer: null, open: false, last: 0 };
  function showAd() {
    if (ad.open || document.hidden) return;
    ad.open = true; ad.last = Date.now();
    const box = document.createElement('div');
    box.className = 'ad-overlay';
    box.innerHTML = '<div class="ad-card"><small class="muted">' + esc(L('إعلان', 'Advertisement')) + '</small>' +
      '<img class="ad-img" src="/ads/' + (1 + Math.floor(Math.random() * AD_COUNT)) + '.jpg?v=20261203a" width="728" height="250" alt="' + esc(L('إعلان', 'Advertisement')) + '" />' +
      '<button type="button" class="btn primary" id="adClose" disabled>' + esc(L('إغلاق بعد 5', 'Close in 5')) + '</button>' +
      '<p class="muted small">' + esc(L('الخطط المدفوعة تقلل الإعلانات.', 'Paid plans show fewer ads.')) + ' <a href="#" id="adPlans">' + esc(L('عرض الخطط', 'View plans')) + '</a></p></div>';
    document.body.appendChild(box);
    let n = 5; const b = box.querySelector('#adClose');
    const iv = setInterval(() => { n -= 1; if (n > 0) b.textContent = L('إغلاق بعد ' + n, 'Close in ' + n); else { clearInterval(iv); b.disabled = false; b.textContent = L('إغلاق', 'Close'); } }, 1000);
    const close = () => { clearInterval(iv); box.remove(); ad.open = false; ad.last = Date.now(); };
    b.addEventListener('click', close);
    box.querySelector('#adPlans').addEventListener('click', (e) => { e.preventDefault(); if (!b.disabled) { close(); goPage('plans'); } });
  }
  function startAds() {
    if (ad.timer) clearInterval(ad.timer);
    const lim = myPlan().limits;
    if (lim.adMin < 0) return; // المالك بدون إعلانات
    if (!sessionStorage.getItem('adLogin')) { sessionStorage.setItem('adLogin', '1'); setTimeout(showAd, 2500); }
    if (lim.adMin > 0) ad.timer = setInterval(() => { if (!ad.open && Date.now() - ad.last >= lim.adMin * 60000) showAd(); }, 15000);
    ad.last = Date.now();
  }

  // ---------- status page ----------
  function renderPresence() {
    const bot = selectedBot();
    let card = document.getElementById('presenceCard');
    if (!card) { card = document.createElement('div'); card.id = 'presenceCard'; card.className = 'card'; el('statusBody').insertBefore(card, el('statusBody').firstChild); }
    if (!bot) return;
    if (card.dataset.bot === bot.id && card.firstChild) return;
    card.dataset.bot = bot.id;
    const lim = myPlan().limits;
    const p = bot.presence || { status: 'online', text: '' };
    const opts = [['online', '#23a55a', L('متصل', 'Online')], ['idle', '#f0b232', L('خامل', 'Idle')], ['dnd', '#f23f43', L('الرجاء عدم الإزعاج', 'Do Not Disturb')], ['invisible', '#80848e', L('غير مرئي', 'Invisible')]];
    card.innerHTML = '<h3>' + esc(L('حالة الاتصال', 'Online Status')) + '</h3><div class="pres-list">' +
      opts.map((o) => '<label class="pres-row"><span class="pres-dot" style="background:' + o[1] + '"></span><span class="pres-name">' + esc(o[2]) + '</span><input type="radio" name="presStatus" value="' + o[0] + '"' + (p.status === o[0] ? ' checked' : '') + '' + (lim.status ? '' : ' disabled') + ' /></label>').join('') + '</div>' +
      '<div class="pres-custom"><span class="pres-smile">☺</span><input type="text" id="presText" maxlength="128" placeholder="' + esc(L('حدّد حالة مخصصة', 'Set a custom status')) + '" value="' + esc(p.text || '') + '"' + (lim.text ? '' : ' disabled') + ' />' +
      '<button class="btn primary small" id="presSave" type="button"' + (lim.status || lim.text ? '' : ' disabled') + '>' + esc(L('حفظ', 'Save')) + '</button></div>' +
      '<div class="pres-emojis">' + ['😀', '😎', '🔥', '💤', '🎧', '🎮', '❤️', '✨'].map((e) => '<button type="button" class="btn ghost small pres-emo" data-e="' + e + '">' + e + '</button>').join('') + '</div>' +
      (lim.status && lim.text ? '' : '<p class="bot-error" style="border-color:rgba(255,200,87,.4);color:#ffc857">🔒 ' + esc(lim.status ? L('الحالة المخصصة (النص) متاحة في خطة بريميوم فقط.', 'The custom text status is available on Premium only.') : L('تغيير حالة الاتصال والحالة المخصصة غير متاح في خطتك.', 'Changing the online and custom status is not available on your plan.')) + ' <button type="button" class="btn primary small" data-goto-plans>' + esc(L('عرض الخطط', 'View plans')) + '</button></p>') +
      '<p class="muted small">' + esc(L('تظهر الحالة المخصصة كنص مع الرموز التعبيرية. تُطبَّق فوراً على البوت إن كان متصلاً.', 'The custom status shows as text with emoji. It applies immediately while the bot is online.')) + '</p>';
    const save = async (status) => {
      const text = document.getElementById('presText').value;
      try {
        const r = await api('/bots/' + encodeURIComponent(bot.id) + '/presence', { method: 'PUT', body: { status, text } });
        bot.presence = r.presence;
        toast(r.applied ? L('تم تحديث الحالة', 'Status updated') : L('تم الحفظ، وستُطبَّق عند تشغيل البوت', 'Saved, it will apply when the bot is running'), 'ok');
      } catch (err) { if (!err.unauthorized) { toast(err.message, 'err'); card.dataset.bot = ''; renderPresence(); } }
    };
    card.querySelectorAll('input[name=presStatus]').forEach((r) => r.addEventListener('change', () => save(r.value)));
    el('presSave').addEventListener('click', () => save((card.querySelector('input[name=presStatus]:checked') || {}).value || 'online'));
    el('presText').addEventListener('keydown', (e) => { if (e.key === 'Enter') el('presSave').click(); });
    card.querySelectorAll('.pres-emo').forEach((b) => b.addEventListener('click', () => { const i = el('presText'); i.value = (i.value + b.dataset.e).slice(0, 128); i.focus(); }));
  }

  function renderStatus() {
    const bot = selectedBot();
    el('statusEmptyBots').hidden = !!bot;
    el('statusBody').hidden = !bot;
    if (!bot) return;
    const rt = bot.runtime || {};
    el('statusBotMini').innerHTML = avatarHtml(bot) + '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong><small>@' + esc(bot.username) + '</small></div>';
    el('statusPill').innerHTML = statusPill(rt);
    const online = rt.status === 'online' && rt.onlineSince;
    el('stOnlineSince').textContent = online ? fmtDateTime(rt.onlineSince) : '—';
    el('stUptime').textContent = online ? fmtDuration(Date.now() - rt.onlineSince) : '—';
    el('stPing').textContent = rt.ping != null ? rt.ping + ' ms' : '—';
    el('stGuilds').textContent = online ? String(rt.guilds || 0) : '—';
    el('stTag').textContent = rt.tag || '—';
    el('stCommands').textContent = String(bot.commandCount || 0);
    const err = el('stError');
    err.hidden = !rt.error;
    err.textContent = rt.error || '';
  }

  // ---------- about ----------
  function renderAbout() { el('aboutBody').innerHTML = t('about.html'); }

  // ---------- staff ----------
  const SEC_OF = { 'staff-plans': 'accounts', 'staff-admin': 'site', 'staff-visits': 'visitlog', 'staff-accounts': 'accounts', 'staff-perms': 'perms' };
  const lockedOut = (err) => { if (err.code === 'forbidden' || err.code === 'locked') { refreshStaffState(); goPage('bots'); return true; } return false; };
  function updateStaffNav() {
    const sec = state.staff.sections || {};
    let any = false;
    document.querySelectorAll('#staffNav [data-sec]').forEach((b) => { const ok = sec[b.dataset.sec] && sec[b.dataset.sec] !== 'none' && (!b.dataset.owner || state.staff.owner); b.hidden = !ok; if (ok) any = true; });
    el('staffNav').hidden = !any;
  }
  async function refreshStaffState() {
    try { state.staff = await api('/staff/state'); } catch (err) { /* ignore */ }
    updateStaffNav();
  }

  let pwResolve = null;
  function askPassword(tier) {
    return new Promise((resolve) => {
      pwResolve = { resolve, tier };
      el('pwTitle').textContent = t('staff.' + tier + 'Title');
      el('pwHint').textContent = t('staff.' + tier + 'Hint');
      el('pwInput').value = '';
      el('pwError').textContent = '';
      el('pwModal').hidden = false;
      el('pwInput').focus();
    });
  }
  function closePw(ok) {
    el('pwModal').hidden = true;
    if (pwResolve) { pwResolve.resolve(ok); pwResolve = null; }
  }

  async function unlockTier(tier) {
    const ok = await askPassword(tier);
    return ok;
  }

  async function renderAdmin() {
    try {
      const data = await api('/staff/bots');
      let wd = null;
      try { wd = await api('/staff/botwatch'); } catch (e) { wd = null; }
      el('adminEmpty').hidden = data.bots.length > 0;
      el('adminList').innerHTML = data.bots.map((bot) => {
        const rt = bot.runtime || {};
        const tok = state.revealed[bot.id];
        return '<div class="card admin-row"><div class="admin-head">' + avatarHtml(bot) +
          '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong><small>@' + esc(bot.username) + ' · ' + esc(t('staff.id')) + ' ' + esc(bot.id) + ' · ' + esc(t('staff.owner.bot')) + ': ' + esc(bot.ownerName || '') + '</small></div>' +
          statusPill(rt) + '</div>' +
          (rt.error ? '<div class="bot-error">' + esc(rt.error) + '</div>' : '') +
          (tok ? '<div class="token-box" dir="ltr"><code>' + esc(tok) + '</code><button class="btn ghost small" data-adm="copy" data-id="' + esc(bot.id) + '">' + esc(t('act.copy')) + '</button></div>' : '') +
          botWatchHtml(bot.id, wd) +
          '<div class="bot-actions">' +
          (state.staff.owner ? '<button class="btn ghost small" data-adm="token" data-id="' + esc(bot.id) + '">' + esc(tok ? t('act.hideToken') : t('act.showToken')) + '</button>' : '') +
          '<button class="btn ghost small" data-adm="start" data-id="' + esc(bot.id) + '">' + esc(t('act.start')) + '</button>' +
          '<button class="btn ghost small" data-adm="stop" data-id="' + esc(bot.id) + '">' + esc(t('act.stop')) + '</button>' +
          '<button class="btn danger small" data-adm="delete" data-id="' + esc(bot.id) + '">' + esc(t('act.delete')) + '</button>' +
          '</div></div>';
      }).join('');
    } catch (err) {
      if (lockedOut(err)) return;
      if (!err.unauthorized) toast(err.message, 'err');
    }
  }

  async function renderVisits() {
    try {
      const data = await api('/staff/visits');
      el('visitsTotal').textContent = t('staff.visitsTotal', { n: data.total, m: data.visits.length });
      el('visitsBody').innerHTML = data.visits.length
        ? data.visits.map((v, i) => '<tr><td>' + (data.total - i) + '</td><td>' + esc(fmtDateTime(v.t)) + '</td><td>' + esc(v.user || t('staff.guest')) + '</td><td dir="ltr">' + esc(v.ip) + '</td><td dir="ltr" class="ua">' + esc(v.ua) + '</td></tr>').join('')
        : '<tr><td colspan="4" class="muted">' + esc(t('staff.noVisits')) + '</td></tr>';
    } catch (err) {
      if (lockedOut(err)) return;
      if (!err.unauthorized) toast(err.message, 'err');
    }
  }

  async function adminAction(action, botId) {
    if (action === 'readalerts') { try { await api('/staff/botwatch/read', { method: 'POST', body: { botId } }); renderAdmin(); } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); } return; }
    if (action === 'token') {
      if (state.revealed[botId]) { delete state.revealed[botId]; renderAdmin(); return; }
      try {
        const data = await api('/staff/bots/' + encodeURIComponent(botId) + '/token', { method: 'POST' });
        state.revealed[botId] = data.token;
        renderAdmin();
      } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
      return;
    }
    if (action === 'copy') {
      try { await navigator.clipboard.writeText(state.revealed[botId] || ''); toast(t('toast.copied'), 'ok'); } catch (err) { /* ignore */ }
      return;
    }
    try {
      if (action === 'delete') {
        const b = (await api('/staff/bots')).bots.find((x) => x.id === botId);
        if (!window.confirm(t('confirm.delete', { name: b ? (b.displayName || b.username) : '' }))) return;
        await api('/staff/bots/' + encodeURIComponent(botId), { method: 'DELETE' });
        toast(t('toast.deleted'), 'ok');
      } else {
        await api('/staff/bots/' + encodeURIComponent(botId) + '/' + action, { method: 'POST' });
        toast(t(action === 'stop' ? 'toast.stopped' : 'toast.started'), 'ok');
      }
    } catch (err) { if (!err.unauthorized && !lockedOut(err)) toast(err.message, 'err'); }
    renderAdmin(); refreshBots(true);
  }

  // ----- الحسابات -----
  async function renderAccounts() {
    try {
      const data = await api('/staff/accounts');
      el('accountsTotal').textContent = t('staff.accountsTotal', { n: data.accounts.length });
      el('accountsList').innerHTML = data.accounts.map((a) => {
        const em = state.acct.emails[a.id]; const tp = state.acct.temps[a.id];
        const badge = a.banned ? '<span class="acct-badge" style="background:rgba(255,95,109,.2);color:#ff5f6d">' + esc(t('staff.banned')) + '</span>' : a.isOwner ? '<span class="acct-badge">' + esc(t('staff.owner')) + '</span>' : a.isAdmin ? '<span class="acct-badge">' + esc(t('staff.admin')) + '</span>' : '';
        const b = (act, label, cls) => '<button class="btn ' + (cls || 'ghost') + ' small" data-acc="' + act + '" data-id="' + esc(a.id) + '" data-name="' + esc(a.username) + '">' + esc(label) + '</button>';
        return '<div class="card admin-row"><div class="admin-head"><div class="bot-meta"><strong>' + esc(a.username) + ' ' + badge + '</strong><small>' + esc(t('staff.bots', { n: a.botCount, m: a.running })) + ' · ' + esc(fmtDateTime(a.createdAt)) + ' · ' + esc(planName(a.isOwner ? 'owner' : (a.plan || 'free'))) + '</small></div></div>' +
          (em ? '<div class="token-box" dir="ltr"><code>' + esc(em) + '</code></div>' : '') +
          (tp ? '<div class="token-box" dir="ltr"><span class="lbl">' + esc(t('staff.tempPass')) + '</span><code>' + esc(tp) + '</code><button class="btn ghost small" data-acc="copytmp" data-id="' + esc(a.id) + '">' + esc(t('act.copy')) + '</button></div>' : '') +
          (a.isOwner ? '' : '<div class="bot-actions">' +
            (data.owner ? b('email', em ? t('staff.hideEmail') : t('staff.showEmail')) + b('temp', t('staff.newPass')) : '') +
            b('stopbots', t('staff.stopBots')) + (a.banned ? b('unban', t('staff.unban'), 'primary') : b('ban', t('staff.ban'), 'danger')) + b('delete', t('staff.delAcct'), 'danger') + '</div>') +
          '</div>';
      }).join('');
    } catch (err) {
      if (lockedOut(err)) return;
      if (!err.unauthorized) toast(err.message, 'err');
    }
  }

  async function accountAction(act, id, name, planArg) {
    try {
      if (act === 'email') {
        if (state.acct.emails[id]) delete state.acct.emails[id];
        else state.acct.emails[id] = (await api('/staff/accounts/' + encodeURIComponent(id) + '/email', { method: 'POST' })).email;
      } else if (act === 'copytmp') {
        try { await navigator.clipboard.writeText(state.acct.temps[id] || ''); toast(t('toast.copied'), 'ok'); } catch (e) { /* ignore */ }
        return;
      } else if (act === 'temp') {
        if (!window.confirm(t('staff.confirmTemp', { name }))) return;
        state.acct.temps[id] = (await api('/staff/accounts/' + encodeURIComponent(id) + '/temp-password', { method: 'POST' })).password;
      } else if (act === 'stopbots') {
        if (!window.confirm(t('staff.confirmStopBots', { name }))) return;
        const r = await api('/staff/accounts/' + encodeURIComponent(id) + '/stop-bots', { method: 'POST' });
        toast(t('staff.stoppedN', { n: r.stopped }), 'ok');
      } else if (act === 'ban' || act === 'unban') {
        if (!window.confirm(t(act === 'ban' ? 'staff.confirmBan' : 'staff.confirmUnban', { name }))) return;
        await api('/staff/accounts/' + encodeURIComponent(id) + '/' + act, { method: 'POST' });
      } else if (act === 'delete') {
        if (!window.confirm(t('staff.confirmDelAcct', { name }))) return;
        await api('/staff/accounts/' + encodeURIComponent(id), { method: 'DELETE' });
        delete state.acct.emails[id]; delete state.acct.temps[id];
        toast(t('staff.acctDeleted'), 'ok');
      }
    } catch (err) { if (!err.unauthorized && !lockedOut(err)) toast(err.message, 'err'); }
    renderAccounts();
  }

  // ----- إضافة خطط (للمالك) -----
  const fmtDay = (ms) => ms ? new Date(ms).toLocaleDateString(locale(), { year: 'numeric', month: '2-digit', day: '2-digit' }) : '—';
  const MONTH_LBL = { 1: ['شهر', '1 month'], 2: ['شهرين', '2 months'], 6: ['6 شهور', '6 months'], 12: ['سنة', '1 year'] };
  const monthOpts = (sel) => [1, 2, 6, 12].map((m) => '<option value="' + m + '"' + (m === sel ? ' selected' : '') + '>' + esc(L(MONTH_LBL[m][0], MONTH_LBL[m][1])) + '</option>').join('');
  async function renderStaffPlans() {
    let data;
    try { data = await api('/staff/plans'); } catch (err) { if (lockedOut(err)) return; if (!err.unauthorized) toast(err.message, 'err'); return; }
    const keep = { u: (el('spUser') || {}).value || '', p: (el('spPlan') || {}).value || 'starter', m: Number((el('spMonths') || {}).value) || 1 };
    const row = (cells) => '<div class="card admin-row" style="margin-bottom:10px">' + cells + '</div>';
    const kv = (k, v) => '<div class="muted small">' + esc(k) + ': <strong style="color:var(--text)">' + esc(v) + '</strong></div>';
    const html =
      '<div class="card"><h3>' + esc(L('إضافة خطة لحساب', 'Add a plan to an account')) + '</h3>' +
      '<label class="field"><span>' + esc(L('الحساب (اسم المستخدم)', 'Account (username)')) + '</span><input type="text" id="spUser" value="' + esc(keep.u) + '" /></label>' +
      '<label class="field"><span>' + esc(L('الخطة', 'Plan')) + '</span><select id="spPlan"><option value="starter"' + (keep.p === 'starter' ? ' selected' : '') + '>' + esc(planName('starter')) + '</option><option value="premium"' + (keep.p === 'premium' ? ' selected' : '') + '>' + esc(planName('premium')) + '</option></select></label>' +
      '<label class="field"><span>' + esc(L('المدة', 'Duration')) + '</span><select id="spMonths">' + monthOpts(keep.m) + '</select></label>' +
      '<button class="btn primary full" id="spAdd" type="button">' + esc(L('إضافة الخطة', 'Add plan')) + '</button></div>' +
      '<h3 style="margin:18px 0 8px">' + esc(L('الطلبات المقدمة', 'Submitted requests')) + ' (' + data.requests.length + ')</h3>' +
      (data.requests.length ? data.requests.map((r) => row('<strong>' + esc(r.username) + '</strong>' + kv(L('الخطة المطلوبة', 'Requested plan'), planName(r.plan)) + kv(L('التاريخ', 'Date'), fmtDateTime(r.at)) +
        '<div class="bot-actions" style="margin-top:8px"><select data-sp-months="' + esc(r.id) + '">' + monthOpts(1) + '</select><button class="btn primary small" data-sp="approve" data-id="' + esc(r.id) + '">' + esc(L('موافق', 'Approve')) + '</button><button class="btn danger small" data-sp="reject" data-id="' + esc(r.id) + '">' + esc(L('رفض', 'Reject')) + '</button></div>')).join('') : '<div class="card"><p class="muted">' + esc(L('لا توجد طلبات.', 'No requests.')) + '</p></div>') +
      '<h3 style="margin:18px 0 8px">' + esc(L('الخطط الحالية', 'Current plans')) + ' (' + data.subs.length + ')</h3>' +
      (data.subs.length ? data.subs.map((s) => row('<strong>' + esc(s.username) + '</strong>' + kv(L('البوتات الشغالة', 'Running bots'), s.running + ' / ' + s.bots) + kv(L('الخطة', 'Plan'), planName(s.plan)) + kv(L('مدة الاشتراك', 'Duration'), s.months ? L(MONTH_LBL[s.months] ? MONTH_LBL[s.months][0] : s.months + ' شهر', MONTH_LBL[s.months] ? MONTH_LBL[s.months][1] : s.months + ' months') : '—') + kv(L('البداية', 'Start'), fmtDay(s.start)) + kv(L('النهاية', 'End'), fmtDay(s.end)) +
        '<div class="bot-actions" style="margin-top:8px"><button class="btn danger small" data-sp="cancel" data-id="' + esc(s.id) + '" data-name="' + esc(s.username) + '">' + esc(L('إلغاء الاشتراك', 'Cancel subscription')) + '</button></div>')).join('') : '<div class="card"><p class="muted">' + esc(L('لا توجد اشتراكات حالية.', 'No active subscriptions.')) + '</p></div>');
    el('staffPlansBody').innerHTML = html;
  }
  async function staffPlanAction(act, id, name) {
    try {
      if (act === 'approve') { const m = Number((document.querySelector('select[data-sp-months="' + id + '"]') || {}).value) || 1; await api('/staff/plans/' + encodeURIComponent(id) + '/approve', { method: 'POST', body: { months: m } }); toast(L('تم تفعيل الخطة', 'Plan activated'), 'ok'); }
      else if (act === 'reject') { await api('/staff/plans/' + encodeURIComponent(id) + '/reject', { method: 'POST' }); }
      else if (act === 'cancel') { if (!window.confirm(L('إلغاء اشتراك ' + name + '؟', 'Cancel the subscription of ' + name + '?'))) return; await api('/staff/plans/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }); toast(L('تم إلغاء الاشتراك', 'Subscription canceled'), 'ok'); }
    } catch (err) { if (!err.unauthorized && !lockedOut(err)) toast(err.message, 'err'); }
    renderStaffPlans();
  }
  async function staffPlanAdd() {
    try {
      await api('/staff/plans/add', { method: 'POST', body: { username: el('spUser').value, plan: el('spPlan').value, months: Number(el('spMonths').value) } });
      toast(L('تمت إضافة الخطة', 'Plan added'), 'ok'); el('spUser').value = '';
    } catch (err) { if (!err.unauthorized && !lockedOut(err)) toast(err.message, 'err'); }
    renderStaffPlans();
  }

  // ----- إدارة صلاحيات -----
  const SEC_KEYS = ['site', 'visitlog', 'accounts'];
  const chk = (id, perms) => '<div class="perm-chk">' + SEC_KEYS.map((k) => '<label><input type="checkbox" data-sec="' + k + '" data-for="' + esc(id) + '"' + (perms.includes(k) ? ' checked' : '') + ' /> ' + esc(t('staff.sec.' + k)) + '</label>').join('') + '</div>';
  async function renderPerms() {
    try {
      const data = await api('/staff/perms');
      const plain = data.accounts.filter((a) => !a.perms.length);
      const admins = data.accounts.filter((a) => a.perms.length);
      el('permAdd').innerHTML = plain.length
        ? '<select id="permSel"><option value="">' + esc(t('staff.pickAcct')) + '</option>' + plain.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.username) + '</option>').join('') + '</select>' +
          chk('new', []) + '<button class="btn primary small" data-perm="add" type="button">' + esc(t('staff.addAdmin')) + '</button>'
        : '<p class="muted">' + esc(t('staff.noAccts')) + '</p>';
      el('permsList').innerHTML = admins.map((a) => '<div class="card perm-row"><strong>' + esc(a.username) + ' <span class="acct-badge">' + esc(t('staff.admin')) + '</span></strong>' + chk(a.id, a.perms) +
        '<div class="bot-actions"><button class="btn ghost small" data-perm="save" data-id="' + esc(a.id) + '">' + esc(t('staff.savePerms')) + '</button><button class="btn danger small" data-perm="revoke" data-id="' + esc(a.id) + '">' + esc(t('staff.revoke')) + '</button></div></div>').join('');
      renderActivity();
    } catch (err) {
      if (lockedOut(err)) return;
      if (!err.unauthorized) toast(err.message, 'err');
    }
  }
  async function renderActivity() {
    try {
      const data = await api('/staff/activity');
      const secs = (v) => String(v || '').split(',').filter(Boolean).map((k) => t('staff.sec.' + k)).join('، ');
      el('activityBody').innerHTML = data.items.length ? data.items.map((i) => '<tr><td>' + esc(fmtDateTime(i.t)) + '</td><td>' + esc(i.actor) + '</td><td>' + esc(t('staff.act.' + i.action, { target: i.target, n: i.detail, secs: secs(i.detail) })) + '</td></tr>').join('')
        : '<tr><td colspan="3" class="muted">' + esc(t('staff.noAct')) + '</td></tr>';
    } catch (err) { if (!lockedOut(err) && !err.unauthorized) toast(err.message, 'err'); }
  }
  const pickedPerms = (id) => Array.from(document.querySelectorAll('input[data-for="' + id + '"]')).filter((c) => c.checked).map((c) => c.dataset.sec);
  async function permAction(act, id) {
    try {
      if (act === 'add') {
        const uid = el('permSel') ? el('permSel').value : '';
        const perms = pickedPerms('new');
        if (!uid || !perms.length) return;
        await api('/staff/perms', { method: 'POST', body: { userId: uid, perms } });
      } else if (act === 'save') {
        await api('/staff/perms', { method: 'POST', body: { userId: id, perms: pickedPerms(id) } });
      } else if (act === 'revoke') {
        await api('/staff/perms/' + encodeURIComponent(id), { method: 'DELETE' });
      }
      toast(t('staff.saved'), 'ok');
    } catch (err) { if (!err.unauthorized && !lockedOut(err)) toast(err.message, 'err'); }
    renderPerms();
  }

  // ---------- navigation ----------
  async function goPage(page) {
    const secKey = SEC_OF[page];
    if (secKey) {
      await refreshStaffState();
      const st = (state.staff.sections || {})[secKey];
      if (!st || st === 'none') { return; }
      if (st === 'locked' && !(await unlockTier(secKey))) return;
    }
    state.page = page;
    document.querySelectorAll('.page').forEach((s) => { s.hidden = s.id !== 'page-' + page; });
    document.querySelectorAll('.nav-item').forEach((item) => { item.classList.toggle('active', item.dataset.page === page); });
    el('pageTitle').textContent = t(PAGE_TITLES[page] || 'nav.bots');
    renderCurrent();
  }

  function renderCurrent() {
    el('pageTitle').textContent = t(PAGE_TITLES[state.page] || 'nav.bots');
    if (state.page === 'bots') renderBots();
    if (state.page === 'commands') renderCommands();
    if (state.page === 'status') { renderPresence(); renderStatus(); loadLogs(); loadStats(false); }
    if (state.page === 'filter') renderFilters(true);
    if (state.page === 'autoreplies') renderAutoReplies(true);
    if (state.page === 'about') renderAbout();
    if (state.page === 'plans') renderPlans();
    if (state.page === 'welcome') renderWelcome();
    if (state.page === 'replies') renderReplies();
    if (state.page === 'settings') renderSettings();
    if (state.page === 'radio') renderRadio();
    if (state.page === 'staff-admin') renderAdmin();
    if (state.page === 'staff-visits') renderVisits();
    if (state.page === 'staff-accounts') renderAccounts();
    if (state.page === 'staff-plans') renderStaffPlans();
    if (state.page === 'staff-perms') renderPerms();
  }

  async function refreshBots(silent) {
    try {
      const data = await api('/bots');
      state.bots = data.bots || [];
      if (state.selectedId && !state.bots.some((b) => b.id === state.selectedId)) state.selectedId = null;
      if (!state.selectedId && state.bots.length) state.selectedId = state.bots[0].id;
      renderPicker();
      if (state.page === 'bots') renderBots();
      if (state.page === 'status') { renderStatus(); loadLogs(); }
      if (state.page === 'staff-admin') renderAdmin();
      const online = state.bots.filter((b) => b.runtime && b.runtime.status === 'online').length;
      el('serverDot').className = 'dot ' + (online ? 'on' : 'off');
      el('serverState').textContent = state.bots.length ? t('server.count', { online, total: state.bots.length }) : t('server.none');
    } catch (err) {
      if (!err.unauthorized && !silent) toast(err.message, 'err');
      el('serverDot').className = 'dot off';
      el('serverState').textContent = t('server.down');
    }
  }

  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(() => { if (!document.hidden) refreshBots(true); }, 4000);
    setInterval(() => { if (state.page === 'status' && !document.hidden) renderStatus(); }, 1000);
    setInterval(() => { if (state.page === 'status' && !document.hidden) loadStats(true); }, 15000);
  }

  async function handleBotAction(action, botId, quiet) {
    const bot = state.bots.find((b) => b.id === botId);
    if (action === 'commands' || action === 'status') {
      state.selectedId = botId; renderPicker(); goPage(action); return;
    }
    if (!bot && action !== 'delete') {
      await refreshBots(true);
    }
    if (action === 'delete') {
      const name = bot ? (bot.displayName || bot.username) : '';
      if (!window.confirm(t('confirm.delete', { name }))) return;
      try {
        await api('/bots/' + encodeURIComponent(botId), { method: 'DELETE' });
        toast(t('toast.deleted'), 'ok');
        await refreshBots(true);
        if (!quiet) goPage('bots');
      } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
      return;
    }
    try {
      await api('/bots/' + encodeURIComponent(botId) + '/' + action, { method: 'POST' });
      await refreshBots(true);
      const fresh = state.bots.find((b) => b.id === botId);
      const rt = (fresh && fresh.runtime) || {};
      if (rt.status === 'error') toast(rt.error || '', 'err');
      else toast(t(action === 'stop' ? 'toast.stopped' : action === 'restart' ? 'toast.restarted' : 'toast.started'), 'ok');
    } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
  }

  async function addBot() {
    const input = el('tokenInput');
    const button = el('addBotBtn');
    const token = input.value.trim();
    el('addError').textContent = '';
    el('addedCard').hidden = true;
    el('mainPick').hidden = true;
    if (!token) { el('addError').textContent = t('add.empty'); return; }
    button.disabled = true;
    button.textContent = t('add.busy');
    try {
      const data = await api('/bots', { method: 'POST', body: { token, lang: (document.querySelector('input[name=addLang]:checked') || {}).value || 'ar' } });
      const bot = data.bot;
      input.value = '';
      el('addedCard').innerHTML = avatarHtml(bot) + '<div class="bot-meta"><strong>' + esc(bot.displayName || bot.username) + '</strong><small>@' + esc(bot.username) + ' · ' + esc(statusLabel(bot.runtime && bot.runtime.status)) + '</small></div>';
      el('addedCard').hidden = false;
      state.selectedId = bot.id;
      await refreshBots(true); refreshPlan();
      const rt = bot.runtime || {};
      if (rt.status === 'error') toast(rt.error || t('add.addedNotRunning'), 'err');
      else toast(t('add.ok'), 'ok');
      const picking = rt.status === 'online' ? await offerMainPick(bot) : false;
      if (!picking) setTimeout(() => goPage('bots'), 1400);
    } catch (err) {
      if (!err.unauthorized) { if (err.code === 'plan_limit') el('addError').innerHTML = limitMsgHtml(err.message); else el('addError').textContent = err.message; }
    } finally {
      button.disabled = false;
      button.textContent = t('add.btn');
    }
  }


  // ---------- theme ----------
  function currentTheme() { return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }
  function renderThemeBtn() { el('themeBtn').textContent = t(currentTheme() === 'light' ? 'theme.toDark' : 'theme.toLight'); }
  function toggleTheme() {
    const next = currentTheme() === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('bp_theme', next); } catch (e) { /* ignore */ }
    renderThemeBtn();
  }

  // ---------- banner (ضع ملف banner.gif / banner.png / banner.jpg / banner.webp في مجلد public عشان يستبدل البانر المتحرك) ----------
  function initBanner() {
    const names = ['banner.webp', 'banner.gif', 'banner.png', 'banner.jpg'];
    const tryNext = (i) => {
      if (i >= names.length) return;
      const img = new Image();
      img.onload = () => {
        const box = el('siteBanner');
        box.classList.add('has-img');
        const pic = document.createElement('img');
        pic.src = '/' + names[i] + '?v=1';
        pic.alt = '';
        box.appendChild(pic);
      };
      img.onerror = () => tryNext(i + 1);
      img.src = '/' + names[i] + '?v=1';
    };
    tryNext(0);
  }

  // ---------- logs ----------
  async function loadLogs() {
    const bot = selectedBot();
    const box = el('logList');
    if (!bot) { box.innerHTML = ''; return; }
    try {
      const data = await api('/bots/' + encodeURIComponent(bot.id) + '/logs');
      const rows = data.logs || [];
      box.innerHTML = rows.length ? rows.map((r) =>
        '<div class="log-row ' + esc(r.level) + '"><span class="lt">' + esc(fmtDateTime(r.ts)) + '</span><span class="lv">' + esc(r.level) + '</span><span class="lm">' + esc(r.msg) + '</span></div>').join('')
        : '<p class="muted small">' + esc(t('logs.empty')) + '</p>';
    } catch (err) { /* ignore */ }
  }

  // ---------- auto replies ----------
  const ar = { botId: null, rules: [], msgIntent: false };
  function newRule() { return { id: 'r' + Math.random().toString(36).slice(2, 10), trigger: '', match: 'whole', replies: [''], asReply: true, mention: false, multi: 'random' }; }

  async function renderAutoReplies(reload) {
    const bot = selectedBot();
    el('arEmptyBots').hidden = !!bot;
    el('arBody').hidden = !bot;
    if (!bot) return;
    if (reload || ar.botId !== bot.id) {
      try {
        const data = await api('/bots/' + encodeURIComponent(bot.id) + '/autoreplies');
        ar.botId = bot.id; ar.rules = data.rules || []; ar.msgIntent = !!data.msgIntent;
      } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return; }
    }
    drawRules();
  }

  function seg(name, idx, value, options) {
    return '<div class="seg">' + options.map((o) =>
      '<button type="button" data-ar="' + name + '" data-i="' + idx + '" data-v="' + o[0] + '" class="' + (String(value) === String(o[0]) ? 'active' : '') + '">' + esc(t(o[1])) + '</button>').join('') + '</div>';
  }

  function drawRules() {
    const warnBox = el('arWarn');
    const needIntent = ar.rules.length > 0 && !ar.msgIntent && (selectedBot().runtime || {}).status === 'online';
    warnBox.hidden = !needIntent;
    warnBox.textContent = needIntent ? t('ar.needIntent') : '';
    el('arRules').innerHTML = ar.rules.length ? ar.rules.map((r, i) => {
      const replies = r.replies.map((txt, j) =>
        '<div class="ar-reply"><textarea data-ar-reply="' + i + '" data-j="' + j + '" placeholder="' + esc(t('ar.replyPh')) + '">' + esc(txt) + '</textarea>' +
        (r.replies.length > 1 ? '<button type="button" class="btn ghost small" data-ar="delreply" data-i="' + i + '" data-j="' + j + '">' + esc(t('ar.removeReply')) + '</button>' : '') + '</div>').join('');
      return '<div class="ar-rule">' +
        '<h4><span>' + esc(t('ar.rule')) + ' ' + (i + 1) + '</span><button type="button" class="btn danger small" data-ar="delrule" data-i="' + i + '">' + esc(t('ar.delete')) + '</button></h4>' +
        '<div class="ar-row"><label class="lbl">' + esc(t('ar.trigger')) + '</label><input type="text" data-ar-trigger="' + i + '" value="' + esc(r.trigger) + '" placeholder="' + esc(t('ar.triggerPh')) + '" /></div>' +
        '<div class="ar-row"><label class="lbl">' + esc(t('ar.match')) + '</label>' + seg('match', i, r.match, [['whole', 'ar.matchWhole'], ['word', 'ar.matchWord']]) + '</div>' +
        '<div class="ar-row"><label class="lbl">' + esc(t('ar.replies')) + '</label><div style="flex:1;display:flex;flex-direction:column;gap:8px;min-width:200px">' + replies +
        '<div><button type="button" class="btn ghost small" data-ar="addreply" data-i="' + i + '">' + esc(t('ar.addReply')) + '</button></div></div></div>' +
        (r.replies.length > 1 ? '<div class="ar-row"><label class="lbl">' + esc(t('ar.multi')) + '</label>' + seg('multi', i, r.multi, [['random', 'ar.random'], ['all', 'ar.all']]) + '</div>' : '') +
        '<div class="ar-row"><label class="lbl">' + esc(t('ar.how')) + '</label>' + seg('asReply', i, r.asReply ? '1' : '0', [['1', 'ar.asReply'], ['0', 'ar.plain']]) + '</div>' +
        (r.asReply ? '<div class="ar-row"><label class="lbl">' + esc(t('ar.mention')) + '</label>' + seg('mention', i, r.mention ? '1' : '0', [['1', 'ar.mentionOn'], ['0', 'ar.mentionOff']]) + '</div>' : '') +
        '</div>';
    }).join('') : '<p class="muted" style="margin-top:12px">' + esc(t('ar.empty')) + '</p>';
  }

  async function saveAutoReplies() {
    const bot = selectedBot();
    if (!bot) return;
    try {
      const data = await api('/bots/' + encodeURIComponent(bot.id) + '/autoreplies', { method: 'PUT', body: { rules: ar.rules } });
      ar.rules = data.rules || []; ar.msgIntent = !!data.msgIntent;
      drawRules();
      toast(t('ar.saved'), 'ok');
      refreshBots(true);
    } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
  }

  // ---------- server stats ----------
  function fmtN(n) { try { return Number(n).toLocaleString(locale()); } catch (e) { return String(n); } }
  const stat = { botId: null, data: null };
  function guildOptions(guilds, selected) {
    return '<option value="">' + esc(t('stats.pick')) + '</option>' +
      guilds.map((g) => '<option value="' + esc(g.id) + '"' + (g.id === selected ? ' selected' : '') + '>' + esc(g.name) + ' (' + esc(fmtN(g.memberCount)) + ')</option>').join('');
  }
  function drawStats() {
    const d = stat.data; const box = el('statsBody'); const sel = el('mainSelect');
    if (!d) { box.innerHTML = ''; return; }
    sel.innerHTML = guildOptions(d.guilds, d.mainGuildId || '');
    sel.disabled = !d.guilds.length; el('mainSave').disabled = !d.guilds.length;
    if (!d.online) { box.innerHTML = '<p class="muted small">' + esc(t('stats.offline')) + '</p>'; return; }
    if (!d.guilds.length) { box.innerHTML = '<p class="muted small">' + esc(t('stats.noGuilds')) + '</p>'; return; }
    if (!d.main) { box.innerHTML = '<p class="muted small">' + esc(t('stats.notPicked')) + '</p>'; return; }
    const top = d.top.length ? '<ol class="top-list">' + d.top.map((u, i) =>
      '<li><span class="rk">' + (i + 1) + '</span><span class="nm">' + esc(u.name) + '</span><span class="ct">' + esc(fmtN(u.n)) + ' ' + esc(t('stats.msgs')) + '</span></li>').join('') + '</ol>'
      : '<p class="muted small">' + esc(t('stats.noData')) + '</p>';
    box.innerHTML = '<div class="status-grid"><div class="status-box"><span class="status-k">' + esc(t('stats.main')) + '</span><strong>' + esc(d.main.name) + '</strong></div>' +
      '<div class="status-box"><span class="status-k">' + esc(t('stats.members')) + '</span><strong>' + esc(fmtN(d.main.memberCount)) + '</strong></div></div>' +
      '<h4 class="sub-h">' + esc(t('stats.top')) + '</h4>' + top +
      (d.since ? '<p class="muted small">' + esc(t('stats.since')) + ': ' + esc(fmtDateTime(d.since)) + '</p>' : '');
  }
  async function loadStats(keep) {
    const bot = selectedBot();
    if (!bot) return;
    try {
      const d = await api('/bots/' + encodeURIComponent(bot.id) + '/stats');
      if (selectedBot() && selectedBot().id !== bot.id) return;
      const sel = el('mainSelect');
      const pending = keep && sel.value && stat.botId === bot.id && sel.value !== (stat.data && stat.data.mainGuildId || '');
      stat.botId = bot.id; stat.data = d;
      if (pending) { const v = sel.value; drawStats(); sel.value = v; } else drawStats();
    } catch (err) { /* ignore */ }
  }
  async function saveMain(selectEl, botId) {
    const gid = selectEl.value;
    if (!gid) return false;
    try {
      const d = await api('/bots/' + encodeURIComponent(botId) + '/main-guild', { method: 'PUT', body: { guildId: gid } });
      stat.botId = botId; stat.data = d;
      toast(t('stats.saved'), 'ok');
      refreshBots(true);
      return true;
    } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return false; }
  }
  async function offerMainPick(bot) {
    const box = el('mainPick');
    box.hidden = true;
    try {
      const d = await api('/bots/' + encodeURIComponent(bot.id) + '/stats');
      if (!d.guilds.length) return false;
      if (d.guilds.length === 1 && d.mainGuildId) return false;
      box.innerHTML = '<h4 class="sub-h">' + esc(t('add.pickTitle')) + '</h4><div class="main-row"><select id="mainPickSel">' + guildOptions(d.guilds, d.mainGuildId || '') +
        '</select><button class="btn primary small" id="mainPickSave" type="button">' + esc(t('stats.save')) + '</button></div>';
      box.hidden = false;
      el('mainPickSave').addEventListener('click', async () => {
        if (await saveMain(el('mainPickSel'), bot.id)) { box.hidden = true; setTimeout(() => goPage('bots'), 600); }
      });
      return true;
    } catch (err) { return false; }
  }

  // ---------- word filter ----------
  const fl = { botId: null, list: [], msgIntent: false };
  async function renderFilters(reload) {
    const bot = selectedBot();
    el('flEmptyBots').hidden = !!bot;
    el('flBody').hidden = !bot;
    if (!bot) return;
    if (reload || fl.botId !== bot.id) {
      el('flForm').hidden = true;
      try {
        const data = await api('/bots/' + encodeURIComponent(bot.id) + '/filters');
        fl.botId = bot.id; fl.list = data.filters || []; fl.msgIntent = !!data.msgIntent;
      } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return; }
    }
    drawFilters();
  }
  function drawFilters() {
    const need = fl.list.length > 0 && !fl.msgIntent && (selectedBot().runtime || {}).status === 'online';
    el('flWarn').hidden = !need; el('flWarn').textContent = need ? t('filter.needIntent') : '';
    el('flList').innerHTML = fl.list.length ? fl.list.map((f) =>
      '<div class="fl-item"><div class="fl-word">' + esc(f.word) + '</div><span class="chip fl-' + esc(f.penalty) + '">' + esc(t('filter.tag.' + f.penalty)) + '</span>' +
      '<button type="button" class="btn danger small" data-fl-del="' + esc(f.id) + '">' + esc(t('filter.delete')) + '</button></div>').join('')
      : '<p class="muted" style="margin-top:12px">' + esc(t('filter.empty')) + '</p>';
  }
  async function saveFilter() {
    const bot = selectedBot();
    if (!bot) return;
    const word = el('flWord').value.trim();
    if (!word) { toast(t('filter.wordPh'), 'err'); return; }
    const pen = (document.querySelector('input[name=flPen]:checked') || {}).value || 'none';
    try {
      const data = await api('/bots/' + encodeURIComponent(bot.id) + '/filters', { method: 'POST', body: { word, penalty: pen } });
      fl.list = data.filters || []; fl.msgIntent = !!data.msgIntent;
      el('flWord').value = ''; el('flForm').hidden = true;
      drawFilters(); toast(t('filter.saved'), 'ok'); refreshBots(true);
    } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
  }
  async function deleteFilter(id) {
    const bot = selectedBot();
    if (!bot) return;
    try {
      const data = await api('/bots/' + encodeURIComponent(bot.id) + '/filters/' + encodeURIComponent(id), { method: 'DELETE' });
      fl.list = data.filters || []; drawFilters(); toast(t('filter.deleted'), 'ok'); refreshBots(true);
    } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
  }

  function bindExtra() {
    initBanner();
    renderThemeBtn();
    el('themeBtn').addEventListener('click', toggleTheme);
    el('logsRefresh').addEventListener('click', loadLogs);
    el('logsClear').addEventListener('click', async () => {
      const bot = selectedBot();
      if (!bot) return;
      try { await api('/bots/' + encodeURIComponent(bot.id) + '/logs', { method: 'DELETE' }); toast(t('logs.cleared'), 'ok'); loadLogs(); } catch (err) { /* ignore */ }
    });
    el('mainSave').addEventListener('click', () => { const b = selectedBot(); if (b) saveMain(el('mainSelect'), b.id); });
    el('flAdd').addEventListener('click', () => { const r0 = document.querySelector('input[name=flPen][value=none]'); if (r0) r0.checked = true; el('flForm').hidden = false; el('flWord').focus(); });
    el('flCancel').addEventListener('click', () => { el('flForm').hidden = true; el('flWord').value = ''; });
    el('flSave').addEventListener('click', saveFilter);
    el('flWord').addEventListener('keydown', (event) => { if (event.key === 'Enter') saveFilter(); });
    el('flList').addEventListener('click', (event) => { const b = event.target.closest('[data-fl-del]'); if (b) deleteFilter(b.dataset.flDel); });
    el('arAdd').addEventListener('click', () => { ar.rules.push(newRule()); drawRules(); });
    el('arSave').addEventListener('click', saveAutoReplies);
    el('arRules').addEventListener('input', (event) => {
      const tr = event.target.dataset.arTrigger;
      if (tr !== undefined) ar.rules[+tr].trigger = event.target.value;
      const rp = event.target.dataset.arReply;
      if (rp !== undefined) ar.rules[+rp].replies[+event.target.dataset.j] = event.target.value;
    });
    el('arRules').addEventListener('click', (event) => {
      const b = event.target.closest('[data-ar]');
      if (!b) return;
      const i = +b.dataset.i; const rule = ar.rules[i]; const v = b.dataset.v;
      switch (b.dataset.ar) {
        case 'match': rule.match = v; break;
        case 'multi': rule.multi = v; break;
        case 'asReply': rule.asReply = v === '1'; break;
        case 'mention': rule.mention = v === '1'; break;
        case 'addreply': rule.replies.push(''); break;
        case 'delreply': rule.replies.splice(+b.dataset.j, 1); break;
        case 'delrule': ar.rules.splice(i, 1); break;
        default: return;
      }
      drawRules();
    });
    document.addEventListener('langchange', renderThemeBtn);
  }

  function bindEvents() {
    bindExtras();
    bindExtra();
    const forms = { login: 'formLogin', signup: 'formSignup', verify: 'formVerify', owner: 'formOwner', change: 'formChange', forgot: 'formForgot', reset: 'formReset' };
    function showForm(name) {
      Object.keys(forms).forEach((k) => { el(forms[k]).hidden = k !== name; });
      el('authTabs').hidden = name !== 'login' && name !== 'signup';
      el('ownerLink').hidden = name !== 'login' && name !== 'signup';
      document.querySelectorAll('#authTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
      el('loginError').textContent = '';
    }
    document.querySelectorAll('#authTabs button').forEach((b) => b.addEventListener('click', () => showForm(b.dataset.tab)));
    el('ownerLink').addEventListener('click', () => showForm('owner'));
    el('ownBack').addEventListener('click', () => showForm('login'));
    el('vBack').addEventListener('click', () => showForm('signup'));
    window.__showAuthForm = showForm;
    async function authDone() {
      const sess = await api('/session');
      if (sess.banned) { showBanned(); return; }
      if (sess.mustChange) { showForm('change'); el('chPass').value = ''; return; }
      showApp(); await enterApp();
    }
    el('formChange').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      try { await api('/account/password', { method: 'POST', body: { password: el('chPass').value } }); await authDone(); }
      catch (err) { el('loginError').textContent = err.message; }
    });
    el('formLogin').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      try { await api('/auth/login', { method: 'POST', body: { username: el('liName').value, password: el('liPass').value } }); await authDone(); }
      catch (err) { el('loginError').textContent = err.message; }
    });
    el('formSignup').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      const btn = el('suBtn'); const label = btn.textContent; btn.disabled = true; btn.textContent = t('auth.busy');
      try {
        await api('/auth/signup', { method: 'POST', body: { email: el('suEmail').value, username: el('suName').value, password: el('suPass').value } });
        el('verifyHint').textContent = t('auth.sent', { email: el('suEmail').value.trim() });
        el('vCode').value = ''; showForm('verify'); el('vCode').focus();
      } catch (err) { el('loginError').textContent = err.message; }
      finally { btn.disabled = false; btn.textContent = label; }
    });
    el('formVerify').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      try { await api('/auth/verify', { method: 'POST', body: { email: el('suEmail').value, code: el('vCode').value } }); await authDone(); }
      catch (err) { el('loginError').textContent = err.message; }
    });
    el('formOwner').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      try { await api('/login', { method: 'POST', body: { password: el('passwordInput').value } }); await authDone(); }
      catch (err) { el('loginError').textContent = err.message; }
    });
    el('forgotLink').addEventListener('click', () => { el('fgEmail').value = ''; showForm('forgot'); });
    el('fgBack').addEventListener('click', () => showForm('login'));
    el('rsBack').addEventListener('click', () => showForm('forgot'));
    el('formForgot').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      const btn = el('fgBtn'); const label = btn.textContent; btn.disabled = true; btn.textContent = t('auth.busy');
      try {
        await api('/auth/forgot', { method: 'POST', body: { email: el('fgEmail').value } });
        el('resetHint').textContent = t('auth.sentReset', { email: el('fgEmail').value.trim() });
        el('rsCode').value = ''; el('rsPass').value = ''; showForm('reset'); el('rsCode').focus();
      } catch (err) { el('loginError').textContent = err.message; }
      finally { btn.disabled = false; btn.textContent = label; }
    });
    el('formReset').addEventListener('submit', async (event) => {
      event.preventDefault(); el('loginError').textContent = '';
      try { await api('/auth/reset', { method: 'POST', body: { email: el('fgEmail').value, code: el('rsCode').value, password: el('rsPass').value } }); await authDone(); }
      catch (err) { el('loginError').textContent = err.message; }
    });
    showForm('login');

    el('logoutBtn').addEventListener('click', async () => {
      try { await api('/staff/lock', { method: 'POST' }); await api('/logout', { method: 'POST' }); } catch (err) { /* ignore */ }
      STATIONS.forEach((x) => radioStop(x.id));
      if (state.pollTimer) clearInterval(state.pollTimer);
      state.staff = { owner: false, sections: {} }; state.revealed = {}; state.acct = { emails: {}, temps: {} };
      updateStaffNav();
      showLogin();
    });

    document.querySelectorAll('.nav-item').forEach((item) => { item.addEventListener('click', () => goPage(item.dataset.page)); });
    document.querySelectorAll('[data-goto]').forEach((b) => { b.addEventListener('click', () => goPage(b.dataset.goto)); });

    el('botGrid').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-act]');
      if (button) handleBotAction(button.dataset.act, button.dataset.id);
    });
    el('adminList').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-adm]');
      if (button) adminAction(button.dataset.adm, button.dataset.id);
    });
    el('catalogList').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-cmd]');
      if (button) toggleCommand(button.dataset.id, button.dataset.cmd === 'add');
    });
    el('inviteLink').addEventListener('focus', (event) => event.target.select());

    el('botSelect').addEventListener('change', (event) => {
      state.selectedId = event.target.value || null;
      state.syncNote = '';
      renderCurrent();
    });

    el('toggleToken').addEventListener('click', () => {
      const input = el('tokenInput');
      input.type = input.type === 'password' ? 'text' : 'password';
    });
    el('addBotBtn').addEventListener('click', addBot);
    el('tokenInput').addEventListener('keydown', (event) => { if (event.key === 'Enter') addBot(); });

    ['stStart', 'stStop', 'stRestart'].forEach((id) => {
      el(id).addEventListener('click', () => {
        const bot = selectedBot();
        if (bot) handleBotAction(id === 'stStart' ? 'start' : id === 'stStop' ? 'stop' : 'restart', bot.id);
      });
    });

    // staff
    el('accountsList').addEventListener('click', (event) => {
      const b = event.target.closest('button[data-acc]');
      if (b) accountAction(b.dataset.acc, b.dataset.id, b.dataset.name, b.dataset.plan);
    });
    document.addEventListener('click', (event) => {
      if (event.target.closest('[data-goto-plans]')) goPage('plans');
      const r = event.target.closest('[data-plan-req]');
      if (r) { r.disabled = true; api('/plans/request', { method: 'POST', body: { plan: r.dataset.planReq } }).then(() => { toast(L('تم إرسال طلبك إلى الإدارة', 'Request sent'), 'ok'); renderPlans(); }).catch((err) => { r.disabled = false; if (!err.unauthorized) toast(err.message, 'err'); }); }
    });
    el('accountsRefresh').addEventListener('click', renderAccounts);
    el('staffPlansBody').addEventListener('click', (event) => {
      const b = event.target.closest('[data-sp]'); if (b) return staffPlanAction(b.dataset.sp, b.dataset.id, b.dataset.name);
      if (event.target.closest('#spAdd')) staffPlanAdd();
    });
    document.querySelector('#page-staff-perms').addEventListener('click', (event) => {
      const b = event.target.closest('button[data-perm]');
      if (b) permAction(b.dataset.perm, b.dataset.id);
    });
    el('pwCancel').addEventListener('click', () => closePw(false));
    el('pwModal').addEventListener('click', (event) => { if (event.target === el('pwModal')) closePw(false); });
    el('pwForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!pwResolve) return;
      const tier = pwResolve.tier;
      try {
        await api('/staff/unlock', { method: 'POST', body: { tier, password: el('pwInput').value } });
        await refreshStaffState();
        closePw(true);
      } catch (err) { el('pwError').textContent = err.message; }
    });
    el('visitsRefresh').addEventListener('click', renderVisits);

    document.addEventListener('langchange', () => {
      renderPicker();
      renderCurrent();
      refreshBots(true);
    });
  }

  // ---------- ميزات جديدة: الترحيب، تخصيص الردود، الحساب، الشروط، نشاط البوتات ----------
  const L = (a, e) => (window.I18N && window.I18N.lang === 'en' ? e : a);
  const VAR_DEFS = {
    common: [
      ['{@user}', 'منشن للعضو', 'Mentions the member'],
      ['{user}', 'اسم المستخدم', 'Username'],
      ['{name}', 'الاسم المعروض للعضو في السيرفر', 'Display name in the server'],
      ['{id}', 'آيدي العضو', 'Member ID'],
      ['{Server}', 'اسم السيرفر', 'Server name'],
      ['{serverid}', 'آيدي السيرفر', 'Server ID'],
      ['{membercount}', 'عدد أعضاء السيرفر', 'Server member count'],
      ['{date}', 'تاريخ النهارده', "Today's date"],
      ['{time}', 'الوقت الحالي (بتوقيت القاهرة)', 'Current time (Cairo)']
    ],
    welcome: [
      ['{number}', 'ترتيب العضو (رقمه في السيرفر)', "Member's number (nth member)"],
      ['{created}', 'تاريخ إنشاء حساب العضو', 'Account creation date']
    ],
    channel: [
      ['{channel}', 'اسم الروم', 'Channel name'],
      ['{#channel}', 'منشن للروم', 'Channel mention']
    ],
    cmd: [
      ['{command}', 'اسم الأمر', 'Command name'],
      ['{moderator}', 'اسم من نفّذ الأمر', 'Name of who ran the command'],
      ['{@moderator}', 'منشن من نفّذ الأمر', 'Mention of who ran the command'],
      ['{@target}', 'منشن العضو المستهدف (للأوامر التي تتضمن عضواً)', 'Mention of the target (commands with a member)'],
      ['{target}', 'اسم العضو المستهدف', 'Target name'],
      ['{targetid}', 'آيدي العضو المستهدف', 'Target ID'],
      ['{reason}', 'السبب (لو الأمر فيه سبب)', 'Reason (if the command has one)'],
      ['{amount}', 'الكمية/العدد (مثلا عدد الرسايل في clear)', 'Amount (e.g. messages count in clear)'],
      ['{minutes}', 'المدة بالدقايق (في الميوت)', 'Minutes (timeout)']
    ]
  };
  const VARS_HTML = (kind) => {
    const defs = VAR_DEFS.common.concat(kind === 'cmd' ? VAR_DEFS.channel.concat(VAR_DEFS.cmd) : kind === 'dm' ? VAR_DEFS.welcome : VAR_DEFS.welcome.concat(VAR_DEFS.channel));
    return '<div class="vars-card"><strong>' + esc(L('المتغيرات التي يمكنك استخدامها:', 'Variables you can use:')) + '</strong>' +
      defs.map((d) => '<div><code dir="ltr">' + esc(d[0]) + '</code> ' + esc(L(d[1], d[2])) + '</div>').join('') + '</div>';
  };
  const noBotCard = () => '<div class="card"><p class="muted">' + esc(L('أضف بوتاً أولاً من «إضافة بوت».', 'Add a bot first from "Add bot".')) + '</p></div>';

  function setPageHtml(id, html) { el('page-' + id).innerHTML = html; }

  // --- الترحيب
  const wel = { botId: null, data: null, channels: [], online: false };
  async function renderWelcome() {
    const bot = selectedBot();
    if (!bot) { setPageHtml('welcome', noBotCard()); return; }
    let data; let ch = { channels: [], online: false };
    try {
      data = await api('/bots/' + encodeURIComponent(bot.id) + '/welcome');
      try { ch = await api('/bots/' + encodeURIComponent(bot.id) + '/channels'); } catch (e) { /* ignore */ }
    } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return; }
    const w = data.welcome; wel.botId = bot.id;
    const chk = (id, on, label) => '<label class="chk-row"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + ' /> <span>' + esc(label) + '</span></label>';
    const chans = (ch.channels || []).map((c) => '<label class="chk-row"><input type="checkbox" name="wch" value="' + esc(c.id) + '"' + (w.channels.includes(c.id) ? ' checked' : '') + ' /> <span># ' + esc(c.name) + '</span></label>').join('');
    setPageHtml('welcome',
      '<div class="card"><h3>' + esc(L('رسالة الترحيب في الروم', 'Welcome message in channel')) + '</h3>' +
      '<p class="muted">' + esc(L('لما عضو جديد يدخل السيرفر البوت يرحب بيه.', 'When a new member joins, the bot welcomes them.')) + '</p>' +
      (!data.memIntent && (w.enabled || w.dmEnabled) && data.online ? '<div class="bot-error">' + esc(L('الترحيب محتاج تفعيل «Server Members Intent» من Discord Developer Portal (Bot ← Privileged Gateway Intents) وبعدين شغّل البوت تاني.', 'Welcome needs "Server Members Intent" enabled in the Discord Developer Portal (Bot > Privileged Gateway Intents). Then restart the bot.')) + '</div>' : '') +
      (!data.imageAvailable ? '<div class="bot-error">' + esc(L('صورة الترحيب غير متاحة على السيرفر الآن.', 'Welcome image is not available on this server right now.')) + '</div>' : '') +
      chk('wlOn', w.enabled, L('تفعيل الترحيب في الروم', 'Enable welcome in channel')) +
      '<div class="field"><span>' + esc(L('نوع الترحيب', 'Welcome type')) + '</span>' +
      '<label class="chk-row"><input type="radio" name="wlMode" value="detailed"' + (w.mode === 'detailed' ? ' checked' : '') + ' /> <span>' + esc(L('رسالة مفصلة مخصصة + منشن للعضو (متتمسحش)', 'Custom detailed message + member mention (never deleted)')) + '</span></label>' +
      '<label class="chk-row"><input type="radio" name="wlMode" value="mention"' + (w.mode === 'mention' ? ' checked' : '') + ' /> <span>' + esc(L('منشن للعضو بس (بتتمسح تلقائي)', 'Mention only (auto-deleted)')) + '</span></label></div>' +
      '<div class="field" id="wlMsgBox"><span>' + esc(L('رسالة الترحيب', 'Welcome message')) + '</span><textarea id="wlMsg" rows="4" maxlength="1500">' + esc(w.message) + '</textarea>' + VARS_HTML('welcome') + '</div>' +
      '<div class="field" id="wlDelBox"><span>' + esc(L('تتمسح بعد (ثواني)', 'Delete after (seconds)')) + '</span><input type="number" id="wlDel" min="3" max="300" value="' + esc(w.deleteAfter) + '" /></div>' +
      '<div class="field"><span>' + esc(L('الرومات التي يرحّب فيها', 'Channels to welcome in')) + (ch.guild ? ' (' + esc(ch.guild) + ')' : '') + '</span>' +
      (chans || '<p class="muted">' + esc(ch.online ? L('لا توجد رومات نصية.', 'No text channels.') : L('شغّل البوت أولاً لتظهر الرومات.', 'Start the bot first to list channels.')) + '</p>') + '</div>' +
      chk('wlImg', w.image, L('إضافة صورة ترحيب (بشكل مشابه لـ ProBot) مع الرسالة', 'Attach a welcome image (ProBot style)')) + '</div>' +
      '<div class="card"><h3>' + esc(L('رسالة الترحيب في الخاص (DM)', 'Welcome DM')) + '</h3>' +
      chk('wlDm', w.dmEnabled, L('تفعيل رسالة الخاص', 'Enable DM')) +
      '<div class="field"><span>' + esc(L('نص رسالة الخاص', 'DM text')) + '</span><textarea id="wlDmText" rows="4" maxlength="1500">' + esc(w.dmText) + '</textarea>' + VARS_HTML('dm') + '</div>' +
      chk('wlDmMention', w.dmMention, L('منشن للعضو في الرسالة', 'Mention the member in the DM')) +
      '</div><div class="ar-actions"><button class="btn primary" id="wlSave" type="button">' + esc(L('حفظ', 'Save')) + '</button></div>');
    const sync = () => {
      const m = (document.querySelector('input[name=wlMode]:checked') || {}).value;
      el('wlMsgBox').hidden = m === 'mention'; el('wlDelBox').hidden = m !== 'mention';
    };
    document.querySelectorAll('input[name=wlMode]').forEach((r) => r.addEventListener('change', sync)); sync();
    el('wlSave').addEventListener('click', async () => {
      const body = {
        enabled: el('wlOn').checked, mode: (document.querySelector('input[name=wlMode]:checked') || {}).value,
        message: el('wlMsg').value, deleteAfter: el('wlDel').value, image: el('wlImg').checked,
        channels: Array.from(document.querySelectorAll('input[name=wch]:checked')).map((c) => c.value),
        dmEnabled: el('wlDm').checked, dmText: el('wlDmText').value, dmMention: el('wlDmMention').checked
      };
      try {
        const r = await api('/bots/' + encodeURIComponent(bot.id) + '/welcome', { method: 'PUT', body });
        toast(L('تم الحفظ', 'Saved') + (r.restarted ? L(' — يتم إعادة تشغيل البوت', ' - bot is restarting') : ''), 'ok');
        if (r.restarted) setTimeout(() => { refreshBots(true); if (state.page === 'welcome') renderWelcome(); }, 6000);
      } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
    });
  }

  // --- تخصيص رد للأوامر
  async function renderReplies() {
    const bot = selectedBot();
    if (!bot) { setPageHtml('replies', noBotCard()); return; }
    let data;
    try { data = await api('/bots/' + encodeURIComponent(bot.id) + '/replies'); } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); return; }
    const curLang = data.lang || 'ar';
    setPageHtml('replies',
      '<div class="card"><label class="field"><span>' + esc(L('لغة ردود البوت على الأوامر', 'Bot reply language')) + '</span><select id="rpLang"><option value="ar"' + (curLang === 'ar' ? ' selected' : '') + '>عربي</option><option value="en"' + (curLang === 'en' ? ' selected' : '') + '>English</option></select></label><p class="muted small">' + esc(L('تُطبَّق هذه اللغة على ردود البوت الافتراضية. أما الردود المخصصة فتبقى كما كتبتها.', 'Applies to the bot default replies. Your custom replies stay exactly as you wrote them.')) + '</p></div>' +
      '<div class="card"><p class="muted">' + esc(L('اكتب الرد الذي تريده لكل أمر. إذا تركت الخانة فارغة يعمل الأمر بشكل عادي.', 'Write a custom reply for each command. Leave empty to keep the default behavior.')) + '</p>' + VARS_HTML('cmd') + '</div>' +
      (data.commands.length ? data.commands.map((c) => '<div class="card reply-row"><strong dir="ltr">' + esc(c.slash) + '</strong> <small class="muted">' + esc(L(c.description, c.descriptionEn) || '') + '</small>' +
        '<label class="field"><span>' + esc(L('الرد المخصص:', 'Custom reply:')) + '</span><textarea rows="2" maxlength="1500" data-rid="' + esc(c.id) + '">' + esc(c.reply) + '</textarea></label></div>').join('')
        : '<div class="card"><p class="muted">' + esc(L('لا توجد أوامر مضافة بعد.', 'No commands added yet.')) + '</p></div>') +
      (data.commands.length ? '<div class="ar-actions"><button class="btn primary" id="rpSave" type="button">' + esc(L('حفظ', 'Save')) + '</button></div>' : ''));
    el('rpLang').addEventListener('change', async (ev) => {
      try { await api('/bots/' + encodeURIComponent(bot.id) + '/lang', { method: 'PUT', body: { lang: ev.target.value } }); bot.lang = ev.target.value; toast(L('تم الحفظ', 'Saved'), 'ok'); }
      catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
    });
    const btn = el('rpSave');
    if (btn) btn.addEventListener('click', async () => {
      const replies = {};
      document.querySelectorAll('#page-replies textarea[data-rid]').forEach((x) => { replies[x.dataset.rid] = x.value; });
      try { await api('/bots/' + encodeURIComponent(bot.id) + '/replies', { method: 'PUT', body: { replies } }); toast(L('تم الحفظ', 'Saved'), 'ok'); }
      catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
    });
  }

  // --- الإعدادات
  function avatarImg(sess, cls) {
    return sess.avatar ? '<img class="' + cls + '" src="' + esc(sess.avatar) + '" alt="" />' : '<span class="' + cls + ' ph">' + esc((sess.username || '?').slice(0, 1).toUpperCase()) + '</span>';
  }
  async function renderSettings() {
    const sess = state.sess || {};
    if (sess.legacy) { setPageHtml('settings', '<div class="card"><p class="muted">' + esc(L('الإعدادات متاحة للحسابات فقط. سجّل الدخول بحساب.', 'Settings are available for accounts only.')) + '</p></div>'); return; }
    setPageHtml('settings',
      '<div class="card"><h3>' + esc(L('صورة الحساب', 'Profile picture')) + '</h3><div class="set-avatar">' + avatarImg(sess, 'av-lg') +
      '<div><input type="file" id="avFile" accept="image/*" /><div class="ar-actions"><button class="btn ghost small" id="avDel" type="button">' + esc(L('إزالة الصورة', 'Remove picture')) + '</button></div></div></div></div>' +
      '<div class="card"><h3>' + esc(L('اسم المستخدم', 'Username')) + '</h3><div class="inline-form"><input type="text" id="stName" maxlength="30" value="' + esc(sess.username || '') + '" /><button class="btn primary" id="stNameSave" type="button">' + esc(L('حفظ', 'Save')) + '</button></div></div>' +
      '<div class="card"><h3>' + esc(L('الإيميل', 'Email')) + '</h3><p class="muted" dir="ltr">' + esc(sess.email || '') + '</p>' +
      (sess.owner ? '<p class="muted">' + esc(L('إيميل حساب المالك مينفعش يتغيّر من هنا.', 'The owner email cannot be changed here.')) + '</p>' :
        '<div class="field"><input type="email" id="stEmail" placeholder="new@email.com" dir="ltr" /><input type="password" id="stEmailPw" placeholder="' + esc(L('كلمة السر الحالية', 'Current password')) + '" /><button class="btn primary" id="stEmailSend" type="button">' + esc(L('إرسال رمز التأكيد', 'Send confirmation code')) + '</button>' +
        '<div id="stEmailStep2" hidden><input type="text" id="stEmailCode" inputmode="numeric" maxlength="6" placeholder="000000" dir="ltr" /><button class="btn primary" id="stEmailVerify" type="button">' + esc(L('تأكيد', 'Confirm')) + '</button></div></div>') + '</div>' +
      '<div class="card"><h3>' + esc(L('تغيير كلمة السر', 'Change password')) + '</h3><div class="field"><input type="password" id="stPwOld" placeholder="' + esc(L('كلمة السر الحالية', 'Current password')) + '" /><input type="password" id="stPwNew" placeholder="' + esc(L('كلمة السر الجديدة (8 حروف على الأقل)', 'New password (8+ chars)')) + '" /><button class="btn primary" id="stPwSave" type="button">' + esc(L('تغيير', 'Change')) + '</button></div></div>' +
      (sess.owner ? '' : '<div class="card danger-zone"><h3>' + esc(L('مسح الحساب', 'Delete account')) + '</h3><p class="muted">' + esc(L('هيتمسح حسابك وكل بوتاتك نهائي ومفيش رجوع.', 'Your account and all your bots will be permanently deleted.')) + '</p><div class="field"><input type="password" id="stDelPw" placeholder="' + esc(L('كلمة السر للتأكيد', 'Password to confirm')) + '" /><button class="btn danger" id="stDel" type="button">' + esc(L('مسح حسابي نهائي', 'Delete my account')) + '</button></div></div>'));
    const run = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg, 'ok'); } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); } };
    el('avFile').addEventListener('change', (ev) => {
      const f = ev.target.files && ev.target.files[0]; if (!f) return;
      const img = new Image(); const url = URL.createObjectURL(f);
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
        const s = Math.min(img.width, img.height); x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
        URL.revokeObjectURL(url);
        run(async () => { const r = await api('/account/avatar', { method: 'POST', body: { image: c.toDataURL('image/jpeg', 0.85) } }); state.sess.avatar = r.avatar; drawAcct(); renderSettings(); }, L('اتغيّرت الصورة', 'Picture updated'));
      };
      img.onerror = () => toast(L('الصورة غير صالحة', 'Invalid image'), 'err');
      img.src = url;
    });
    el('avDel').addEventListener('click', () => run(async () => { await api('/account/avatar', { method: 'DELETE' }); state.sess.avatar = null; drawAcct(); renderSettings(); }, L('تمت إزالة الصورة', 'Picture removed')));
    el('stNameSave').addEventListener('click', () => run(async () => { const v = el('stName').value.trim(); await api('/account/username', { method: 'POST', body: { username: v } }); state.sess.username = v; drawAcct(); }, L('تم تغيير اسم المستخدم', 'Username updated')));
    if (!sess.owner) {
      el('stEmailSend').addEventListener('click', () => run(async () => { await api('/account/email/start', { method: 'POST', body: { email: el('stEmail').value, password: el('stEmailPw').value } }); el('stEmailStep2').hidden = false; }, L('بعتنا كود على الإيميل الجديد', 'Code sent to the new email')));
      el('stEmailVerify').addEventListener('click', () => run(async () => { await api('/account/email/verify', { method: 'POST', body: { code: el('stEmailCode').value } }); state.sess = await api('/session'); renderSettings(); }, L('تم تغيير البريد الإلكتروني', 'Email updated')));
      el('stDel').addEventListener('click', () => { if (!confirm(L('متأكد؟ هيتمسح حسابك وكل بوتاتك.', 'Sure? Your account and bots will be deleted.'))) return; run(async () => { await api('/account/delete', { method: 'POST', body: { password: el('stDelPw').value } }); location.reload(); }); });
    }
    el('stPwSave').addEventListener('click', () => run(async () => { await api('/account/password-change', { method: 'POST', body: { current: el('stPwOld').value, password: el('stPwNew').value } }); el('stPwOld').value = ''; el('stPwNew').value = ''; }, L('اتغيّرت كلمة السر', 'Password changed')));
  }

  // --- قائمة الحساب أسفل السايدبار
  function drawAcct() {
    const s = state.sess || {};
    const name = s.legacy ? L('المالك', 'Owner') : (s.username || '');
    el('acctBtn').innerHTML = avatarImg(s.legacy ? {} : s, 'av-sm') + '<span class="acct-name">' + esc(name) + '</span><span class="acct-caret">▴</span>';
    el('acctSettings').hidden = !!s.legacy;
  }

  // --- شروط الاستخدام
  const TERMS_AR = '١. الموقع مخصص لإنشاء وإدارة بوتات ديسكورد بشكل قانوني وآمن فقط.\n٢. يُمنع منعاً باتاً استخدام الموقع أو البوتات في أي شيء خاطئ أو مخالف للقانون، ومنه: الاحتيال، النصب، الاختراق، التهديد، التحرش، نشر محتوى مسيء أو ممنوع، سرقة الحسابات، أو إرسال رسائل مزعجة (سبام) بشكل جماعي.\n٣. يُمنع استخدام الموقع بما يخالف شروط استخدام ديسكورد وسياساتها.\n٤. أنت المسؤول الوحيد والكامل عن كل بوت تضيفه وعن كل ما يفعله وعن أي استخدام لحسابك، وتقع المسؤولية القانونية والأخلاقية عليك أنت وحدك وليس على مالك الموقع.\n٥. مالك الموقع غير مسؤول عن أي ضرر أو خسارة أو مخالفة تنتج عن استخدامك للموقع أو للبوتات.\n٦. يحق لمالك الموقع إيقاف أي بوت أو حذف أي حساب يخالف هذه الشروط دون إنذار مسبق.\n٧. بالضغط على «أوافق» فأنت تقرّ بأنك قرأت هذه الشروط وفهمتها وتوافق عليها كاملة.';
  const TERMS_EN = '1. This site is only for creating and managing Discord bots in a lawful and safe way.\n2. You must not use the site or its bots for anything wrong or illegal, including fraud, scams, hacking, threats, harassment, abusive or prohibited content, account theft, or mass spam.\n3. You must not use the site in violation of Discord\'s terms and policies.\n4. You alone are fully responsible for every bot you add, everything it does, and any use of your account. The responsibility is yours, not the site owner\'s.\n5. The site owner is not liable for any damage, loss or violation resulting from your use of the site or the bots.\n6. The owner may stop any bot or delete any account that breaks these terms without notice.\n7. By pressing "I agree" you confirm you have read, understood and accept these terms.';
  function showTerms() {
    return new Promise((resolve) => {
      const m = el('termsModal'); el('termsText').textContent = L(TERMS_AR, TERMS_EN); el('termsOk').textContent = L('أوافق', 'I agree'); m.hidden = false;
      el('termsOk').onclick = async () => {
        try { await api('/account/terms', { method: 'POST' }); m.hidden = true; resolve(); } catch (err) { if (!err.unauthorized) toast(err.message, 'err'); }
      };
    });
  }

  // --- إدارة الموقع: نشاط البوتات والتنبيهات
  const fmtT = (ms) => new Date(ms).toLocaleString(window.I18N && window.I18N.lang === 'en' ? 'en-GB' : 'ar-EG', { timeZone: 'Africa/Cairo' });
  const KIND_LABEL = () => ({ command: L('أمر', 'Command'), message: L('رسالة', 'Message'), dm: L('خاص', 'DM'), alert: L('تنبيه', 'Alert') });
  const ALERT_LABEL = (a) => ({ ban: L('أوامر حظر جماعية', 'Mass ban commands'), kick: L('أوامر طرد جماعية', 'Mass kick commands'), message: L('رسايل جماعية من البوت', 'Mass messages sent by the bot'), dm: L('رسايل خاصة جماعية', 'Mass DMs sent by the bot') }[a.type] || a.label || a.type);
  const kv = (o) => Object.entries(o || {}).map(([k, v]) => k + ' ×' + v).join('، ');
  function alertHtml(a) {
    const rows = [
      [L('ماذا حدث', 'What happened'), ALERT_LABEL(a) + ' — ' + a.count + ' ' + L('في', 'in') + ' ' + a.windowSec + ' ' + L('ثانية', 'sec')],
      [L('السيرفر', 'Server'), a.guild],
      [L('الوقت', 'When'), fmtT(a.from) + (a.to - a.from > 1000 ? ' → ' + fmtT(a.to) : '')]
    ];
    if (a.commands && Object.keys(a.commands).length) rows.push([L('الأمر', 'Command'), kv(a.commands)]);
    if (a.actors && Object.keys(a.actors).length) rows.push([L('المنفِّذ', 'Run by'), kv(a.actors)]);
    if (a.channels && Object.keys(a.channels).length) rows.push([L('الرومات', 'Channels'), Object.entries(a.channels).map(([k, v]) => '#' + k + ' ×' + v).join('، ')]);
    if (a.targets && a.targets.length) rows.push([L('المستهدفين', 'Targets'), a.targets.join('، ')]);
    return '<div class="watch-alert' + (a.read ? '' : ' unread') + '">' + rows.map((r) => '<div><strong>' + esc(r[0]) + ':</strong> <span dir="auto">' + esc(r[1]) + '</span></div>').join('') + '</div>';
  }
  function eventHtml(e) {
    const kl = KIND_LABEL();
    let line;
    if (e.kind === 'command') {
      line = [e.command, e.target && (L('على', 'on') + ' ' + e.target), e.reason && (L('السبب', 'reason') + ': ' + e.reason), e.amount !== '' && e.amount !== undefined && ('= ' + e.amount), e.actor && (L('بواسطة', 'by') + ' ' + e.actor), e.guild && (L('في', 'in') + ' ' + e.guild + (e.channel ? ' #' + e.channel : ''))].filter(Boolean).join(' · ');
    } else line = e.text || '';
    return '<div class="watch-row"><span class="pill">' + esc(kl[e.kind] || e.kind) + '</span> <span dir="auto">' + esc(line) + '</span> <small class="muted">' + esc(fmtT(e.t)) + '</small></div>';
  }
  function botWatchHtml(botId, wd) {
    if (!wd) return '';
    const al = wd.alerts.filter((a) => a.botId === botId);
    const ev = wd.events.filter((e) => e.botId === botId).slice(0, 40);
    const unread = al.filter((a) => !a.read).length;
    return '<div class="bot-watch"><div class="watch-head"><strong>' + esc(L('تنبيهات النشاط المشبوه', 'Suspicious activity alerts')) + '</strong>' + (unread ? ' <span class="pill err">' + unread + '</span>' : '') +
      (unread ? ' <button class="btn ghost small" data-adm="readalerts" data-id="' + esc(botId) + '">' + esc(L('تمت القراءة', 'Mark read')) + '</button>' : '') + '</div>' +
      (al.length ? al.slice(0, 10).map(alertHtml).join('') : '<p class="muted small">' + esc(L('لا توجد تنبيهات.', 'No alerts.')) + '</p>') +
      '<details class="watch-log"><summary>' + esc(L('سجل نشاط البوت', 'Bot activity log')) + ' (' + ev.length + ')</summary>' +
      (ev.length ? ev.map(eventHtml).join('') : '<p class="muted small">' + esc(L('لا يوجد نشاط مسجّل بعد.', 'No activity recorded yet.')) + '</p>') + '</details></div>';
  }

  // --- الراديو (بث إذاعي عام: إذاعة القرآن الكريم من القاهرة + ميجا إف إم)
  const STATIONS = [
    { id: 'quran', ar: 'إذاعة القرآن الكريم من القاهرة', en: 'Holy Quran Radio (Cairo)', descAr: 'قرآن كريم على مدار الساعة', descEn: 'Quran recitation 24/7', url: 'https://stream.radiojar.com/8s5u5tpdtwzuv', ico: '📖' },
    { id: 'songs', ar: 'ميجا إف إم 92.7', en: 'Mega FM 92.7', descAr: 'أغاني عربي ومصري', descEn: 'Arabic & Egyptian songs', url: 'https://megafm927.radioca.st/stream', ico: '🎵' }
  ];
  const radio = { audio: {}, playing: null, vol: 0, muted: { quran: true, songs: true }, err: {} }; // يبدأ صامت وبصوت صفر في كل تحميل
  function radioAudio(st) {
    if (!radio.audio[st.id]) {
      const a = new Audio(); a.preload = 'none'; a.volume = radio.vol; a.muted = !!radio.muted[st.id];
      a.addEventListener('playing', () => { radio.err[st.id] = ''; radioPaint(); });
      a.addEventListener('waiting', radioPaint);
      a.addEventListener('pause', radioPaint);
      a.addEventListener('error', () => { radio.err[st.id] = L('تعذّر تشغيل البث الآن. حاول مرة أخرى.', 'Could not play the stream right now. Try again.'); if (radio.playing === st.id) radio.playing = null; radioPaint(); });
      radio.audio[st.id] = a;
    }
    return radio.audio[st.id];
  }
  function radioStop(id) { const a = radio.audio[id]; if (a) { a.pause(); a.removeAttribute('src'); a.load(); } if (radio.playing === id) radio.playing = null; }
  function radioToggle(id) {
    const st = STATIONS.find((x) => x.id === id); if (!st) return;
    if (radio.playing === id) { radioStop(id); radioPaint(); return; }
    STATIONS.forEach((x) => { if (x.id !== id) radioStop(x.id); });
    const a = radioAudio(st); radio.err[id] = '';
    a.src = st.url; a.volume = radio.vol; a.muted = !!radio.muted[id]; radio.playing = id;
    const pr = a.play(); if (pr && pr.catch) pr.catch(() => { radio.err[id] = L('المتصفح منع التشغيل. اضغط تشغيل تاني.', 'The browser blocked playback. Press play again.'); radio.playing = null; radioPaint(); });
    radioPaint();
  }
  function radioPaint() {
    STATIONS.forEach((st) => {
      const b = document.querySelector('[data-radio-btn="' + st.id + '"]'); if (!b) return;
      const on = radio.playing === st.id; const a = radio.audio[st.id];
      b.textContent = on ? '⏸ ' + L('إيقاف', 'Pause') : '▶ ' + L('تشغيل', 'Play');
      const stt = document.querySelector('[data-radio-state="' + st.id + '"]');
      if (stt) stt.textContent = radio.err[st.id] || (on ? (a && !a.paused && a.readyState >= 3 ? L('يعمل الآن', 'Now playing') : L('جارٍ التحميل...', 'Loading...')) : L('متوقف', 'Stopped'));
      const mb = document.querySelector('[data-radio-mute="' + st.id + '"]');
      if (mb) { const m = radio.muted[st.id] || radio.vol === 0; mb.textContent = m ? '🔇 ' + L('إلغاء الكتم', 'Unmute') : '🔊 ' + L('كتم', 'Mute'); mb.classList.toggle('muted', m); }
      const vs = document.querySelector('[data-radio-vol="' + st.id + '"]'); if (vs) vs.value = Math.round(radio.vol * 100);
      const card = document.querySelector('[data-radio-card="' + st.id + '"]'); if (card) card.classList.toggle('on', on);
    });
  }
  function renderRadio() {
    setPageHtml('radio', '<div class="card"><p class="muted">' + esc(L('بث إذاعي مباشر من الإنترنت. الصوت بيكمّل حتى لو انتقلت لصفحة تانية في الموقع.', 'Live internet radio. Audio keeps playing while you browse other pages of the site.')) + '</p></div>' +
      STATIONS.map((st) => '<div class="card radio-card" data-radio-card="' + st.id + '"><div class="radio-head"><span class="radio-ico">' + st.ico + '</span><div><strong>' + esc(L(st.ar, st.en)) + '</strong><small class="muted">' + esc(L(st.descAr, st.descEn)) + '</small></div></div>' +
        '<div class="radio-ctl"><button class="btn primary" type="button" data-radio-btn="' + st.id + '"></button>' +
        '<button class="btn ghost" type="button" data-radio-mute="' + st.id + '"></button><label class="radio-vol"><span>🔉</span><input type="range" min="0" max="100" value="' + Math.round(radio.vol * 100) + '" data-radio-vol="' + st.id + '" aria-label="' + esc(L('مستوى الصوت', 'Volume')) + '" /></label></div>' +
        '<small class="muted" data-radio-state="' + st.id + '"></small></div>').join(''));
    document.querySelectorAll('[data-radio-btn]').forEach((b) => b.addEventListener('click', () => radioToggle(b.dataset.radioBtn)));
    document.querySelectorAll('[data-radio-mute]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.radioMute;
      const nowMuted = !(radio.muted[id] || radio.vol === 0);
      if (nowMuted) radio.muted[id] = true;
      else { radio.muted[id] = false; if (radio.vol === 0) radio.vol = 0.5; }
      Object.keys(radio.audio).forEach((k) => { radio.audio[k].volume = radio.vol; radio.audio[k].muted = !!radio.muted[k]; });
      radioPaint();
    }));
    document.querySelectorAll('[data-radio-vol]').forEach((r) => r.addEventListener('input', () => {
      const id = r.dataset.radioVol; radio.vol = r.value / 100;
      if (radio.vol > 0) radio.muted[id] = false;
      Object.keys(radio.audio).forEach((k) => { radio.audio[k].volume = radio.vol; radio.audio[k].muted = !!radio.muted[k]; });
      radioPaint();
    }));
    radioPaint();
  }

  function bindExtras() {
    const menu = el('acctMenu');
    el('acctBtn').addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
    document.addEventListener('click', () => menu.classList.remove('open'));
    el('acctSettings').addEventListener('click', () => { menu.classList.remove('open'); goPage('settings'); });
  }

  async function enterApp() {
    state.sess = await api('/session');
    if (!state.sess.termsAccepted) await showTerms();
    drawAcct();
    await Promise.all([refreshStaffState(), refreshBots(true)]);
    startAds();
    await goPage('bots');
    startPolling();
  }

  async function boot() {
    bindEvents();
    try {
      const sess = await api('/session');
      if (sess.banned) { showBanned(); return; }
      if (sess.mustChange) { showLogin(); window.__showAuthForm('change'); return; }
      showApp();
      await enterApp();
    } catch (err) {
      if (!err.unauthorized) showLogin();
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
