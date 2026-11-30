'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const KEY_PATH = path.join(DATA_DIR, 'secret.key');
const PASSWORD_PATH = path.join(DATA_DIR, 'admin-password.txt');

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
ensureDir();

function loadKey() {
  if (process.env.SECRET_KEY) {
    const raw = process.env.SECRET_KEY.trim();
    const hex = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : null;
    if (hex) return hex;
    return crypto.createHash('sha256').update(raw).digest();
  }
  if (fs.existsSync(KEY_PATH)) {
    const buf = fs.readFileSync(KEY_PATH);
    if (buf.length === 32) return buf;
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, key, { mode: 0o600 });
  return key;
}

const KEY = loadKey();

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), body.toString('base64')].join('.');
}

function decrypt(payload) {
  const parts = String(payload || '').split('.');
  if (parts.length !== 3) throw new Error('البيانات المشفرة غير سليمة');
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(parts[0], 'base64'));
  decipher.setAuthTag(Buffer.from(parts[1], 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[2], 'base64')), decipher.final()]).toString('utf8');
}

let cache = null;

function readDb() {
  if (cache) return cache;
  ensureDir();
  if (!fs.existsSync(DB_PATH)) {
    cache = { bots: [] };
    return cache;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    cache = parsed && typeof parsed === 'object' ? parsed : { bots: [] };
  } catch (err) {
    cache = { bots: [] };
  }
  if (!Array.isArray(cache.bots)) cache.bots = [];
  return cache;
}

function writeDb(db) {
  ensureDir();
  cache = db;
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_PATH);
}

function deriveSecret(name) {
  return crypto.createHmac('sha256', KEY).update('secret:' + name).digest();
}

function getAdminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  ensureDir();
  if (fs.existsSync(PASSWORD_PATH)) return fs.readFileSync(PASSWORD_PATH, 'utf8').trim();
  const password = crypto.randomBytes(9).toString('base64url');
  fs.writeFileSync(PASSWORD_PATH, password + '\n', { mode: 0o600 });
  console.log('[setup] كلمة سر اللوحة: ' + password);
  console.log('[setup] محفوظة في ' + PASSWORD_PATH + ' — غيّرها من الإعدادات أو بمتغير ADMIN_PASSWORD');
  return password;
}

function setAdminPassword(password) {
  ensureDir();
  fs.writeFileSync(PASSWORD_PATH, String(password) + '\n', { mode: 0o600 });
}

module.exports = {
  DATA_DIR,
  readDb,
  writeDb,
  encrypt,
  decrypt,
  deriveSecret,
  getAdminPassword,
  setAdminPassword
};
