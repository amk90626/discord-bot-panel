'use strict';

// كلمات سر الإدارة + سجل الزيارات. كلمات السر بتتخزن مجزّأة (scrypt) على السيرفر بس.
// عشان تحط كلمة سر جديدة: اكتب الكلمة في ملف data/pw-<tier>.txt والسيرفر بياخدها، يجزّئها، ويمسح الملف.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const TIERS = ['site', 'visitlog', 'accounts', 'perms'];
const STAFF_PATH = path.join(store.DATA_DIR, 'staff.json');
const VISITS_PATH = path.join(store.DATA_DIR, 'visits.json');
const MAX_VISITS = 5000;

let staff = {};
let visits = [];

function load() {
  try { staff = JSON.parse(fs.readFileSync(STAFF_PATH, 'utf8')) || {}; } catch (e) { staff = {}; }
  try {
    const v = JSON.parse(fs.readFileSync(VISITS_PATH, 'utf8'));
    visits = Array.isArray(v) ? v : [];
  } catch (e) { visits = []; }
}
load();

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 32);
  return { salt: salt.toString('base64'), hash: hash.toString('base64') };
}

function configured(tier) {
  return !!(staff[tier] && staff[tier].hash);
}

function verify(tier, input) {
  if (!configured(tier)) return false;
  const rec = staff[tier];
  const got = crypto.scryptSync(String(input == null ? '' : input), Buffer.from(rec.salt, 'base64'), 32);
  const want = Buffer.from(rec.hash, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function saveStaff() {
  fs.writeFileSync(STAFF_PATH + '.tmp', JSON.stringify(staff), { mode: 0o600 });
  fs.renameSync(STAFF_PATH + '.tmp', STAFF_PATH);
}

// ياخد ملفات كلمات السر الجديدة (لو موجودة)، يجزّئها ويمسحها.
function consumeIntake() {
  let changed = false;
  for (const tier of TIERS) {
    const file = path.join(store.DATA_DIR, 'pw-' + tier + '.txt');
    try {
      if (!fs.existsSync(file)) continue;
      const value = fs.readFileSync(file, 'utf8').replace(/[\r\n]+$/g, '');
      fs.unlinkSync(file);
      if (value.length >= 6) {
        staff[tier] = hashPassword(value);
        changed = true;
        console.log('[staff] اتحدّثت كلمة سر: ' + tier);
      }
    } catch (e) { /* ignore */ }
  }
  if (changed) saveStaff();
}
consumeIntake();
setInterval(consumeIntake, 4000).unref();

let saveTimer = null;
function saveVisitsSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(VISITS_PATH + '.tmp', JSON.stringify(visits));
      fs.renameSync(VISITS_PATH + '.tmp', VISITS_PATH);
    } catch (e) { /* ignore */ }
  }, 1500);
  saveTimer.unref();
}

function tagVisit(req, uid, username) {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().replace(/^::ffff:/, '');
  const ua = String(req.headers['user-agent'] || '').slice(0, 160);
  const now = Date.now();
  for (let i = visits.length - 1; i >= 0 && i > visits.length - 40; i--) {
    const v = visits[i];
    if (v.ip !== ip || v.ua !== ua) continue;
    if (v.uid === uid) { if (now - v.t < 300000) return; break; }
    if (!v.uid && now - v.t < 60000) { v.uid = uid; v.user = username; saveVisitsSoon(); return; }
    break;
  }
  visits.push({ t: now, ip, ua, uid, user: username });
  if (visits.length > MAX_VISITS) visits.splice(0, visits.length - MAX_VISITS);
  saveVisitsSoon();
}

function logVisit(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().replace(/^::ffff:/, '');
  const ua = String(req.headers['user-agent'] || '').slice(0, 160);
  const now = Date.now();
  const last = visits[visits.length - 1];
  if (last && last.ip === ip && last.ua === ua && now - last.t < 5000) return;
  visits.push({ t: now, ip, ua });
  if (visits.length > MAX_VISITS) visits.splice(0, visits.length - MAX_VISITS);
  saveVisitsSoon();
}

function listVisits() {
  return visits.slice().reverse();
}

module.exports = { tagVisit, TIERS, configured, verify, logVisit, listVisits, consumeIntake };
