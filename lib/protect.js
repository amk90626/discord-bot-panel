'use strict';
const { PermissionFlagsBits, ChannelType, EmbedBuilder } = require('discord.js');
const store = require('./store');

const PUNISH = ['warn', 'timeout', 'kick', 'ban'];
const PUNISH_LABEL = { warn: ['تحذير', 'Warn'], timeout: ['تايم أوت 10 دقايق', 'Timeout 10 min'], kick: ['طرد', 'Kick'], ban: ['حظر', 'Ban'] };
const SYSTEMS = ['antilink', 'antispam', 'antiraid', 'badwords', 'antibot'];
const DEFAULTS = {
  antilink: { enabled: false, punish: 'warn', roles: [], channels: [] },
  antispam: { enabled: false, punish: 'timeout', limit: 5, mentions: 5 },
  antiraid: { enabled: false, punish: 'kick', joins: 5, seconds: 10, lock: true, locked: [] },
  badwords: { enabled: false, punish: 'warn', words: [] },
  antibot: { enabled: false, punish: 'warn', allowed: [] },
  whitelist: { roles: [], users: [] }
};
const OPT = { STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8 };
const isAr = (i) => (i.botLang ? i.botLang === 'ar' : String(i.locale || '').toLowerCase().startsWith('ar'));
const pk = (i, a, e) => (isAr(i) ? a : e);
const T = (lang, a, e) => (lang === 'en' ? e : a);

function cfgOf(bot, guildId) {
  const all = (bot && bot.protect && bot.protect[guildId]) || {};
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = Object.assign({}, JSON.parse(JSON.stringify(DEFAULTS[k])), all[k] || {});
  return out;
}
function update(botId, guildId, fn) {
  const db = store.readDb();
  const bot = db.bots.find((b) => b.id === botId);
  if (!bot) return null;
  bot.protect = bot.protect || {};
  const cur = cfgOf(bot, guildId);
  fn(cur);
  bot.protect[guildId] = cur;
  store.writeDb(db);
  return { bot, cfg: cur };
}
function anyEnabled(bot) { return Object.values(bot.protect || {}).some((g) => g && SYSTEMS.some((s) => g[s] && g[s].enabled)); }
function wantsMessages(bot) { return Object.values(bot.protect || {}).some((g) => g && ['antilink', 'antispam', 'badwords'].some((s) => g[s] && g[s].enabled)); }
function wantsMembers(bot) { return Object.values(bot.protect || {}).some((g) => g && ['antiraid', 'antibot'].some((s) => g[s] && g[s].enabled)); }

