'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const store = require('./lib/store');
const { BotManager, validateToken } = require('./lib/botManager');
const catalog = require('./lib/catalog');
const staff = require('./lib/staff');
const accounts = require('./lib/accounts');
const plans = require('./lib/plans');
const activity = require('./lib/activity');
const botwatch = require('./lib/botwatch');
const fs = require('fs');

const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
const SESSION_COOKIE = 'bp_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SECRET = store.deriveSecret('session');

const app = express();
const manager = new BotManager();
manager.presenceFor = (bot) => plans.clampPresence(bot && bot.presence, limitsOf(bot && bot.ownerId ? bot.ownerId : 'legacy'));

app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use((req, res, next) => {
  if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) staff.logVisit(req);
  next();
});
// gzip for the static text files (cached in memory), much smaller downloads
const zlib = require('zlib');
const gzCache = new Map();
const GZ_TYPES = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8' };
app.use((req, res, next) => {
  if (req.method !== 'GET' || !/gzip/.test(req.headers['accept-encoding'] || '')) return next();
  let rel = req.path === '/' ? '/index.html' : req.path;
  const ext = path.extname(rel);
  if (!GZ_TYPES[ext] || rel.includes('..')) return next();
  const file = path.join(__dirname, 'public', rel);
  try {
    const st = fs.statSync(file);
    let c = gzCache.get(file);
    if (!c || c.mtime !== st.mtimeMs) { c = { mtime: st.mtimeMs, buf: zlib.gzipSync(fs.readFileSync(file), { level: 9 }) }; gzCache.set(file, c); }
    res.set({ 'Content-Type': GZ_TYPES[ext], 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400', 'Content-Length': c.buf.length });
    res.end(c.buf);
  } catch (e) { next(); }
});
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  setHeaders: (res, file) => {
    if (/index\.html$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    else if (/\.(js|css)$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=86400');
    else res.setHeader('Cache-Control', 'public, max-age=3600');
  }
}));

function hmac(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(String(value)).digest('hex');
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const key = part.slice(0, i).trim();
    if (!key) return;
    try {
      out[key] = decodeURIComponent(part.slice(i + 1).trim());
    } catch (err) {
      out[key] = part.slice(i + 1).trim();
    }
  });
  return out;
}

function issueSession(uid) {
  const issued = Date.now().toString(36);
  const u = Buffer.from(String(uid)).toString('base64url');
  return issued + '.' + u + '.' + hmac(issued + ':' + u);
}

function sessionUid(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const expected = hmac(parts[0] + ':' + parts[1]);
  if (parts[2].length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(parts[2]), Buffer.from(expected))) return null;
  const age = Date.now() - parseInt(parts[0], 36);
  if (!(Number.isFinite(age) && age >= 0 && age < SESSION_TTL_MS)) return null;
  const uid = Buffer.from(parts[1], 'base64url').toString();
  if (uid !== 'legacy' && !accounts.byId(uid)) return null;
  return uid;
}

function setSession(req, res, uid) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE, issueSession(uid), { httpOnly: true, sameSite: 'lax', secure: !!secure, maxAge: SESSION_TTL_MS, path: '/' });
}

function ownerEmail() {
  try { return accounts.normEmail(fs.readFileSync(path.join(store.DATA_DIR, 'legacy-owner.txt'), 'utf8')); } catch (e) { return ''; }
}
const actorName = (req) => { const u = accounts.byId(req.uid); return u ? u.username : '?'; };
const limitsOf = (uid) => { const u = uid === 'legacy' ? null : accounts.byId(uid); return plans.limitsFor(u, isOwner(u)); };
function planInfo(uid) {
  const u = uid === 'legacy' ? null : accounts.byId(uid);
  const lim = plans.limitsFor(u, isOwner(u));
  const db = store.readDb();
  const mine = db.bots.filter((b) => ownerOf(b) === uid);
  return { id: lim.id, limits: { bots: lim.bots, rules: lim.rules, adMin: lim.adMin, status: lim.status, text: lim.text }, usage: { bots: mine.length, rules: mine.reduce((n, b) => n + (Array.isArray(b.autoReplies) ? b.autoReplies.length : 0), 0) }, request: u && u.planRequest ? u.planRequest : null, end: u && u.plan && u.planEnd && Date.now() <= u.planEnd ? u.planEnd : null };
}
function isOwner(u) { return !!(u && u.email && u.email === ownerEmail()); }

const ownerOf = (bot) => bot.ownerId || 'legacy';

// إذا كان هذا البريد هو بريد صاحب الموقع، تُنقل البوتات القديمة إلى حسابه
function claimLegacy(user) {
  try {
    const f = path.join(store.DATA_DIR, 'legacy-owner.txt');
    if (!fs.existsSync(f)) return;
    if (accounts.normEmail(fs.readFileSync(f, 'utf8')) !== user.email) return;
    const db = store.readDb();
    let n = 0;
    for (const b of db.bots) if (!b.ownerId) { b.ownerId = user.id; n++; }
    if (n) { store.writeDb(db); console.log('[accounts] اتنقل ' + n + ' بوت لحساب ' + user.email); }
  } catch (e) { /* ignore */ }
}

function passwordMatches(input) {
  const current = store.getAdminPassword();
  const a = crypto.createHash('sha256').update(String(input == null ? '' : input)).digest();
  const b = crypto.createHash('sha256').update(String(current)).digest();
  return crypto.timingSafeEqual(a, b);
}

function avatarUrl(user) {
  if (!user || !user.avatar) return null;
  const ext = String(user.avatar).startsWith('a_') ? 'gif' : 'png';
  return 'https://cdn.discordapp.com/avatars/' + user.id + '/' + user.avatar + '.' + ext + '?size=128';
}

