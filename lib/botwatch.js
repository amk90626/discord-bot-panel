'use strict';
// مراقبة نشاط البوتات (أوامر اتنفذت، حظر جماعي، رسايل جماعية) وتنبيه المالك. مفيش قراءة لرسايل الأعضاء.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const mailer = require('./mailer');

const FILE = path.join(store.DATA_DIR, 'botwatch.json');
const MAX_EVENTS = 1500;
const MAX_ALERTS = 200;
const RULES = {
  ban: { limit: 5, windowMs: 60000, label: 'حظر جماعي', en: 'mass bans' },
  message: { limit: 15, windowMs: 20000, label: 'رسايل جماعية', en: 'mass messages' },
  dm: { limit: 10, windowMs: 60000, label: 'رسايل خاصة جماعية', en: 'mass DMs' }
};
const MAIL_GAP = 30 * 60 * 1000;

let events = [];
let alerts = [];
try { const raw = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (raw && Array.isArray(raw.events)) events = raw.events; if (raw && Array.isArray(raw.alerts)) alerts = raw.alerts; } catch (e) { /* none */ }

let timer = null;
function saveSoon() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try { fs.writeFileSync(FILE + '.tmp', JSON.stringify({ events, alerts })); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { /* ignore */ }
  }, 1000);
  timer.unref();
}

function record(botId, botName, kind, text) {
  events.push({ t: Date.now(), botId, bot: botName || botId, kind, text: String(text || '').slice(0, 200) });
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  saveSoon();
}

const counters = new Map();
const lastMail = new Map();

function ownerEmail() {
  try { return String(fs.readFileSync(path.join(store.DATA_DIR, 'legacy-owner.txt'), 'utf8')).trim().toLowerCase(); } catch (e) { return ''; }
}

// بيعدّ حدث (kind = ban | message | dm) لكل بوت+سيرفر. لو عدّى الحد في المدة، بيطلّع تنبيه.
function note(botId, botName, kind, guildKey, guildName) {
  const rule = RULES[kind]; if (!rule) return;
  const key = botId + ':' + kind + ':' + guildKey;
  const now = Date.now();
  const list = (counters.get(key) || []).filter((t) => now - t < rule.windowMs);
  list.push(now); counters.set(key, list);
  if (counters.size > 3000) counters.clear();
  if (list.length < rule.limit) return;
  counters.set(key, []);
  const text = rule.label + ': ' + list.length + ' في ' + Math.round(rule.windowMs / 1000) + ' ثانية في سيرفر ' + (guildName || guildKey);
  alerts.push({ t: now, botId, bot: botName || botId, type: kind, text, read: false });
  if (alerts.length > MAX_ALERTS) alerts.splice(0, alerts.length - MAX_ALERTS);
  record(botId, botName, 'alert', text);
  saveSoon();
  const mk = botId + ':' + kind;
  if (now - (lastMail.get(mk) || 0) >= MAIL_GAP) {
    lastMail.set(mk, now);
    const to = ownerEmail();
    if (to && mailer.configured()) {
      mailer.send(to, 'تنبيه: نشاط مشبوه من بوت ' + (botName || botId),
        'بوت ' + (botName || botId) + ' عمل نشاط مشبوه: ' + text + '.\nادخل إدارة الموقع في اللوحة عشان تشوف السجل وتوقّف البوت لو لازم.\n\nSuspicious activity from bot ' + (botName || botId) + ': ' + rule.en + ' in ' + (guildName || guildKey) + '. Open Site admin to review and stop the bot if needed.')
        .catch((err) => console.log('[botwatch] فشل إيميل التنبيه: ' + (err && err.message)));
    }
  }
}

const listEvents = (kind) => events.filter((e) => !kind || e.kind === kind).slice(-300).reverse();
const listAlerts = () => alerts.slice(-100).reverse();
const unreadCount = () => alerts.filter((a) => !a.read).length;
function markRead() { alerts.forEach((a) => { a.read = true; }); saveSoon(); }

module.exports = { record, note, listEvents, listAlerts, unreadCount, markRead };
