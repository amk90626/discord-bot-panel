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
  ban: { limit: 5, windowMs: 60000, label: 'أوامر حظر جماعية', en: 'mass ban commands' },
  kick: { limit: 5, windowMs: 60000, label: 'أوامر طرد جماعية', en: 'mass kick commands' },
  message: { limit: 15, windowMs: 20000, label: 'رسايل جماعية من البوت', en: 'mass messages sent by the bot' },
  dm: { limit: 10, windowMs: 60000, label: 'رسايل خاصة جماعية', en: 'mass DMs sent by the bot' }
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

// بيسجل حدث. ev = { guild, guildId, channel, actor, command, target, reason, amount }
function record(botId, botName, kind, ev) {
  ev = ev || {};
  events.push({ t: Date.now(), botId, bot: botName || botId, kind, guild: ev.guild || '', guildId: ev.guildId || '', channel: ev.channel || '', actor: ev.actor || '', command: ev.command || '', target: ev.target || '', reason: String(ev.reason || '').slice(0, 120), amount: ev.amount === undefined ? '' : String(ev.amount), text: String(ev.text || '').slice(0, 200) });
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  saveSoon();
}

const counters = new Map();
const lastMail = new Map();

function ownerEmail() {
  try { return String(fs.readFileSync(path.join(store.DATA_DIR, 'legacy-owner.txt'), 'utf8')).trim().toLowerCase(); } catch (e) { return ''; }
}

const fmt = (ms) => new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(ms));

// بيعدّ حدث (ban | kick | message | dm) لكل بوت+سيرفر. لو عدّى الحد في المدة، بيطلّع تنبيه بالتفاصيل.
function note(botId, botName, kind, guildKey, guildName, detail) {
  const rule = RULES[kind]; if (!rule) return;
  detail = detail || {};
  const key = botId + ':' + kind + ':' + guildKey;
  const now = Date.now();
  const list = (counters.get(key) || []).filter((x) => now - x.t < rule.windowMs);
  list.push({ t: now, channel: detail.channel || '', target: detail.target || '', actor: detail.actor || '', command: detail.command || '', reason: detail.reason || '' });
  counters.set(key, list);
  if (counters.size > 3000) counters.clear();
  if (list.length < rule.limit) return;
  counters.set(key, []);
  const channels = {}; const targets = []; const actors = {}; const commands = {};
  for (const x of list) {
    if (x.channel) channels[x.channel] = (channels[x.channel] || 0) + 1;
    if (x.target && targets.length < 20 && !targets.includes(x.target)) targets.push(x.target);
    if (x.actor) actors[x.actor] = (actors[x.actor] || 0) + 1;
    if (x.command) commands[x.command] = (commands[x.command] || 0) + 1;
  }
  const alert = {
    t: now, botId, bot: botName || botId, type: kind, label: rule.label, count: list.length, windowSec: Math.round(rule.windowMs / 1000),
    guild: guildName || guildKey, guildId: guildKey, channels, targets, actors, commands, from: list[0].t, to: now, read: false
  };
  alerts.push(alert);
  if (alerts.length > MAX_ALERTS) alerts.splice(0, alerts.length - MAX_ALERTS);
  saveSoon();
  const mk = botId + ':' + kind;
  if (now - (lastMail.get(mk) || 0) >= MAIL_GAP) {
    lastMail.set(mk, now);
    const to = ownerEmail();
    if (to && mailer.configured()) {
      const lines = [
        'بوت: ' + alert.bot, 'اللي حصل: ' + rule.label + ' (' + alert.count + ' في ' + alert.windowSec + ' ثانية)', 'السيرفر: ' + alert.guild,
        'الوقت: من ' + fmt(alert.from) + ' لحد ' + fmt(alert.to) + ' (توقيت القاهرة)'
      ];
      if (Object.keys(commands).length) lines.push('الأمر: ' + Object.entries(commands).map(([k, v]) => k + ' x' + v).join(', '));
      if (Object.keys(actors).length) lines.push('اللي نفّذ: ' + Object.entries(actors).map(([k, v]) => k + ' x' + v).join(', '));
      if (Object.keys(channels).length) lines.push('الرومات: ' + Object.entries(channels).map(([k, v]) => '#' + k + ' x' + v).join(', '));
      if (targets.length) lines.push('المستهدفين: ' + targets.join(', '));
      lines.push('', 'ادخل إدارة الموقع في اللوحة عشان تشوف السجل وتوقّف البوت لو لازم.', '', 'Suspicious activity: ' + rule.en + ' by bot ' + alert.bot + ' in ' + alert.guild + '. Open Site admin to review and stop the bot if needed.');
      mailer.send(to, 'تنبيه: نشاط مشبوه من بوت ' + alert.bot, lines.join('\n'))
        .catch((err) => console.log('[botwatch] فشل إيميل التنبيه: ' + (err && err.message)));
    }
  }
}

const listEvents = () => events.slice(-600).reverse();
const listAlerts = () => alerts.slice(-100).reverse();
const unreadCount = () => alerts.filter((a) => !a.read).length;
function markRead(botId) { alerts.forEach((a) => { if (!botId || a.botId === botId) a.read = true; }); saveSoon(); }

module.exports = { record, note, listEvents, listAlerts, unreadCount, markRead };