function publicBot(bot) {
  return {
    id: bot.id,
    username: bot.username,
    displayName: bot.globalName || bot.username,
    avatarUrl: bot.avatarUrl || null,
    addedAt: bot.addedAt || null,
    autoStart: bot.autoStart !== false,
    tokenHint: bot.tokenHint || '',
    enabledCommands: Array.isArray(bot.enabledCommands) ? bot.enabledCommands : [],
    mainGuildId: bot.mainGuildId || null,
    lang: bot.lang === 'en' ? 'en' : 'ar',
    presence: plans.clampPresence(bot.presence, limitsOf(ownerOf(bot))),
    filterCount: Array.isArray(bot.filters) ? bot.filters.length : 0,
    autoReplyCount: Array.isArray(bot.autoReplies) ? bot.autoReplies.length : 0,
    commandCount: Array.isArray(bot.enabledCommands) ? bot.enabledCommands.length : 0,
    runtime: manager.status(bot.id)
  };
}

const NOTIFY_KEY_PATH = path.join(require('./lib/store').DATA_DIR, 'notify-key.txt');
let NOTIFY_KEY = '';
try { NOTIFY_KEY = fs.readFileSync(NOTIFY_KEY_PATH, 'utf8').trim(); } catch (e) { /* none */ }
if (NOTIFY_KEY.length < 24) { NOTIFY_KEY = crypto.randomBytes(18).toString('hex'); try { fs.writeFileSync(NOTIFY_KEY_PATH, NOTIFY_KEY, { mode: 0o600 }); } catch (e) { /* ignore */ } }
app.get('/api/n/:k', (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).end();
  const a = Buffer.from(String(req.params.k)); const b = Buffer.from(NOTIFY_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) { noteFailure(req); return res.status(404).end(); }
  const list = accounts.listUsers().map((u) => ({ username: u.username, createdAt: u.createdAt, plan: u.plan }));
  res.set('Cache-Control', 'no-store').json({ count: list.length, users: list });
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()) });
});

app.post('/api/login', (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  const body = req.body || {};
  if (!passwordMatches(body.password)) {
    noteFailure(req);
    return res.status(401).json({ error: 'كلمة السر غلط' });
  }
  setSession(req, res, 'legacy');
  res.json({ ok: true });
});

app.post('/api/auth/signup', async (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  noteFailure(req);
  const r = await accounts.startSignup(req.body || {});
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json({ ok: true, sent: true });
});

app.post('/api/auth/verify', (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  const r = accounts.verifySignup(req.body || {});
  if (r.status !== 200) { noteFailure(req); return res.status(r.status).json({ error: r.error }); }
  claimLegacy(r.user);
  setSession(req, res, r.user.id);
  res.json({ ok: true });
});

app.post('/api/auth/login', (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  const u = accounts.login((req.body || {}).username, (req.body || {}).password);
  if (!u) { noteFailure(req); return res.status(401).json({ error: 'اسم المستخدم أو كلمة السر غلط' }); }
  claimLegacy(u);
  setSession(req, res, u.id);
  res.json({ ok: true });
});

app.post('/api/auth/forgot', async (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  noteFailure(req);
  const r = await accounts.startReset(req.body || {});
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json({ ok: true, sent: true });
});

app.post('/api/auth/reset', (req, res) => {
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  const r = accounts.finishReset(req.body || {});
  if (r.status !== 200) { noteFailure(req); return res.status(r.status).json({ error: r.error }); }
  claimLegacy(r.user);
  setSession(req, res, r.user.id);
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

const AVATAR_DIR = path.join(store.DATA_DIR, 'avatars');
app.get('/avatars/:id', (req, res) => {
  const id = String(req.params.id || '').replace(/\.jpg$/, '');
  if (!/^u[0-9a-f]{16}$/.test(id)) return res.status(404).end();
  const f = path.join(AVATAR_DIR, id + '.jpg');
  if (!fs.existsSync(f)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=300');
  res.type('jpg').sendFile(f);
});

app.use('/api', (req, res, next) => {
  const uid = sessionUid(req);
  if (uid) {
    req.uid = uid;
    const cu = uid === 'legacy' ? null : accounts.byId(uid);
    if (cu && cu.banned && !['/session', '/logout'].includes(req.path)) return res.status(403).json({ error: 'تم حظر حسابك', code: 'banned' });
    if (cu && cu.mustChange && !['/session', '/account/password', '/logout'].includes(req.path)) return res.status(403).json({ error: 'لازم تغيّر كلمة السر الأول', code: 'must_change' });
    if (cu && !cu.termsAt && !['/session', '/account/terms', '/logout'].includes(req.path)) return res.status(403).json({ error: 'لازم توافق على شروط الاستخدام الأول', code: 'terms' });
    return next();
  }
  res.status(401).json({ error: 'محتاج تسجيل دخول' });
});

app.get('/api/session', (req, res) => {
  const u = req.uid === 'legacy' ? null : accounts.byId(req.uid);
  if (u) staff.tagVisit(req, u.id, u.username);
  res.json({ ok: true, legacy: req.uid === 'legacy', username: u ? u.username : null, email: u ? u.email : null, owner: isOwner(u), banned: !!(u && u.banned), mustChange: !!(u && u.mustChange), termsAccepted: u ? !!u.termsAt : legacyTerms(), plan: planInfo(req.uid), avatar: u && u.avatarAt ? '/avatars/' + u.id + '.jpg?v=' + u.avatarAt : null });
});

const LEGACY_TERMS = path.join(store.DATA_DIR, 'legacy-terms.txt');
const legacyTerms = () => fs.existsSync(LEGACY_TERMS);

app.post('/api/account/terms', (req, res) => {
  if (req.uid === 'legacy') { try { fs.writeFileSync(LEGACY_TERMS, String(Date.now())); } catch (e) { /* ignore */ } return res.json({ ok: true }); }
  accounts.setFlag(req.uid, 'termsAt', Date.now());
  res.json({ ok: true });
});

function needUser(req, res) {
  const u = accounts.byId(req.uid);
  if (!u) { res.status(403).json({ error: 'غير متاح لدخول المالك القديم. سجّل الدخول بحساب.' }); return null; }
  return u;
}

app.post('/api/account/username', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  const r = accounts.setUsername(u.id, (req.body || {}).username);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json({ ok: true });
});

app.post('/api/account/email/start', async (req, res) => {
  const u = needUser(req, res); if (!u) return;
  if (isOwner(u)) return res.status(403).json({ error: 'إيميل حساب المالك مينفعش يتغيّر من هنا.' });
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  noteFailure(req);
  if (!accounts.checkPassword(u.id, (req.body || {}).password)) return res.status(401).json({ error: 'كلمة السر غلط' });
  const r = await accounts.startEmailChange(u.id, (req.body || {}).email);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  res.json({ ok: true });
});

app.post('/api/account/email/verify', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  const r = accounts.finishEmailChange(u.id, (req.body || {}).code);
  if (r.status !== 200) { noteFailure(req); return res.status(r.status).json({ error: r.error }); }
  res.json({ ok: true });
});

app.post('/api/account/password-change', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  const b = req.body || {};
  if (!accounts.checkPassword(u.id, b.current)) { noteFailure(req); return res.status(401).json({ error: 'كلمة السر الحالية غلط' }); }
  if (String(b.password || '').length < 8) return res.status(400).json({ error: 'كلمة السر الجديدة لازم تكون 8 حروف على الأقل' });
  accounts.setPassword(u.id, String(b.password));
  res.json({ ok: true });
});