function exempt(cfg, member, guild) {
  if (!member) return false;
  if (guild.ownerId === member.id) return true;
  if (member.permissions && member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const w = cfg.whitelist;
  if (w.users.includes(member.id)) return true;
  return !!(member.roles && member.roles.cache && w.roles.some((r) => member.roles.cache.has(r)));
}

async function punish(guild, member, kind, reason, channel, lang) {
  const id = member.id;
  try {
    if (kind === 'warn') {
      if (channel && channel.send) {
        const m = await channel.send({ content: '<@' + id + '> ⚠️ ' + T(lang, 'تحذير: ' + reason, 'Warning: ' + reason), allowedMentions: { users: [id] } });
        setTimeout(() => { m.delete().catch(() => {}); }, 8000).unref();
      } else { await member.send(T(lang, 'تحذير: ', 'Warning: ') + reason).catch(() => {}); }
    } else if (kind === 'timeout') await member.timeout(10 * 60 * 1000, reason);
    else if (kind === 'kick') await member.kick(reason);
    else if (kind === 'ban') await guild.members.ban(id, { reason });
    return null;
  } catch (e) { return (e && e.message) || String(e); }
}

const spam = new Map();
const joins = new Map();
const raidUntil = new Map();

const LINK_RE = /(https?:\/\/|www\.|discord\.gg\/|discord(app)?\.com\/invite\/)\S+|\b[a-z0-9-]{2,}\.(com|net|org|io|gg|xyz|me|co|tv|app|dev|link|ly|ru|info|club|site|online)\b/i;
function norm(s) {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[\u0623\u0625\u0622]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064A');
}
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// returns true if the message was handled (deleted)
async function onMessage(mgr, bot, message) {
  try {
    const guild = message.guild;
    if (!guild || !message.author || message.author.bot) return false;
    const cfg = cfgOf(bot, guild.id);
    if (!SYSTEMS.some((s) => cfg[s].enabled)) return false;
    const member = message.member || await guild.members.fetch(message.author.id).catch(() => null);
    if (!member || exempt(cfg, member, guild)) return false;
    const lang = bot.lang === 'en' ? 'en' : 'ar';
    const content = message.content || '';
    let hit = null;
    if (cfg.antilink.enabled && content && LINK_RE.test(content)) {
      const okCh = cfg.antilink.channels.includes(message.channel.id) || (message.channel.parentId && cfg.antilink.channels.includes(message.channel.parentId));
      const okRole = cfg.antilink.roles.some((r) => member.roles.cache.has(r));
      if (!okCh && !okRole) hit = { sys: 'antilink', reason: T(lang, 'ممنوع إرسال روابط', 'links are not allowed') };
    }
    if (!hit && cfg.badwords.enabled && cfg.badwords.words.length && content) {
      const text = norm(content);
      for (const w of cfg.badwords.words) {
        const re = new RegExp('(^|[^\\p{L}\\p{N}_])' + esc(norm(w)) + '(?=$|[^\\p{L}\\p{N}_])', 'u');
        if (re.test(text)) { hit = { sys: 'badwords', reason: T(lang, 'كلمة ممنوعة', 'a banned word was used') }; break; }
      }
    }
    if (!hit && cfg.antispam.enabled) {
      const key = bot.id + ':' + guild.id + ':' + message.author.id;
      const now = Date.now();
      const e = spam.get(key) || { t: [], c: [] };
      e.t = e.t.filter((x) => now - x < 6000); e.t.push(now);
      e.c = e.c.filter((x) => now - x.at < 15000); if (content) e.c.push({ at: now, v: content.toLowerCase() });
      spam.set(key, e);
      if (spam.size > 5000) spam.clear();
      const same = content ? e.c.filter((x) => x.v === content.toLowerCase()).length : 0;
      const men = message.mentions ? (message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0)) : 0;
      if (e.t.length >= cfg.antispam.limit) hit = { sys: 'antispam', reason: T(lang, 'سبام رسائل', 'message spam') };
      else if (same >= 3) hit = { sys: 'antispam', reason: T(lang, 'تكرار نفس الرسالة', 'repeated messages') };
      else if (men >= cfg.antispam.mentions) hit = { sys: 'antispam', reason: T(lang, 'منشن جماعي', 'mass mentions') };
      if (hit) spam.delete(key);
    }
    if (!hit) return false;
    await message.delete().catch(() => {});
    const err = await punish(guild, member, cfg[hit.sys].punish, hit.reason, message.channel, lang);
    mgr.log(bot.id, err ? 'warn' : 'info', hit.sys + ': ' + message.author.tag + ' -> ' + cfg[hit.sys].punish + ' in ' + guild.name + (err ? ' (failed: ' + err + ')' : ''));
    return true;
  } catch (e) { mgr.log(bot.id, 'error', 'protect error: ' + ((e && e.message) || e)); return false; }
}

async function unlock(guild, ids) {
  let n = 0;
  for (const id of ids) {
    const ch = guild.channels.cache.get(id);
    if (!ch || !ch.permissionOverwrites) continue;
    try { await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null }, { reason: 'antiraid unlock' }); n++; } catch (e) { /* ignore */ }
  }
  return n;
}

