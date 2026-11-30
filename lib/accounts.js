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
const PREBAN = [];
const LIFT_ONCE = ['ux11'];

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
function cleanCode(c) { return String(c || '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, ''); }
function sha(code) { return crypto.createHash('sha256').update(cleanCode(code)).digest('hex'); }
function find(email) { return users.find((u) => u.email === email); }
const normName = (n) => String(n || '').trim().toLowerCase();
const NAME_RE = /^[\p{L}\p{N}_.\-]{2,30}$/u;
function findName(n) { n = normName(n); return users.find((u) => normName(u.username) === n); }
const resets = new Map(); // email -> {codeHash, exp, tries, sends, lastSend}

async function startSignup({ email, password, username }) {
  email = normEmail(email); username = String(username || '').trim();
  if (!EMAIL_RE.test(email)) return { status: 400, error: 'البريد الإلكتروني غير صحيح' };
  if (String(password || '').length < 8) return { status: 400, error: 'كلمة السر لازم تكون 8 حروف على الأقل' };
  if (!NAME_RE.test(username)) return { status: 400, error: 'اسم المستخدم من 2 لـ 30 حرف (حروف وأرقام و _ . - بدون مسافات)' };
  if (findName(username)) return { status: 409, error: 'اسم المستخدم مستخدم بالفعل. اختر اسماً آخر.' };
  if (find(email)) return { status: 409, error: 'هذا البريد لديه حساب بالفعل. سجّل الدخول.' };
  const now = Date.now();
  const p = pending.get(email) || { sends: 0, lastSend: 0 };
  if (p.sends >= MAX_SENDS && now - p.lastSend < 60 * 60 * 1000) return { status: 429, error: 'طلبات كثيرة. حاول بعد ساعة.' };
  if (now - p.lastSend < RESEND_GAP) return { status: 429, error: 'انتظر دقيقة قبل طلب رمز آخر.' };
  if (now - p.lastSend >= 60 * 60 * 1000) p.sends = 0;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    await mailer.send(email, 'رمز التأكيد: ' + code, 'رمز تأكيد حسابك في لوحة بوتات ستديو نخلة: ' + code + '\n\nالرمز صالح 10 دقائق. إذا لم تكن أنت من طلبه فتجاهل الرسالة.\n\nYour Studio Nakhla panel confirmation code: ' + code + ' (valid for 10 minutes).');
  } catch (err) {
    console.log('[mail] فشل الإرسال: ' + (err && err.message));
    return { status: 502, error: 'تعذّر إرسال البريد الآن. حاول مرة أخرى بعد قليل.', detail: String(err && err.message) };
  }
  pending.set(email, { codeHash: sha(code), exp: now + CODE_TTL, tries: 0, sends: p.sends + 1, lastSend: now, username, passHash: hash(password) });
  return { status: 200 };
}

function verifySignup({ email, code }) {
  email = normEmail(email);
  const p = pending.get(email);
  if (!p || Date.now() > p.exp) { pending.delete(email); return { status: 400, error: 'الكود انتهت صلاحيته. اطلب كود جديد.' }; }
  if (p.tries >= MAX_TRIES) { pending.delete(email); return { status: 429, error: 'محاولات كثيرة. اطلب رمزاً جديداً.' }; }
  p.tries += 1;
  const a = Buffer.from(sha(code)); const b = Buffer.from(p.codeHash);
  if (!crypto.timingSafeEqual(a, b)) return { status: 401, error: 'الكود غلط (باقي ' + (MAX_TRIES - p.tries) + ' محاولات)' };
  if (find(email)) { pending.delete(email); return { status: 409, error: 'هذا البريد لديه حساب بالفعل.' }; }
  if (findName(p.username)) { pending.delete(email); return { status: 409, error: 'اسم المستخدم مأخوذ. ابدأ من جديد باسم آخر.' }; }
  const user = { id: 'u' + crypto.randomBytes(8).toString('hex'), email, username: p.username, passHash: p.passHash, createdAt: Date.now() };
  if (PREBAN.includes(normName(user.username))) user.banned = { at: Date.now(), by: 'system' };
  users.push(user); save(); pending.delete(email);
  return { status: 200, user };
}

function login(username, password) {
  const u = findName(username);
  // نجري hash وهمياً لكي لا يكشف التوقيت وجود الحساب
  if (!u) { crypto.scryptSync(String(password || ''), 'x'.repeat(16), 32); return null; }
  return check(password, u.passHash) ? u : null;
}

async function startReset({ email }) {
  email = normEmail(email);
  if (!EMAIL_RE.test(email)) return { status: 400, error: 'البريد الإلكتروني غير صحيح' };
  const u = find(email);
  const now = Date.now();
  const p = resets.get(email) || { sends: 0, lastSend: 0 };
  if (p.sends >= MAX_SENDS && now - p.lastSend < 3600000) return { status: 429, error: 'طلبات كثيرة. حاول بعد ساعة.' };
  if (now - p.lastSend < RESEND_GAP) return { status: 429, error: 'انتظر دقيقة قبل طلب رمز آخر.' };
  if (now - p.lastSend >= 3600000) p.sends = 0;
  if (!u) return { status: 404, error: 'لا يوجد حساب بهذا البريد. أنشئ حساباً جديداً من تبويب إنشاء حساب.' };
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    await mailer.send(email, 'رمز استعادة كلمة السر: ' + code, 'رمز استعادة كلمة السر في لوحة بوتات ستديو نخلة: ' + code + '\n\nالرمز صالح 10 دقائق. إذا لم تكن أنت من طلبه فتجاهل الرسالة.\n\nYour Studio Nakhla panel password reset code: ' + code + ' (valid for 10 minutes).');
  } catch (err) {
    console.log('[mail] فشل الإرسال: ' + (err && err.message));
    return { status: 502, error: 'تعذّر إرسال البريد الآن. حاول مرة أخرى بعد قليل.' };
  }
  resets.set(email, { codeHash: sha(code), exp: now + CODE_TTL, tries: 0, sends: p.sends + 1, lastSend: now });
  return { status: 200 };
}