app.post('/api/account/avatar', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
  if (!m) return res.status(400).json({ error: 'الصورة غير صالحة' });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 150 * 1024 || buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'الصورة كبيرة أو ليست JPEG' });
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
  fs.writeFileSync(path.join(AVATAR_DIR, u.id + '.jpg'), buf);
  accounts.setFlag(u.id, 'avatarAt', Date.now());
  res.json({ ok: true, avatar: '/avatars/' + u.id + '.jpg?v=' + Date.now() });
});

app.delete('/api/account/avatar', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  try { fs.unlinkSync(path.join(AVATAR_DIR, u.id + '.jpg')); } catch (e) { /* ignore */ }
  accounts.setFlag(u.id, 'avatarAt', null);
  res.json({ ok: true });
});

app.post('/api/account/delete', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  if (isOwner(u)) return res.status(403).json({ error: 'حساب المالك مينفعش يتمسح من هنا.' });
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.' });
  if (!accounts.checkPassword(u.id, (req.body || {}).password)) { noteFailure(req); return res.status(401).json({ error: 'كلمة السر غلط' }); }
  const db = store.readDb();
  db.bots = db.bots.filter((b) => { if (b.ownerId !== u.id) return true; manager.remove(b.id); return false; });
  store.writeDb(db);
  try { fs.unlinkSync(path.join(AVATAR_DIR, u.id + '.jpg')); } catch (e) { /* ignore */ }
  accounts.deleteUser(u.id);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

app.post('/api/account/password', (req, res) => {
  const u = accounts.byId(req.uid);
  if (!u) return res.status(403).json({ error: 'غير مسموح' });
  const pw = String((req.body || {}).password || '');
  if (pw.length < 8) return res.status(400).json({ error: 'كلمة السر لازم تكون 8 حروف على الأقل' });
  accounts.setPassword(u.id, pw);
  res.json({ ok: true });
});

// كل حساب يشوف بوتاته بس
app.param('id', (req, res, next, id) => {
  if (req.path.startsWith('/api/staff/') || req.originalUrl.startsWith('/api/staff/')) return next();
  const bot = store.readDb().bots.find((b) => b.id === id);
  if (bot && ownerOf(bot) !== req.uid) return res.status(404).json({ error: 'البوت غير موجود' });
  next();
});

app.post('/api/password', (req, res) => {
  if (req.uid !== 'legacy') return res.status(403).json({ error: 'غير مسموح' });
  const body = req.body || {};
  const next = String(body.password || '');
  if (next.length < 8) return res.status(400).json({ error: 'كلمة السر الجديدة لازم تكون 8 حروف على الأقل' });
  store.setAdminPassword(next);
  res.json({ ok: true });
});

app.get('/api/bots', (req, res) => {
  const db = store.readDb();
  res.json({ bots: db.bots.filter((b) => ownerOf(b) === req.uid).map(publicBot) });
});

app.post('/api/bots', async (req, res) => {
  const body = req.body || {};
  const token = String(body.token || '').trim().replace(/^Bot\s+/i, '');
  if (!token) return res.status(400).json({ error: 'اكتب توكن البوت أولاً' });
  if (token.length < 20 || /\s/.test(token)) return res.status(400).json({ error: 'شكل التوكن غير صحيح. التوكن سطر واحد طويل دون مسافات.' });

  let identity;
  try {
    identity = await validateToken(token);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const db = store.readDb();
  const chosenLang = body.lang === 'en' ? 'en' : 'ar';
  let bot = db.bots.find((b) => b.id === identity.id);
  if (bot && ownerOf(bot) !== req.uid) return res.status(409).json({ error: 'هذا البوت مضاف بالفعل على حساب آخر.' });
  if (!bot) {
    const lim = limitsOf(req.uid);
    const have = db.bots.filter((b) => ownerOf(b) === req.uid).length;
    if (have >= lim.bots) return res.status(403).json({ error: 'وصلت إلى الحد الأقصى لعدد البوتات في خطتك (' + lim.bots + '). رقِّ خطتك لإضافة المزيد.', code: 'plan_limit', limit: lim.bots });
  }
  if (bot) {
    bot.tokenEnc = store.encrypt(token);
    bot.tokenHint = token.slice(-4);
    bot.username = identity.username;
    bot.globalName = identity.global_name || identity.username;
    bot.avatarUrl = avatarUrl(identity);
    if (body.lang) bot.lang = chosenLang;
  } else {
    bot = {
      id: identity.id,
      tokenEnc: store.encrypt(token),
      tokenHint: token.slice(-4),
      username: identity.username,
      globalName: identity.global_name || identity.username,
      avatarUrl: avatarUrl(identity),
      addedAt: new Date().toISOString(),
      ownerId: req.uid === 'legacy' ? undefined : req.uid,
      autoStart: true,
      lang: chosenLang,
      enabledCommands: []
    };
    db.bots.push(bot);
  }
  store.writeDb(db);
  await manager.restart(bot);
  res.json({ bot: publicBot(store.readDb().bots.find((b) => b.id === identity.id)) });
});

app.get('/api/bots/:id', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  res.json({ bot: publicBot(bot) });
});

app.post('/api/bots/:id/start', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.autoStart = true;
  store.writeDb(db);
  const status = await manager.start(bot);
  res.json({ runtime: status });
});