async function onMemberAdd(mgr, botId, member, client) {
  try {
    const guild = member.guild;
    const bot = store.readDb().bots.find((b) => b.id === botId);
    if (!bot) return;
    const cfg = cfgOf(bot, guild.id);
    const lang = bot.lang === 'en' ? 'en' : 'ar';
    if (member.user.bot) {
      if (!cfg.antibot.enabled || member.id === client.user.id) return;
      if (cfg.antibot.allowed.includes(member.id)) return;
      let adder = null;
      try {
        const logs = await guild.fetchAuditLogs({ type: 28, limit: 5 });
        const en = logs.entries.find((x) => x.target && x.target.id === member.id);
        if (en && en.executor) adder = await guild.members.fetch(en.executor.id).catch(() => null);
      } catch (e) { /* no audit log permission */ }
      await member.kick('antibot').catch((e) => mgr.log(botId, 'warn', 'antibot: could not kick bot (needs Kick Members and a higher role): ' + e.message));
      mgr.log(botId, 'info', 'antibot: removed unapproved bot ' + member.user.tag + ' in ' + guild.name);
      if (adder && adder.id !== client.user.id && !exempt(cfg, adder, guild)) {
        const err = await punish(guild, adder, cfg.antibot.punish, T(lang, 'إضافة بوت غير مسموح بيه', 'adding an unapproved bot'), null, lang);
        if (err) mgr.log(botId, 'warn', 'antibot: could not punish adder: ' + err);
      }
      return;
    }
    if (!cfg.antiraid.enabled) return;
    const key = botId + ':' + guild.id;
    const now = Date.now();
    const list = (joins.get(key) || []).filter((x) => now - x.at < cfg.antiraid.seconds * 1000);
    list.push({ at: now, id: member.id });
    joins.set(key, list);
    const active = (raidUntil.get(key) || 0) > now;
    if (list.length < cfg.antiraid.joins && !active) return;
    raidUntil.set(key, now + 2 * 60 * 1000);
    const targets = active ? [member.id] : list.map((x) => x.id);
    if (!active) {
      mgr.log(botId, 'warn', 'antiraid: raid detected in ' + guild.name + ' (' + list.length + ' joins)');
      if (cfg.antiraid.lock) {
        const locked = [];
        for (const ch of guild.channels.cache.values()) {
          if (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) continue;
          const ow = ch.permissionOverwrites.cache.get(guild.roles.everyone.id);
          if (ow && ow.deny.has(PermissionFlagsBits.SendMessages)) continue;
          try { await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false }, { reason: 'antiraid lock' }); locked.push(ch.id); } catch (e) { /* skip */ }
        }
        update(botId, guild.id, (c) => { c.antiraid.locked = Array.from(new Set((c.antiraid.locked || []).concat(locked))); });
        setTimeout(() => { const b2 = store.readDb().bots.find((b) => b.id === botId); const ids = cfgOf(b2, guild.id).antiraid.locked; if (ids.length) { unlock(guild, ids).then(() => update(botId, guild.id, (c) => { c.antiraid.locked = []; })); } }, 10 * 60 * 1000).unref();
      }
    }
    for (const id of targets) {
      const m = guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
      if (!m || exempt(cfg, m, guild)) continue;
      const err = await punish(guild, m, cfg.antiraid.punish, T(lang, 'هجوم دخول جماعي', 'mass join (raid) protection'), null, lang);
      if (err) mgr.log(botId, 'warn', 'antiraid: could not ' + cfg.antiraid.punish + ' ' + m.user.tag + ': ' + err);
    }
  } catch (e) { mgr.log(botId, 'error', 'antiraid error: ' + ((e && e.message) || e)); }
}

// ---------- commands ----------
const punishOpt = { type: OPT.STRING, name: 'punishment', description: 'Punishment', descriptionAr: 'العقوبة', required: false, choices: [
  { name: 'Warn', value: 'warn', name_localizations: { ar: 'تحذير' } }, { name: 'Timeout 10 min', value: 'timeout', name_localizations: { ar: 'تايم أوت' } },
  { name: 'Kick', value: 'kick', name_localizations: { ar: 'طرد' } }, { name: 'Ban', value: 'ban', name_localizations: { ar: 'حظر' } }] };
