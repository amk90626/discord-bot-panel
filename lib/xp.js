'use strict';
// نظام نقاط الـXP لأمر /top: نص (15-25 نقطة لكل رسالة، مرة كل 60 ثانية للعضو) وصوت (10 نقاط في الدقيقة).
const fs = require('fs');
const path = require('path');
const store = require('./store');

const FILE = path.join(store.DATA_DIR, 'xp.json');
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch (e) { db = {}; }
let timer = null;
function saveSoon() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { /* ignore */ }
  }, 5000);
  timer.unref();
}

const dayKey = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(ts));
const TEXT_COOLDOWN_MS = 60 * 1000;

function rec(botId, guildId, uid) {
  const b = db[botId] || (db[botId] = {});
  const g = b[guildId] || (b[guildId] = {});
  return g[uid] || (g[uid] = { t: 0, v: 0, d: {}, last: 0 });
}

function add(r, kind, amount) {
  r[kind] += amount;
  const k = dayKey(Date.now());
  const d = r.d[k] || (r.d[k] = { t: 0, v: 0 });
  d[kind] += amount;
  const keys = Object.keys(r.d);
  if (keys.length > 40) keys.sort().slice(0, keys.length - 40).forEach((x) => { delete r.d[x]; });
  saveSoon();
}

function addText(botId, guildId, uid) {
  const r = rec(botId, guildId, uid);
  const now = Date.now();
  if (now - r.last < TEXT_COOLDOWN_MS) return 0;
  r.last = now;
  const amount = 15 + Math.floor(Math.random() * 11);
  add(r, 't', amount);
  return amount;
}

function addVoice(botId, guildId, uid, amount) { add(rec(botId, guildId, uid), 'v', amount); }

// type: text | voice | all ، period: day | week | month | all
function top(botId, guildId, type, period) {
  const g = (db[botId] || {})[guildId] || {};
  const days = period === 'day' ? 1 : period === 'week' ? 7 : period === 'month' ? 30 : 0;
  const keys = [];
  for (let i = 0; i < days; i++) keys.push(dayKey(Date.now() - i * 86400000));
  const out = [];
  for (const [uid, r] of Object.entries(g)) {
    let t = 0; let v = 0;
    if (!days) { t = r.t; v = r.v; } else for (const k of keys) { const d = r.d[k]; if (d) { t += d.t; v += d.v; } }
    const xp = type === 'text' ? t : type === 'voice' ? v : t + v;
    if (xp > 0) out.push({ uid, xp, t, v });
  }
  out.sort((a, b) => b.xp - a.xp);
  return out;
}

// كل دقيقة: 10 نقاط لكل عضو في روم صوتي مش لوحده ومش مكتوم/متصمّم ومش في روم AFK
function voiceTick(botId, client) {
  for (const guild of client.guilds.cache.values()) {
    for (const ch of guild.channels.cache.values()) {
      if (!ch.isVoiceBased || !ch.isVoiceBased() || ch.id === guild.afkChannelId) continue;
      const humans = Array.from(ch.members.values()).filter((m) => !m.user.bot);
      if (humans.length < 2) continue;
      for (const m of humans) {
        const v = m.voice;
        if (!v || v.selfMute || v.selfDeaf || v.serverMute || v.serverDeaf) continue;
        addVoice(botId, guild.id, m.id, 10);
      }
    }
  }
}

module.exports = { addText, addVoice, top, voiceTick };