app.post('/api/bots/:id/stop', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.autoStart = false;
  store.writeDb(db);
  res.json({ runtime: manager.stop(bot.id) });
});

app.post('/api/bots/:id/restart', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.autoStart = true;
  store.writeDb(db);
  const status = await manager.restart(bot);
  res.json({ runtime: status });
});

app.delete('/api/bots/:id', (req, res) => {
  const db = store.readDb();
  const index = db.bots.findIndex((b) => b.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'البوت غير موجود' });
  manager.remove(db.bots[index].id);
  db.bots.splice(index, 1);
  store.writeDb(db);
  res.json({ ok: true });
});

// ---------- سجل البوت (لصاحب الموقع فقط، وليس في إدارة الموقع) ----------
app.get('/api/bots/:id/logs', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  res.json({ logs: manager.getLogs(bot.id) });
});

app.delete('/api/bots/:id/logs', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  manager.clearLogs(bot.id);
  res.json({ ok: true });
});

// ---------- الردود التلقائية ----------
function cleanRules(input) {
  if (!Array.isArray(input)) throw new Error('شكل البيانات غلط');
  if (input.length > 50) throw new Error('أقصى عدد قواعد 50');
  return input.map((r, idx) => {
    const trigger = String((r && r.trigger) || '').trim();
    if (!trigger) throw new Error('القاعدة رقم ' + (idx + 1) + ': اكتب النص الذي سيرد عليه البوت');
    if (trigger.length > 200) throw new Error('القاعدة رقم ' + (idx + 1) + ': النص طويل');
    const replies = (Array.isArray(r.replies) ? r.replies : []).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
    if (!replies.length) throw new Error('القاعدة رقم ' + (idx + 1) + ': اكتب رد واحد على الأقل');
    if (replies.length > 20 || replies.some((x) => x.length > 2000)) throw new Error('القاعدة رقم ' + (idx + 1) + ': الردود كثيرة أو طويلة');
    return {
      id: String((r && r.id) || crypto.randomBytes(6).toString('hex')).slice(0, 40),
      trigger,
      match: r.match === 'word' ? 'word' : 'whole',
      replies,
      asReply: !!r.asReply,
      mention: !!r.asReply && !!r.mention,
      multi: r.multi === 'all' ? 'all' : 'random'
    };
  });
}

app.get('/api/bots/:id/autoreplies', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  res.json({ rules: Array.isArray(bot.autoReplies) ? bot.autoReplies : [], msgIntent: manager.status(bot.id).msgIntent });
});

app.put('/api/bots/:id/autoreplies', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  let rules;
  try { rules = cleanRules((req.body || {}).rules); } catch (err) { return res.status(400).json({ error: err.message }); }
  const lim = limitsOf(ownerOf(bot));
  const others = db.bots.filter((b) => ownerOf(b) === ownerOf(bot) && b.id !== bot.id).reduce((n, b) => n + (Array.isArray(b.autoReplies) ? b.autoReplies.length : 0), 0);
  if (others + rules.length > lim.rules) return res.status(403).json({ error: 'وصلت إلى الحد الأقصى للردود التلقائية في خطتك (' + lim.rules + '). رقِّ خطتك لإضافة المزيد.', code: 'plan_limit', limit: lim.rules });
  bot.autoReplies = rules;
  store.writeDb(db);
  manager.log(bot.id, 'info', 'auto replies saved: ' + rules.length + ' rule(s)');
  // يحتاج البوت صلاحية قراءة الرسائل (intent) لكي تعمل الردود، فنعيد تشغيله إن لم تكن مفعّلة
  const st = manager.status(bot.id);
  if (rules.length && st.status === 'online' && !st.msgIntent && bot.autoStart !== false) await manager.restart(bot);
  res.json({ rules, msgIntent: manager.status(bot.id).msgIntent });
});

// ---------- إحصائيات السيرفر الرئيسي ----------
function statsPayload(bot) {
  const guilds = manager.guildList(bot.id);
  let main = guilds.find((g) => g.id === bot.mainGuildId) || null;
  const st = main ? manager.getStats(bot.id, main.id) : { since: null, top: [] };
  return {
    online: manager.status(bot.id).status === 'online',
    guilds,
    mainGuildId: bot.mainGuildId || null,
    main: main ? { id: main.id, name: main.name, memberCount: main.memberCount, iconUrl: main.iconUrl } : null,
    top: st.top,
    since: st.since
  };
}

app.get('/api/bots/:id/stats', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  res.json(statsPayload(bot));
});

app.put('/api/bots/:id/main-guild', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const gid = String((req.body || {}).guildId || '');
  if (!/^\d{5,25}$/.test(gid)) return res.status(400).json({ error: 'اختر سيرفراً من القائمة' });
  const known = manager.guildList(bot.id);
  if (known.length && !known.some((g) => g.id === gid)) return res.status(400).json({ error: 'البوت غير موجود في هذا السيرفر' });
  bot.mainGuildId = gid;
  store.writeDb(db);
  res.json(statsPayload(bot));
});

// ---------- الحماية والفلتر ----------
const PENALTIES = ['none', 'timeout', 'ban'];

async function ensureMsgIntent(bot) {
  const st = manager.status(bot.id);
  if (st.status === 'online' && !st.msgIntent && bot.autoStart !== false) await manager.restart(bot);
}

app.get('/api/bots/:id/filters', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  res.json({ filters: Array.isArray(bot.filters) ? bot.filters : [], msgIntent: manager.status(bot.id).msgIntent });
});