const statusOpt = { type: OPT.STRING, name: 'status', description: 'Turn on or off', descriptionAr: 'تشغيل أو إيقاف', required: false, choices: [{ name: 'On', value: 'on', name_localizations: { ar: 'تشغيل' } }, { name: 'Off', value: 'off', name_localizations: { ar: 'إيقاف' } }] };

function punishLabel(i, p) { return PUNISH_LABEL[p][isAr(i) ? 0 : 1]; }
function mkSys(sys, ar, en, descAr, descEn, extraOpts, apply, describe) {
  return {
    id: sys, description: { ar: descAr, en: descEn }, perm: PermissionFlagsBits.ManageGuild,
    options: [statusOpt, punishOpt].concat(extraOpts),
    async run(i) {
      const st = i.options.getString('status'); const pu = i.options.getString('punishment');
      const notes = [];
      const res = update(i.botId, i.guild.id, (c) => {
        if (st) c[sys].enabled = st === 'on';
        if (pu) c[sys].punish = pu;
        const n = apply ? apply(i, c) : null; if (n) notes.push(n);
      });
      if (!res) return i.reply({ content: 'bot not found', ephemeral: true });
      const c = res.cfg[sys];
      const lines = [(c.enabled ? '🟢 ' : '🔴 ') + pk(i, ar, en) + ': ' + (c.enabled ? pk(i, 'شغّال', 'ON') : pk(i, 'متوقف', 'OFF')), pk(i, 'العقوبة: ', 'Punishment: ') + punishLabel(i, c.punish)];
      const d = describe ? describe(i, res.cfg) : []; for (const x of d) lines.push(x);
      for (const n of notes) lines.push('• ' + n);
      if (c.enabled && sys !== 'antibot' && sys !== 'antiraid') lines.push(pk(i, '_يحتاج Message Content Intent لقراءة الرسائل، وصلاحيات Manage Messages وModerate Members/Kick/Ban حسب العقوبة._', '_Needs the Message Content intent, plus Manage Messages and Moderate Members/Kick/Ban depending on the punishment._'));
      if (c.enabled && (sys === 'antiraid' || sys === 'antibot')) lines.push(pk(i, '_يحتاج Server Members Intent (وView Audit Log لمعرفة من أضاف البوت). إذا فعّلته للتو فأعد تشغيل البوت من الموقع._', '_Needs the Server Members intent (and View Audit Log to find who added a bot). If you just enabled it, restart the bot from the site._'));
      await i.reply({ content: lines.join('\n'), ephemeral: true });
      if (st === 'on' && ((sys === 'antiraid' || sys === 'antibot') || true)) i.client.emit('protectChanged', i.botId);
    }
  };
}
function toggle(list, id) { const k = list.indexOf(id); if (k >= 0) { list.splice(k, 1); return false; } list.push(id); return true; }

