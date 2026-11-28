'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const mailer = require('./mailer');

const FILE = path.join(store.DATA_DIR, 'accounts.json');
const CODE_TTL = 10 * 60 * 1000;
const MAX_TRIES = 5;
const RESEND_GAP = 60 * 1000;
const MAX_SENDS = 4;

let users = [];
try { const raw = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (Array.isArray(raw.users)) users = raw.users; } catch (e) { /* none */ }
const pending = new Map(); // email -> {code, exp, tries, sends, lastSend, username, passHash}

function save() { fs.writeFileSync(FILE + '.tmp', JSON.stringify({ users }), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); }
function hash(pw) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
function check(pw, stored) {
  const [s, h] = String(stored || '').split(':');
  if (!s || !h) return false;
  const a = crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32); const b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const normEmail = (e) => String(e || '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@<>",;:]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i;
function sha(code) { return crypto.createHash('sha256').update(String(code)).digest('hex'); }
function find(email) { return users.find((u) => u.email === email); }

async function startSignup({ email, password, username }) {
  email = normEmail(email); username = String(username || '').trim();
  if (!EMAIL_RE.test(email)) return { status: 400, error: 'الإيميل مش مظبوط' };
  if (String(password || '').length < 8) return { status: 400, error: 'كلمة السر لازم تكون 8 حروف على الأقل' };
  if (username.length < 2 || username.length > 30) return { status: 400, error: 'اسم المستخدم من 2 لـ 30 حرف' };
  if (find(email)) return { status: 409, error: 'الإيميل ده عنده حساب بالفعل. سجّل دخول.' };
  const now = Date.now();
  const p = pending.get(email) || { sends: 0, lastSend: 0 };
  if (p.sends >= MAX_SENDS && now - p.lastSend < 60 * 60 * 1000) return { status: 429, error: 'طلبات كتير. جرّب بعد ساعة.' };
  if (now - p.lastSend < RESEND_GAP) return { status: 429, error: 'استنى دقيقة قبل ما تطلب كود تاني.' };
  if (now - p.lastSend >= 60 * 60 * 1000) p.sends = 0;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    await mailer.send(email, 'كود التأكيد: ' + code, 'كود تأكيد حسابك في لوحة بوتات ستديو نخلة: ' + code + '\n\nالكود صالح 10 دقايق. لو مش إنت اللي طلبته تجاهل الرسالة.\n\nYour Studio Nakhla panel confirmation code: ' + code + ' (valid for 10 minutes).');
  } catch (err) {
    console.log('[mail] فشل الإرسال: ' + (err && err.message));
    return { status: 502, error: 'مقدرتش أبعت الإيميل دلوقتي. جرّب تاني بعد شوية.', detail: String(err && err.message) };
  }
  pending.set(email, { codeHash: sha(code), exp: now + CODE_TTL, tries: 0, sends: p.sends + 1, lastSend: now, username, passHash: hash(password) });
  return { status: 200 };
}

function verifySignup({ email, code }) {
  email = normEmail(email);
  const p = pending.get(email);
  if (!p || Date.now() > p.exp) { pending.delete(email); return { status: 400, error: 'الكود انتهت صلاحيته. اطلب كود جديد.' }; }
  if (p.tries >= MAX_TRIES) { pending.delete(email); return { status: 429, error: 'محاولات كتير. اطلب كود جديد.' }; }
  p.tries += 1;
  const a = Buffer.from(sha(String(code || '').trim())); const b = Buffer.from(p.codeHash);
  if (!crypto.timingSafeEqual(a, b)) return { status: 401, error: 'الكود غلط (باقي ' + (MAX_TRIES - p.tries) + ' محاولات)' };
  if (find(email)) { pending.delete(email); return { status: 409, error: 'الإيميل ده عنده حساب بالفعل.' }; }
  const user = { id: 'u' + crypto.randomBytes(8).toString('hex'), email, username: p.username, passHash: p.passHash, createdAt: Date.now() };
  users.push(user); save(); pending.delete(email);
  return { status: 200, user };
}

function login(email, password) {
  const u = find(normEmail(email));
  // نعمل hash وهمي عشان التوقيت ما يكشفش وجود الحساب
  if (!u) { crypto.scryptSync(String(password || ''), 'x'.repeat(16), 32); return null; }
  return check(password, u.passHash) ? u : null;
}
const byId = (id) => users.find((u) => u.id === id) || null;

module.exports = { startSignup, verifySignup, login, byId, find, normEmail };
setInterval(() => { const n = Date.now(); for (const [k, v] of pending) if (n > v.exp + 3600000) pending.delete(k); }, 600000).unref();