app.post('/api/bots/:id/filters', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const word = String((req.body || {}).word || '').trim();
  const penalty = String((req.body || {}).penalty || 'none');
  if (!word) return res.status(400).json({ error: 'اكتب الكلمة أو الجملة' });
  if (word.length > 100) return res.status(400).json({ error: 'الكلمة طويلة (أقصى 100 حرف)' });
  if (!PENALTIES.includes(penalty)) return res.status(400).json({ error: 'اختر عقوبة' });
  bot.filters = Array.isArray(bot.filters) ? bot.filters : [];
  if (bot.filters.length >= 100) return res.status(400).json({ error: 'أقصى عدد فلاتر 100' });
  bot.filters.push({ id: crypto.randomBytes(6).toString('hex'), word, penalty, addedAt: Date.now() });
  store.writeDb(db);
  manager.log(bot.id, 'info', 'filter added (' + penalty + ')');
  await ensureMsgIntent(bot);
  res.json({ filters: bot.filters, msgIntent: manager.status(bot.id).msgIntent });
});

app.delete('/api/bots/:id/filters/:fid', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.filters = (Array.isArray(bot.filters) ? bot.filters : []).filter((f) => f.id !== req.params.fid);
  store.writeDb(db);
  manager.log(bot.id, 'info', 'filter removed');
  res.json({ filters: bot.filters, msgIntent: manager.status(bot.id).msgIntent });
});

// ---------- كتالوج الأوامر ----------
app.get('/api/bots/:id/channels', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const rt = manager.runtime.get(bot.id);
  const client = rt && rt.client && rt.client.isReady() ? rt.client : null;
  if (!client) return res.json({ online: false, channels: [] });
  const g = (bot.mainGuildId && client.guilds.cache.get(bot.mainGuildId)) || client.guilds.cache.first();
  if (!g) return res.json({ online: true, channels: [] });
  const chans = Array.from(g.channels.cache.values()).filter((c) => c.type === 0 || c.type === 5).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name }));
  res.json({ online: true, guild: g.name, channels: chans });
});

const WELCOME_DEFAULT = { enabled: false, mode: 'detailed', channels: [], message: 'أهلاً بيك {@user} في {Server}! نورتنا 🌟', deleteAfter: 10, image: false, dmEnabled: false, dmText: '', dmMention: false };

app.get('/api/bots/:id/welcome', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const st = manager.status(bot.id);
  res.json({ welcome: Object.assign({}, WELCOME_DEFAULT, bot.welcome || {}), online: st.status === 'online', memIntent: st.memIntent, imageAvailable: require('./lib/welcomeimg').available() });
});

app.put('/api/bots/:id/welcome', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const b = req.body || {};
  const ids = (Array.isArray(b.channels) ? b.channels : []).map(String).filter((x) => /^\d{5,25}$/.test(x)).slice(0, 10);
  const w = {
    enabled: !!b.enabled,
    mode: b.mode === 'mention' ? 'mention' : 'detailed',
    channels: ids,
    message: String(b.message || '').slice(0, 1500),
    deleteAfter: Math.min(300, Math.max(3, parseInt(b.deleteAfter, 10) || 10)),
    image: !!b.image,
    dmEnabled: !!b.dmEnabled,
    dmText: String(b.dmText || '').slice(0, 1500),
    dmMention: !!b.dmMention
  };
  if (w.enabled && !w.channels.length) return res.status(400).json({ error: 'اختر روماً واحداً على الأقل للترحيب.' });
  const before = !!(bot.welcome && (bot.welcome.enabled || bot.welcome.dmEnabled));
  const after = !!(w.enabled || w.dmEnabled);
  bot.welcome = w;
  store.writeDb(db);
  const st = manager.status(bot.id);
  let restarted = false;
  if (st.status === 'online' && ((after && !st.memIntent) || (before && !after && st.memIntent))) {
    restarted = true;
    manager.restart(bot).catch(() => {});
  }
  res.json({ ok: true, restarted });
});

app.put('/api/bots/:id/presence', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const b = req.body || {};
  const status = ['online', 'idle', 'dnd', 'invisible'].includes(b.status) ? b.status : 'online';
  const text = String(b.text || '').trim().slice(0, 128);
  const lim = limitsOf(ownerOf(bot));
  const cur = plans.clampPresence(bot.presence, lim);
  if (status !== cur.status && !lim.status) return res.status(403).json({ error: 'تغيير حالة الاتصال غير متاح في خطتك. رقِّ خطتك لاستخدامه.', code: 'plan_limit' });
  if (text !== ((bot.presence && bot.presence.text) || '') && !lim.text) return res.status(403).json({ error: 'الحالة المخصصة متاحة في خطة بريميوم فقط.', code: 'plan_limit' });
  bot.presence = { status, text };
  store.writeDb(db);
  const applied = manager.applyPresence(bot.id, bot);
  res.json({ ok: true, applied, presence: bot.presence });
});

app.put('/api/bots/:id/lang', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.lang = (req.body || {}).lang === 'en' ? 'en' : 'ar';
  store.writeDb(db);
  res.json({ ok: true, lang: bot.lang });
});

app.get('/api/bots/:id/replies', (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const custom = bot.customReplies || {};
  const cmds = (bot.enabledCommands || []).map((id) => catalog.findCommand(id)).filter(Boolean).map((c) => ({ id: c.id, slash: '/' + c.id, description: (c.description && (c.description.ar || c.description)) || '', descriptionEn: (c.description && c.description.en) || '', reply: String(custom[c.id] || '') }));
  res.json({ commands: cmds, lang: bot.lang === 'en' ? 'en' : 'ar' });
});

app.put('/api/bots/:id/replies', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  const input = (req.body || {}).replies || {};
  const out = {};
  for (const id of (bot.enabledCommands || [])) {
    const v = String(input[id] || '').trim().slice(0, 1500);
    if (v) out[id] = v;
  }
  bot.customReplies = out;
  store.writeDb(db);
  res.json({ ok: true });
});

app.get('/api/catalog', (req, res) => {
  res.json({ categories: catalog.publicCatalog() });
});