function finishReset({ email, code, password }) {
  email = normEmail(email);
  if (String(password || '').length < 8) return { status: 400, error: 'كلمة السر لازم تكون 8 حروف على الأقل' };
  const p = resets.get(email); const u = find(email);
  if (!p || !p.codeHash || !u || Date.now() > p.exp) { return { status: 400, error: 'الكود غلط أو انتهت صلاحيته. اطلب كود جديد.' }; }
  if (p.tries >= MAX_TRIES) { resets.delete(email); return { status: 429, error: 'محاولات كثيرة. اطلب رمزاً جديداً.' }; }
  p.tries += 1;
  const a = Buffer.from(sha(code)); const b = Buffer.from(p.codeHash);
  if (!crypto.timingSafeEqual(a, b)) return { status: 401, error: 'الكود غلط (باقي ' + (MAX_TRIES - p.tries) + ' محاولات)' };
  u.passHash = hash(password); delete u.mustChange; save(); resets.delete(email);
  return { status: 200, user: u };
}
function setBanned(id, on, by) {
  const u = users.find((x) => x.id === id); if (!u) return null;
  if (on) { u.banned = { at: Date.now(), by: by || '' }; delete u.banLifted; } else { delete u.banned; u.banLifted = true; }
  save(); return u;
}
function applyPreban() {
  const hit = [];
  for (const n of LIFT_ONCE) { const u = findName(n); if (u && !u.liftDone) { u.liftDone = true; if (u.banned) { delete u.banned; u.banLifted = true; } hit.lifted = true; save(); } }
  for (const n of PREBAN) { const u = findName(n); if (u && !u.banned && !u.banLifted) { u.banned = { at: Date.now(), by: 'system' }; hit.push(u); } }
  if (hit.length) save();
  return hit;
}
const SECTIONS = ['site', 'visitlog', 'accounts'];
const listUsers = () => users.map((u) => ({ id: u.id, username: u.username, createdAt: u.createdAt, perms: Array.isArray(u.perms) ? u.perms : [], mustChange: !!u.mustChange, banned: !!u.banned, plan: u.plan || 'free', planRequest: u.planRequest || null }));
function deleteUser(id) { const i = users.findIndex((u) => u.id === id); if (i < 0) return false; users.splice(i, 1); save(); return true; }
function setPerms(id, perms) {
  const u = users.find((x) => x.id === id); if (!u) return null;
  const clean = Array.from(new Set((Array.isArray(perms) ? perms : []).filter((p) => SECTIONS.includes(p))));
  if (clean.length) u.perms = clean; else delete u.perms;
  save(); return u;
}
function tempPassword(id) {
  const u = users.find((x) => x.id === id); if (!u) return null;
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let pw = ''; for (let i = 0; i < 12; i++) pw += chars[crypto.randomInt(0, chars.length)];
  u.passHash = hash(pw); u.mustChange = true; save();
  return pw;
}
function setPassword(id, pw) {
  const u = users.find((x) => x.id === id); if (!u) return false;
  u.passHash = hash(pw); delete u.mustChange; save(); return true;
}
const findByName = (n) => findName(n);
function getUser(id) { return users.find((u) => u.id === id) || null; }
function setUsername(id, name) {
  const u = getUser(id); if (!u) return { status: 404, error: 'الحساب غير موجود' };
  name = String(name || '').trim();
  if (!NAME_RE.test(name)) return { status: 400, error: 'اسم المستخدم من 2 لـ 30 حرف (حروف وأرقام و _ . - بدون مسافات)' };
  const other = findName(name);
  if (other && other.id !== id) return { status: 409, error: 'اسم المستخدم مستخدم بالفعل. اختر اسماً آخر.' };
  u.username = name; save(); return { status: 200 };
}
function checkPassword(id, pw) { const u = getUser(id); return !!(u && check(pw, u.passHash)); }
const emailChanges = new Map(); // uid -> {email, codeHash, exp, tries, lastSend}
async function startEmailChange(id, newEmail) {
  const u = getUser(id); if (!u) return { status: 404, error: 'الحساب غير موجود' };
  newEmail = normEmail(newEmail);
  if (!EMAIL_RE.test(newEmail)) return { status: 400, error: 'البريد الإلكتروني غير صحيح' };
  if (find(newEmail)) return { status: 409, error: 'هذا البريد لديه حساب بالفعل.' };
  const now = Date.now(); const p = emailChanges.get(id) || { lastSend: 0 };
  if (now - p.lastSend < RESEND_GAP) return { status: 429, error: 'انتظر دقيقة قبل طلب رمز آخر.' };
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  try {
    await mailer.send(newEmail, 'رمز تأكيد البريد الجديد: ' + code, 'رمز تأكيد البريد الجديد لحسابك في لوحة بوتات ستديو نخلة: ' + code + '\n\nالرمز صالح 10 دقائق. إذا لم تكن أنت من طلبه فتجاهل الرسالة.\n\nYour new email confirmation code: ' + code + ' (valid for 10 minutes).');
  } catch (err) { return { status: 502, error: 'تعذّر إرسال البريد الآن. حاول مرة أخرى بعد قليل.' }; }
  emailChanges.set(id, { email: newEmail, codeHash: sha(code), exp: now + CODE_TTL, tries: 0, lastSend: now });
  return { status: 200 };
}
function finishEmailChange(id, code) {
  const u = getUser(id); const p = emailChanges.get(id);
  if (!u || !p || Date.now() > p.exp) return { status: 400, error: 'الكود انتهت صلاحيته. اطلب كود جديد.' };
  if (p.tries >= MAX_TRIES) { emailChanges.delete(id); return { status: 429, error: 'محاولات كثيرة. اطلب رمزاً جديداً.' }; }
  p.tries += 1;
  const a = Buffer.from(sha(code)); const b = Buffer.from(p.codeHash);
  if (!crypto.timingSafeEqual(a, b)) return { status: 401, error: 'الكود غلط (باقي ' + (MAX_TRIES - p.tries) + ' محاولات)' };
  if (find(p.email)) { emailChanges.delete(id); return { status: 409, error: 'هذا البريد لديه حساب بالفعل.' }; }
  u.email = p.email; save(); emailChanges.delete(id);
  return { status: 200 };
}
function setFlag(id, key, val) { const u = getUser(id); if (!u) return false; if (val == null) delete u[key]; else u[key] = val; save(); return true; }
const byId = (id) => users.find((u) => u.id === id) || null;

module.exports = { findByName, setBanned, applyPreban, setUsername, checkPassword, startEmailChange, finishEmailChange, setFlag, getUser, SECTIONS, listUsers, deleteUser, setPerms, tempPassword, setPassword, startSignup, verifySignup, startReset, finishReset, login, byId, find, normEmail };
setInterval(() => { const n = Date.now(); for (const [k, v] of pending) if (n > v.exp + 3600000) pending.delete(k); for (const [k, v] of resets) if (n > v.lastSend + 7200000) resets.delete(k); }, 600000).unref();