const commands = [
  mkSys('antilink', 'منع الروابط', 'Anti-link', 'منع الروابط مع استثناءات للرتب والرومات', 'Block links, with role/channel exceptions',
    [{ type: OPT.ROLE, name: 'role', description: 'Role exception (run again to remove)', descriptionAr: 'رتبة مستثناة (كررها لإزالتها)', required: false },
     { type: OPT.CHANNEL, name: 'channel', description: 'Channel exception (run again to remove)', descriptionAr: 'روم مستثنى (كرره لإزالته)', required: false }],
    (i, c) => {
      const r = i.options.getRole('role'); const ch = i.options.getChannel('channel'); const out = [];
      if (r) out.push((toggle(c.antilink.roles, r.id) ? pk(i, 'تمت إضافة استثناء: ', 'Exception added: ') : pk(i, 'تمت إزالة الاستثناء: ', 'Exception removed: ')) + '<@&' + r.id + '>');
      if (ch) out.push((toggle(c.antilink.channels, ch.id) ? pk(i, 'تمت إضافة استثناء: ', 'Exception added: ') : pk(i, 'تمت إزالة الاستثناء: ', 'Exception removed: ')) + '<#' + ch.id + '>');
      return out.join('\n• ') || null;
    },
    (i, c) => [pk(i, 'استثناءات: ', 'Exceptions: ') + ((c.antilink.roles.map((x) => '<@&' + x + '>').concat(c.antilink.channels.map((x) => '<#' + x + '>'))).join(' ') || '—')]),
  mkSys('antispam', 'منع السبام', 'Anti-spam', 'منع تكرار الرسائل والمنشن الجماعي', 'Block repeated messages and mass mentions',
    [{ type: OPT.INTEGER, name: 'messages', description: 'Messages in 6 seconds that count as spam (default 5)', descriptionAr: 'عدد الرسائل خلال 6 ثوانٍ التي تُعتبر سبام (الافتراضي 5)', required: false, min_value: 3, max_value: 20 },
     { type: OPT.INTEGER, name: 'mentions', description: 'Mentions in one message that count as spam (default 5)', descriptionAr: 'عدد المنشن في رسالة واحدة (الافتراضي 5)', required: false, min_value: 2, max_value: 30 }],
    (i, c) => { const a = i.options.getInteger('messages'); const b = i.options.getInteger('mentions'); if (a) c.antispam.limit = a; if (b) c.antispam.mentions = b; return null; },
    (i, c) => [pk(i, 'الحد: ', 'Limit: ') + c.antispam.limit + pk(i, ' رسائل / 6 ثواني، ', ' messages / 6s, ') + c.antispam.mentions + pk(i, ' منشن', ' mentions')]),
  mkSys('antiraid', 'منع الهجوم', 'Anti-raid', 'دخول جماعي: يقفل السيرفر ويعاقب الداخلين', 'Mass join: lock the server and punish joiners',
    [{ type: OPT.INTEGER, name: 'joins', description: 'Joins that count as a raid (default 5)', descriptionAr: 'عدد الداخلين الذي يُعتبر هجوماً (الافتراضي 5)', required: false, min_value: 3, max_value: 50 },
     { type: OPT.INTEGER, name: 'seconds', description: 'Time window in seconds (default 10)', descriptionAr: 'المدة بالثواني (الافتراضي 10)', required: false, min_value: 3, max_value: 120 },
     { type: OPT.BOOLEAN, name: 'lock', description: 'Lock text channels during a raid (auto-unlocks after 10 min)', descriptionAr: 'قفل الرومات الكتابية وقت الهجوم (بيتفتح تلقائي بعد 10 دقايق)', required: false },
     { type: OPT.BOOLEAN, name: 'unlock', description: 'Unlock channels locked by anti-raid now', descriptionAr: 'افتح الرومات التي أُغلقت الآن', required: false }],
    (i, c) => {
      const a = i.options.getInteger('joins'); const b = i.options.getInteger('seconds'); const l = i.options.getBoolean('lock'); const u = i.options.getBoolean('unlock');
      if (a) c.antiraid.joins = a; if (b) c.antiraid.seconds = b; if (l !== null) c.antiraid.lock = l;
      if (u) { const ids = c.antiraid.locked.slice(); c.antiraid.locked = []; unlock(i.guild, ids); return pk(i, 'جاري فتح ' + ids.length + ' روم.', 'Unlocking ' + ids.length + ' channel(s).'); }
      return null;
    },
    (i, c) => [pk(i, 'الحد: ', 'Limit: ') + c.antiraid.joins + pk(i, ' داخلين / ', ' joins / ') + c.antiraid.seconds + pk(i, ' ثانية، قفل الرومات: ', 's, lock channels: ') + (c.antiraid.lock ? '✅' : '❌')]),
  mkSys('badwords', 'الكلمات الممنوعة', 'Bad words', 'قائمة كلمات ممنوعة بتحددها بنفسك', 'A word list you define',
    [{ type: OPT.STRING, name: 'add', description: 'Add words (separate with commas)', descriptionAr: 'أضف كلمات (افصل بينها بفاصلة)', required: false, max_length: 300 },
     { type: OPT.STRING, name: 'remove', description: 'Remove words (separate with commas)', descriptionAr: 'شيل كلمات (افصل بينهم بفاصلة)', required: false, max_length: 300 },
     { type: OPT.BOOLEAN, name: 'clear', description: 'Clear the whole list', descriptionAr: 'امسح القائمة كلها', required: false }],
    (i, c) => {
      const split = (s) => String(s || '').split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
      const w = c.badwords.words;
      if (i.options.getBoolean('clear')) w.length = 0;
      for (const x of split(i.options.getString('add'))) if (!w.map(norm).includes(norm(x)) && w.length < 200) w.push(x.slice(0, 40));
      const rm = split(i.options.getString('remove')).map(norm);
      c.badwords.words = c.badwords.words.filter((x) => !rm.includes(norm(x)));
      return null;
    },
    (i, c) => [pk(i, 'عدد الكلمات: ', 'Words: ') + c.badwords.words.length + (c.badwords.words.length ? '\n||' + c.badwords.words.join(' • ').slice(0, 1500) + '||' : '')]),
  mkSys('antibot', 'منع البوتات', 'Anti-bot', 'منع دخول بوتات غير معتمدة', 'Block unapproved bots from joining',
    [{ type: OPT.USER, name: 'allow', description: 'Approve a bot (run again to remove it)', descriptionAr: 'اعتمد بوت (كرر الأمر لإزالته)', required: false }],
    (i, c) => { const u = i.options.getUser('allow'); if (!u) return null; if (!u.bot) return pk(i, 'هذا ليس بوتاً.', 'That is not a bot.'); return (toggle(c.antibot.allowed, u.id) ? pk(i, 'تم الاعتماد: ', 'Approved: ') : pk(i, 'تمت إزالة الاعتماد: ', 'Approval removed: ')) + '<@' + u.id + '>'; },
    (i, c) => [pk(i, 'بوتات معتمدة: ', 'Approved bots: ') + (c.antibot.allowed.map((x) => '<@' + x + '>').join(' ') || '—') + '\n' + pk(i, 'تُطبَّق العقوبة على من أضاف البوت، ويُطرد البوت نفسه.', 'The punishment applies to whoever added the bot; the bot itself is kicked.')]),
  {
    id: 'whitelist', description: { ar: 'رتب وأعضاء معفيين من كل أنظمة الحماية', en: 'Roles and members exempt from every protection system' },
    perm: PermissionFlagsBits.ManageGuild,
    options: [{ type: OPT.ROLE, name: 'role', description: 'Role (run again to remove)', descriptionAr: 'رتبة (كررها لإزالتها)', required: false }, { type: OPT.USER, name: 'user', description: 'Member (run again to remove)', descriptionAr: 'عضو (كرره لإزالته)', required: false }],
    async run(i) {
      const r = i.options.getRole('role'); const u = i.options.getUser('user'); const notes = [];
      const res = update(i.botId, i.guild.id, (c) => {
        if (r) notes.push((toggle(c.whitelist.roles, r.id) ? pk(i, 'تمت الإضافة: ', 'Added: ') : pk(i, 'تمت الإزالة: ', 'Removed: ')) + '<@&' + r.id + '>');
        if (u) notes.push((toggle(c.whitelist.users, u.id) ? pk(i, 'تمت الإضافة: ', 'Added: ') : pk(i, 'تمت الإزالة: ', 'Removed: ')) + '<@' + u.id + '>');
      });
      const w = res.cfg.whitelist;
      return i.reply({ content: (notes.length ? notes.join('\n') + '\n\n' : '') + pk(i, 'القائمة البيضاء:', 'Whitelist:') + '\n' + pk(i, 'رتب: ', 'Roles: ') + (w.roles.map((x) => '<@&' + x + '>').join(' ') || '—') + '\n' + pk(i, 'أعضاء: ', 'Members: ') + (w.users.map((x) => '<@' + x + '>').join(' ') || '—') + '\n' + pk(i, '_صاحب السيرفر والأدمنز معفيين دايماً._', '_The owner and Administrators are always exempt._'), ephemeral: true, allowedMentions: { parse: [] } });
    }
  }
];

module.exports = { commands, onMessage, onMemberAdd, wantsMessages, wantsMembers, anyEnabled, cfgOf, PUNISH };