async function setCommand(req, res, enable) {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود', code: 'bot_not_found' });
  const cmd = catalog.findCommand(req.params.cmd);
  if (!cmd) return res.status(404).json({ error: 'الأمر غير موجود في الكتالوج', code: 'cmd_not_found' });
  const list = new Set(bot.enabledCommands || []);
  if (enable) list.add(cmd.id); else list.delete(cmd.id);
  bot.enabledCommands = Array.from(list);
  store.writeDb(db);
  const sync = await manager.syncCommands(bot);
  res.json({ enabledCommands: bot.enabledCommands, sync });
}

app.post('/api/bots/:id/commands/:cmd', (req, res) => setCommand(req, res, true));
app.delete('/api/bots/:id/commands/:cmd', (req, res) => setCommand(req, res, false));

// ---------- إدارة الموقع (ثلاث مستويات بكلمات سر منفصلة) ----------
const TIER_TTL_MS = 12 * 60 * 60 * 1000;
const attempts = new Map();

function tierCookie(tier) { return 'bp_' + tier; }

function issueTier(tier, uid) {
  const issued = Date.now().toString(36);
  return issued + '.' + hmac(tier + ':' + uid + ':' + issued);
}

function tierValid(req, tier, uid) {
  const token = parseCookies(req.headers.cookie)[tierCookie(tier)];
  if (!token) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;
  const expected = hmac(tier + ':' + uid + ':' + parts[0]);
  if (parts[1].length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expected))) return false;
  const age = Date.now() - parseInt(parts[0], 36);
  return Number.isFinite(age) && age >= 0 && age < TIER_TTL_MS;
}

function tooManyAttempts(req) {
  const key = req.ip || 'x';
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < 60000);
  attempts.set(key, list);
  return list.length >= 8;
}

function noteFailure(req) {
  const key = req.ip || 'x';
  const list = attempts.get(key) || [];
  list.push(Date.now());
  attempts.set(key, list);
}

// حالة كل قسم للمستخدم الحالي: none = ممنوع، locked = المالك ولازم كلمة سر القسم، open = مفتوح
function sectionState(req, sec) {
  const u = accounts.byId(req.uid);
  if (!u) return 'none';
  if (isOwner(u)) return staff.configured(sec) && !tierValid(req, sec, u.id) ? 'locked' : 'open';
  if (sec !== 'perms' && Array.isArray(u.perms) && u.perms.includes(sec)) return 'open';
  return 'none';
}

function requireSection(sec, ownerOnly) {
  return (req, res, next) => {
    const st = sectionState(req, sec);
    if (st !== 'open') return res.status(403).json({ error: 'غير مسموح', code: st === 'locked' ? 'locked' : 'forbidden' });
    if (ownerOnly && !isOwner(accounts.byId(req.uid))) return res.status(403).json({ error: 'للمالك بس', code: 'forbidden' });
    next();
  };
}

app.get('/api/staff/state', (req, res) => {
  const sections = {};
  for (const t of staff.TIERS) sections[t] = sectionState(req, t);
  res.json({ owner: isOwner(accounts.byId(req.uid)), sections });
});

app.post('/api/staff/unlock', (req, res) => {
  const tier = String((req.body || {}).tier || '');
  const u = accounts.byId(req.uid);
  if (!staff.TIERS.includes(tier)) return res.status(400).json({ error: 'غلط', code: 'bad_request' });
  if (!isOwner(u)) return res.status(403).json({ error: 'غير مسموح', code: 'forbidden' });
  if (tooManyAttempts(req)) return res.status(429).json({ error: 'محاولات كثيرة، انتظر دقيقة.', code: 'too_many' });
  if (!staff.configured(tier)) return res.json({ ok: true, open: true });
  if (!staff.verify(tier, (req.body || {}).password)) {
    noteFailure(req);
    return res.status(401).json({ error: 'كلمة السر غلط', code: 'wrong_password' });
  }
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(tierCookie(tier), issueTier(tier, u.id), { httpOnly: true, sameSite: 'lax', secure: !!secure, maxAge: TIER_TTL_MS, path: '/' });
  res.json({ ok: true });
});

app.post('/api/staff/lock', (req, res) => {
  for (const tier of staff.TIERS) res.clearCookie(tierCookie(tier), { path: '/' });
  res.json({ ok: true });
});

const botView = (b) => {
  const o = b.ownerId ? accounts.byId(b.ownerId) : null;
  return Object.assign(publicBot(b), { ownerName: o ? o.username : (b.ownerId ? '(محذوف)' : 'قديم (كلمة سر اللوحة)') });
};

app.get('/api/staff/bots', requireSection('site'), (req, res) => {
  res.json({ bots: store.readDb().bots.map(botView) });
});

app.post('/api/staff/bots/:id/token', requireSection('site', true), (req, res) => {
  const bot = store.readDb().bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود', code: 'bot_not_found' });
  try {
    activity.log(actorName(req), 'token_shown', bot.globalName || bot.username);
    res.json({ token: store.decrypt(bot.tokenEnc) });
  } catch (err) {
    res.status(500).json({ error: 'التوكن المخزّن غير مقروء', code: 'token_unreadable' });
  }
});

app.post('/api/staff/bots/:id/start', requireSection('site'), async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.autoStart = true; store.writeDb(db);
  res.json({ runtime: await manager.start(bot) });
});

app.post('/api/staff/bots/:id/stop', requireSection('site'), (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت غير موجود' });
  bot.autoStart = false; store.writeDb(db);
  res.json({ runtime: manager.stop(bot.id) });
});

app.delete('/api/staff/bots/:id', requireSection('site'), (req, res) => {
  const db = store.readDb();
  const i = db.bots.findIndex((b) => b.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'البوت غير موجود' });
  manager.remove(db.bots[i].id); db.bots.splice(i, 1); store.writeDb(db);
  res.json({ ok: true });
});

app.get('/api/staff/visits', requireSection('visitlog'), (req, res) => {
  const all = staff.listVisits();
  res.json({ total: all.length, visits: all.slice(0, 500).map((v) => ({ t: v.t, ip: v.ip, ua: v.ua, user: v.user || null })) });
});

