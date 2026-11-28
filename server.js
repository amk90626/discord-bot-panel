'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const store = require('./lib/store');
const { BotManager, validateToken } = require('./lib/botManager');

const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
const SESSION_COOKIE = 'bp_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SECRET = store.deriveSecret('session');

const app = express();
const manager = new BotManager();

app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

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

function issueSession() {
  const issued = Date.now().toString(36);
  return issued + '.' + hmac(issued);
}

function sessionValid(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;
  const expected = hmac(parts[0]);
  if (parts[1].length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expected))) return false;
  const age = Date.now() - parseInt(parts[0], 36);
  return Number.isFinite(age) && age >= 0 && age < SESSION_TTL_MS;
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
    commandCount: Array.isArray(bot.commands) ? bot.commands.length : 0,
    runtime: manager.status(bot.id)
  };
}

function sanitizeCommands(input) {
  if (!Array.isArray(input)) throw new Error('صيغة الأوامر مش صح');
  if (input.length > 100) throw new Error('الحد الأقصى 100 أمر للبوت الواحد');
  return input.map((raw) => {
    const item = raw && typeof raw === 'object' ? raw : {};
    const trigger = String(item.trigger || '').trim();
    const response = String(item.response || '').trim();
    if (!trigger) throw new Error('كل أمر لازم يكون ليه كلمة تشغيل');
    if (trigger.length > 120) throw new Error('كلمة التشغيل طويلة أوي (120 حرف كحد أقصى)');
    if (!response) throw new Error('اكتب الرد اللي البوت يبعته');
    if (response.length > 2000) throw new Error('الرد طويل أوي (2000 حرف كحد أقصى)');
    const match = ['exact', 'starts', 'contains'].includes(item.match) ? item.match : 'exact';
    return {
      id: item.id && String(item.id).length <= 40 ? String(item.id) : crypto.randomUUID(),
      trigger,
      match,
      response,
      enabled: item.enabled !== false,
      createdAt: item.createdAt || new Date().toISOString()
    };
  });
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()) });
});

app.post('/api/login', (req, res) => {
  const body = req.body || {};
  if (!passwordMatches(body.password)) {
    return res.status(401).json({ error: 'كلمة السر غلط' });
  }
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE, issueSession(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: !!secure,
    maxAge: SESSION_TTL_MS,
    path: '/'
  });
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
  if (sessionValid(req)) return next();
  res.status(401).json({ error: 'محتاج تسجيل دخول' });
});

app.get('/api/session', (req, res) => {
  res.json({ ok: true });
});

app.post('/api/password', (req, res) => {
  const body = req.body || {};
  const next = String(body.password || '');
  if (next.length < 8) return res.status(400).json({ error: 'كلمة السر الجديدة لازم تكون 8 حروف على الأقل' });
  store.setAdminPassword(next);
  res.json({ ok: true });
});

app.get('/api/bots', (req, res) => {
  const db = store.readDb();
  res.json({ bots: db.bots.map(publicBot) });
});

app.post('/api/bots', async (req, res) => {
  const body = req.body || {};
  const token = String(body.token || '').trim().replace(/^Bot\s+/i, '');
  if (!token) return res.status(400).json({ error: 'اكتب توكن البوت الأول' });
  if (token.length < 20 || /\s/.test(token)) return res.status(400).json({ error: 'شكل التوكن مش صح. التوكن سطر واحد طويل من غير مسافات.' });

  let identity;
  try {
    identity = await validateToken(token);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const db = store.readDb();
  let bot = db.bots.find((b) => b.id === identity.id);
  if (bot) {
    bot.tokenEnc = store.encrypt(token);
    bot.tokenHint = token.slice(-4);
    bot.username = identity.username;
    bot.globalName = identity.global_name || identity.username;
    bot.avatarUrl = avatarUrl(identity);
  } else {
    bot = {
      id: identity.id,
      tokenEnc: store.encrypt(token),
      tokenHint: token.slice(-4),
      username: identity.username,
      globalName: identity.global_name || identity.username,
      avatarUrl: avatarUrl(identity),
      addedAt: new Date().toISOString(),
      autoStart: true,
      commands: []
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
  if (!bot) return res.status(404).json({ error: 'البوت مش موجود' });
  res.json({ bot: publicBot(bot), commands: bot.commands || [] });
});

app.post('/api/bots/:id/start', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت مش موجود' });
  const status = await manager.start(bot);
  res.json({ runtime: status });
});

app.post('/api/bots/:id/stop', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت مش موجود' });
  res.json({ runtime: manager.stop(bot.id) });
});

app.post('/api/bots/:id/restart', async (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت مش موجود' });
  const status = await manager.restart(bot);
  res.json({ runtime: status });
});

app.delete('/api/bots/:id', (req, res) => {
  const db = store.readDb();
  const index = db.bots.findIndex((b) => b.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'البوت مش موجود' });
  manager.remove(db.bots[index].id);
  db.bots.splice(index, 1);
  store.writeDb(db);
  res.json({ ok: true });
});

app.get('/api/bots/:id/commands', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت مش موجود' });
  res.json({ commands: bot.commands || [] });
});

app.put('/api/bots/:id/commands', (req, res) => {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === req.params.id);
  if (!bot) return res.status(404).json({ error: 'البوت مش موجود' });
  let commands;
  try {
    commands = sanitizeCommands((req.body || {}).commands);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  bot.commands = commands;
  store.writeDb(db);
  res.json({ commands });
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'مش موجود' });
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