app.get('/api/staff/botwatch', requireSection('site', true), (req, res) => {
  res.json({ alerts: botwatch.listAlerts(), unread: botwatch.unreadCount(), events: botwatch.listEvents() });
});

app.post('/api/staff/botwatch/read', requireSection('site', true), (req, res) => {
  botwatch.markRead(String((req.body || {}).botId || ''));
  res.json({ ok: true });
});

// ---------- الحسابات ----------
const isRunning = (b) => { const st = manager.status(b.id).status; return st === 'online' || st === 'starting'; };

app.get('/api/staff/accounts', requireSection('accounts'), (req, res) => {
  const me = isOwner(accounts.byId(req.uid));
  const bots = store.readDb().bots;
  res.json({
    owner: me,
    accounts: accounts.listUsers().map((u) => {
      const mine = bots.filter((b) => b.ownerId === u.id);
      return { id: u.id, plan: u.plan, planRequest: u.planRequest, banned: u.banned, username: u.username, createdAt: u.createdAt, isOwner: isOwner(accounts.byId(u.id)), isAdmin: u.perms.length > 0, botCount: mine.length, running: mine.filter(isRunning).length, mustChange: u.mustChange };
    })
  });
});

function targetUser(req, res) {
  const u = accounts.byId(req.params.id);
  if (!u) { res.status(404).json({ error: 'الحساب غير موجود' }); return null; }
  if (isOwner(u)) { res.status(403).json({ error: 'لا يمكن تنفيذ ذلك على حساب المالك' }); return null; }
  const me = isOwner(accounts.byId(req.uid));
  if (!me && Array.isArray(u.perms) && u.perms.length) { res.status(403).json({ error: 'للمالك بس' }); return null; }
  return u;
}

app.get('/api/plans', (req, res) => {
  res.json({ plans: Object.values(plans.PLANS), current: planInfo(req.uid) });
});
const MONTHS = [1, 2, 6, 12];
function grantPlan(u, plan, months) {
  const start = new Date(); const end = new Date(start); end.setMonth(end.getMonth() + months);
  accounts.setFlag(u.id, 'plan', plan);
  accounts.setFlag(u.id, 'planMonths', months);
  accounts.setFlag(u.id, 'planStart', start.getTime());
  accounts.setFlag(u.id, 'planEnd', end.getTime());
  accounts.setFlag(u.id, 'planRequest', null);
  reapplyPresence(u.id);
}
function clearPlan(u) {
  for (const k of ['plan', 'planMonths', 'planStart', 'planEnd', 'planRequest']) accounts.setFlag(u.id, k, null);
  reapplyPresence(u.id);
}
function reapplyPresence(uid) { for (const b of store.readDb().bots) if (b.ownerId === uid) manager.applyPresence(b.id, b); }
// انتهاء الاشتراكات
function sweepPlans() {
  for (const u of accounts.listUsers()) {
    const full = accounts.byId(u.id);
    if (full && full.plan && full.planEnd && Date.now() > full.planEnd) { activity.log('system', 'plan_expired', full.username, full.plan); clearPlan(full); }
  }
}
setInterval(sweepPlans, 10 * 60 * 1000);
setTimeout(sweepPlans, 5000);

app.post('/api/plans/request', (req, res) => {
  const u = needUser(req, res); if (!u) return;
  const p = String((req.body || {}).plan || '');
  if (!['starter', 'premium'].includes(p)) return res.status(400).json({ error: 'اختر خطة صحيحة' });
  if (plans.limitsFor(u, isOwner(u)).id === p) return res.status(400).json({ error: 'هذه خطتك الحالية بالفعل' });
  accounts.setFlag(u.id, 'planRequest', { plan: p, at: Date.now() });
  activity.log(u.username, 'plan_request', u.username, p);
  res.json({ ok: true });
});

app.get('/api/staff/plans', requireSection('accounts', true), (req, res) => {
  const bots = store.readDb().bots;
  const users = accounts.listUsers().map((x) => accounts.byId(x.id)).filter((u) => u && !isOwner(u));
  res.json({
    requests: users.filter((u) => u.planRequest).map((u) => ({ id: u.id, username: u.username, plan: u.planRequest.plan, at: u.planRequest.at })),
    subs: users.filter((u) => u.plan && u.planEnd && Date.now() <= u.planEnd).map((u) => { const mine = bots.filter((b) => b.ownerId === u.id); return { id: u.id, username: u.username, plan: u.plan, months: u.planMonths || 0, start: u.planStart || null, end: u.planEnd, bots: mine.length, running: mine.filter(isRunning).length }; })
  });
});
app.post('/api/staff/plans/add', requireSection('accounts', true), (req, res) => {
  const b = req.body || {};
  const u = accounts.findByName ? accounts.findByName(String(b.username || '').trim()) : null;
  if (!u) return res.status(404).json({ error: 'الحساب غير موجود' });
  if (isOwner(u)) return res.status(403).json({ error: 'لا يمكن تنفيذ ذلك على حساب المالك' });
  const plan = String(b.plan || ''); const months = Number(b.months);
  if (!['starter', 'premium'].includes(plan)) return res.status(400).json({ error: 'خطة غير صحيحة' });
  if (!MONTHS.includes(months)) return res.status(400).json({ error: 'مدة غير صحيحة' });
  grantPlan(u, plan, months);
  activity.log(actorName(req), 'plan_set', u.username, plan + ' ' + months);
  res.json({ ok: true });
});
app.post('/api/staff/plans/:id/approve', requireSection('accounts', true), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  if (!u.planRequest) return res.status(400).json({ error: 'لا يوجد طلب لهذا الحساب' });
  const months = Number((req.body || {}).months) || 1;
  if (!MONTHS.includes(months)) return res.status(400).json({ error: 'مدة غير صحيحة' });
  grantPlan(u, u.planRequest.plan, months);
  activity.log(actorName(req), 'plan_set', u.username, u.plan + ' ' + months);
  res.json({ ok: true });
});
app.post('/api/staff/plans/:id/reject', requireSection('accounts', true), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  accounts.setFlag(u.id, 'planRequest', null);
  activity.log(actorName(req), 'plan_reject', u.username);
  res.json({ ok: true });
});
app.post('/api/staff/plans/:id/cancel', requireSection('accounts', true), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  clearPlan(u);
  activity.log(actorName(req), 'plan_cancel', u.username);
  res.json({ ok: true });
});

app.post('/api/staff/accounts/:id/stop-bots', requireSection('accounts'), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  const db = store.readDb(); let n = 0;
  for (const b of db.bots) if (b.ownerId === u.id) { b.autoStart = false; manager.stop(b.id); n++; }
  store.writeDb(db);
  activity.log(actorName(req), 'bots_stopped', u.username, n + '');
  res.json({ ok: true, stopped: n });
});

app.post('/api/staff/accounts/:id/ban', requireSection('accounts'), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  accounts.setBanned(u.id, true, actorName(req));
  const db = store.readDb(); let n = 0;
  for (const b of db.bots) if (b.ownerId === u.id) { b.autoStart = false; manager.stop(b.id); n++; }
  store.writeDb(db);
  activity.log(actorName(req), 'account_banned', u.username, n + '');
  res.json({ ok: true, stopped: n });
});

app.post('/api/staff/accounts/:id/unban', requireSection('accounts'), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  accounts.setBanned(u.id, false);
  activity.log(actorName(req), 'account_unbanned', u.username, '');
  res.json({ ok: true });
});

app.delete('/api/staff/accounts/:id', requireSection('accounts'), (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  const db = store.readDb(); let n = 0;
  db.bots = db.bots.filter((b) => { if (b.ownerId !== u.id) return true; manager.remove(b.id); n++; return false; });
  store.writeDb(db);
  accounts.deleteUser(u.id);
  activity.log(actorName(req), 'account_deleted', u.username, n + '');
  console.log('[accounts] تم حذف حساب ' + u.username + ' و' + n + ' بوت');
  res.json({ ok: true, botsDeleted: n });
});

app.post('/api/staff/accounts/:id/email', requireSection('accounts', true), (req, res) => {
  const u = accounts.byId(req.params.id);
  if (!u) return res.status(404).json({ error: 'الحساب غير موجود' });
  activity.log(actorName(req), 'email_shown', u.username);
  res.json({ email: u.email });
});

app.post('/api/staff/accounts/:id/temp-password', requireSection('accounts', true), (req, res) => {
  const u = accounts.byId(req.params.id);
  if (!u) return res.status(404).json({ error: 'الحساب غير موجود' });
  if (isOwner(u)) return res.status(403).json({ error: 'مينفعش على حساب المالك من هنا' });
  const tp = accounts.tempPassword(u.id);
  activity.log(actorName(req), 'temp_password', u.username);
  res.json({ password: tp });
});

// ---------- إدارة صلاحيات (للمالك بس) ----------
app.get('/api/staff/perms', requireSection('perms', true), (req, res) => {
  res.json({ sections: accounts.SECTIONS, accounts: accounts.listUsers().filter((u) => !isOwner(accounts.byId(u.id))).map((u) => ({ id: u.id, username: u.username, perms: u.perms })) });
});

app.post('/api/staff/perms', requireSection('perms', true), (req, res) => {
  const u = accounts.byId((req.body || {}).userId);
  if (!u || isOwner(u)) return res.status(404).json({ error: 'الحساب غير موجود' });
  const had = Array.isArray(u.perms) && u.perms.length > 0;
  const nu = accounts.setPerms(u.id, (req.body || {}).perms);
  const now = nu && Array.isArray(nu.perms) ? nu.perms : [];
  activity.log(actorName(req), !now.length ? 'admin_removed' : had ? 'perms_changed' : 'admin_added', u.username, now.join(','));
  res.json({ ok: true });
});

app.delete('/api/staff/perms/:id', requireSection('perms', true), (req, res) => {
  const u = accounts.byId(req.params.id);
  if (!u || isOwner(u)) return res.status(404).json({ error: 'الحساب غير موجود' });
  accounts.setPerms(u.id, []);
  activity.log(actorName(req), 'admin_removed', u.username);
  res.json({ ok: true });
});

app.get('/api/staff/activity', requireSection('perms', true), (req, res) => {
  res.json({ items: activity.list() });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'غير موجود' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const KEEP_ALIVE_URL = process.env.KEEP_ALIVE_URL;

const server = app.listen(PORT, () => {
  console.log('[panel] شغال على المنفذ ' + PORT);
  if (KEEP_ALIVE_URL) {
    const target = KEEP_ALIVE_URL.replace(/\/+$/, '') + '/api/health';
    setInterval(() => {
      fetch(target).catch(() => {});
    }, 10 * 60 * 1000);
    console.log('[panel] keep-alive على ' + target);
  }
  try {
    const nb = accounts.applyPreban();
    const dbb = store.readDb(); let ch = false;
    for (const b of dbb.bots) { const o = b.ownerId && accounts.byId(b.ownerId); if (o && o.banned && b.autoStart !== false) { b.autoStart = false; ch = true; } }
    if (ch) store.writeDb(dbb);
    console.log('[ban] ' + (nb.length ? 'banned ' + nb.map((x) => x.username).join(',') : 'no new preban') + '; ux11 exists: ' + !!accounts.listUsers().find((x) => x.username.toLowerCase() === 'ux11'));
  } catch (e) { console.log('[ban] error ' + e.message); }
  const db = store.readDb();
  console.log('[panel] عدد البوتات المحفوظة: ' + db.bots.length);
  for (const bot of db.bots) {
    if (bot.autoStart === false) continue;
    manager.start(bot).then((status) => {
      console.log('[panel] بوت ' + (bot.globalName || bot.username) + ' → ' + status.status + (status.error ? ' (' + status.error + ')' : ''));
    }).catch(() => {});
  }
});

function shutdown() {
  manager.stopAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
