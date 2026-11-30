'use strict';
// نظام السجل: 26 نوعاً، ولكل نوع روم في كل سيرفر. الإعداد من داخل ديسكورد بأمر /log فقط.
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ChannelSelectMenuBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, AuditLogEvent } = require('discord.js');
const store = require('./store');

const RED = 0xed4245, GREEN = 0x57f287, BLUE = 0x5865f2, YELLOW = 0xfee75c, GREY = 0x95a5a6, ORANGE = 0xe67e22;
// [id, عربي, إنجليزي]
const TYPES = [
  ['msgDelete', 'حذف رسائل', 'Message delete'], ['msgEdit', 'تعديل رسائل', 'Message edit'], ['ban', 'حظر', 'Ban'], ['kick', 'كيك', 'Kick'],
  ['timeout', 'تايم', 'Timeout'], ['guildEdit', 'تعديل إعدادات السيرفر', 'Server settings edit'], ['unban', 'فك حظر', 'Unban'], ['untimeout', 'فك تايم', 'Timeout removed'],
  ['roleAddMember', 'إضافة رتبة لعضو', 'Role added to member'], ['roleRemoveMember', 'إزالة رتبة من عضو', 'Role removed from member'],
  ['roleCreate', 'إضافة رتبة في السيرفر', 'Role created'], ['roleDelete', 'إزالة رتبة من السيرفر', 'Role deleted'], ['roleEdit', 'تعديل رتبة', 'Role edit'],
  ['channelCreate', 'إنشاء روم', 'Channel created'], ['channelDelete', 'حذف روم', 'Channel deleted'], ['channelEdit', 'تعديل روم', 'Channel edit'],
  ['voiceJoin', 'دخول صوتي', 'Voice join'], ['voiceLeave', 'خروج صوتي', 'Voice leave'], ['memberJoin', 'دخول أعضاء', 'Member join'], ['memberLeave', 'خروج أعضاء', 'Member leave'],
  ['nickChange', 'تغيير الاسم المستعار', 'Nickname change'],
  ['voiceMove', 'نقل بين رومات صوتية', 'Voice channel move'], ['voiceMod', 'ميوت/ديفن صوتي من الإدارة', 'Server voice mute/deafen'],
  ['invite', 'إنشاء/حذف دعوات', 'Invites created/deleted'], ['botAdd', 'إضافة بوت جديد', 'Bot added'], ['emoji', 'إضافة/حذف إيموجي وستيكرات', 'Emoji & sticker changes']
];
const TYPE_IDS = TYPES.map((t) => t[0]);
const MEMBER_TYPES = ['kick', 'timeout', 'untimeout', 'roleAddMember', 'roleRemoveMember', 'memberJoin', 'memberLeave', 'nickChange', 'botAdd'];
const MSG_TYPES = ['msgDelete', 'msgEdit'];

const getBot = (botId) => store.readDb().bots.find((b) => b.id === botId) || null;
const langAr = (bot) => !bot || bot.lang !== 'en';
const tname = (id, ar) => { const t = TYPES.find((x) => x[0] === id); return t ? (ar ? t[1] : t[2]) : id; };

function config(bot) { return (bot && bot.logCfg) || {}; }
function wantsMembers(bot) { return Object.values(config(bot)).some((g) => MEMBER_TYPES.some((t) => g && g[t])); }
function wantsMessages(bot) { return Object.values(config(bot)).some((g) => MSG_TYPES.some((t) => g && g[t])); }
function anyConfigured(bot) { return Object.values(config(bot)).some((g) => g && Object.keys(g).length); }

function saveCfg(botId, guildId, type, channelId) {
  const db = store.readDb(); const bot = db.bots.find((b) => b.id === botId); if (!bot) return;
  bot.logCfg = bot.logCfg || {}; const g = bot.logCfg[guildId] = bot.logCfg[guildId] || {};
  const targets = type === 'all' ? TYPE_IDS : [type];
  for (const t of targets) { if (channelId) g[t] = channelId; else delete g[t]; }
  if (!Object.keys(g).length) delete bot.logCfg[guildId];
  store.writeDb(db);
}

const trunc = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const ts = (d) => '<t:' + Math.floor(new Date(d).getTime() / 1000) + ':F>';

async function emit(client, botId, guild, type, build) {
  try {
    const bot = getBot(botId); if (!bot || !guild) return;
    const cid = (config(bot)[guild.id] || {})[type]; if (!cid) return;
    const ch = guild.channels.cache.get(cid); if (!ch || !ch.isTextBased()) return;
    const me = guild.members.me; const p = me && ch.permissionsFor(me);
    if (!p || !p.has(PermissionFlagsBits.SendMessages) || !p.has(PermissionFlagsBits.EmbedLinks)) return;
    const ar = langAr(bot);
    const e = await build(ar);
    if (!e) return;
    e.setTimestamp(new Date()).setFooter({ text: tname(type, ar) });
    const payload = { embeds: [e], allowedMentions: { parse: [] } };
    if (e.__files && e.__files.length && p.has(PermissionFlagsBits.AttachFiles)) payload.files = e.__files;
    await ch.send(payload);
  } catch (err) { /* ignore log failures */ }
}

// image cache: keeps recent images so they can be re-posted if the message is deleted
const imgCache = new Map();
let imgBytes = 0;
const IMG_MAX_TOTAL = 40 * 1024 * 1024;
const IMG_MAX_ONE = 8 * 1024 * 1024;
function cachePut(id, files) {
  const size = files.reduce((n, f) => n + f.buf.length, 0);
  imgCache.set(id, { at: Date.now(), files, size }); imgBytes += size;
  for (const [k, v] of imgCache) { if (imgBytes <= IMG_MAX_TOTAL && Date.now() - v.at < 2 * 3600 * 1000) break; imgCache.delete(k); imgBytes -= v.size; }
}
async function fetchImg(url) {
  const r = await fetch(url);
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length <= IMG_MAX_ONE ? buf : null;
}
async function cacheMessageImages(m) {
  try {
    const list = Array.from(m.attachments.values()).filter((a) => /^image\//.test(a.contentType || '') && (a.size || 0) <= IMG_MAX_ONE).slice(0, 4);
    const files = [];
    for (const a of list) { const buf = await fetchImg(a.url); if (buf) files.push({ attachment: buf, name: a.name || 'image.png', buf }); }
    if (files.length) cachePut(m.id, files);
  } catch (e) { /* ignore */ }
}

async function audit(guild, type, targetId) {
  try {
    const me = guild.members.me;
    if (!me || !me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;
    const logs = await guild.fetchAuditLogs({ type, limit: 6 });
    const now = Date.now();
    const en = logs.entries.find((x) => (!targetId || (x.target && x.target.id === targetId)) && now - x.createdTimestamp < 15000);
    return en ? { executor: en.executor, reason: en.reason, entry: en } : null;
  } catch (e) { return null; }
}
const who = (u) => (u ? '<@' + u.id + '> (' + (u.tag || u.username) + ')' : '—');
const U = (e, label, u) => { if (u) e.addFields({ name: label, value: who(u), inline: true }); };

function attach(client, botId) {
  const L = (g, type, fn) => emit(client, botId, g, type, fn);
  const A = (ar, a, b) => (ar ? a : b);

  client.on('messageCreate', (m) => {
    try {
      if (!m.guild || !m.attachments || !m.attachments.size || (m.author && m.author.bot)) return;
      const cid = ((config(getBot(botId) || {})[m.guild.id]) || {}).msgDelete; if (!cid) return;
      cacheMessageImages(m);
    } catch (e) { /* ignore */ }
  });
  client.on('messageDelete', async (m) => {
    if (!m.guild) return;
    const cached = imgCache.get(m.id); if (cached) { imgCache.delete(m.id); imgBytes -= cached.size; }
    let files = cached ? cached.files.map((f) => ({ attachment: f.buf, name: f.name })) : [];
    if (!files.length && m.attachments && m.attachments.size) {
      for (const a of Array.from(m.attachments.values()).filter((x) => /^image\//.test(x.contentType || '')).slice(0, 4)) { try { const buf = await fetchImg(a.url); if (buf) files.push({ attachment: buf, name: a.name || 'image.png' }); } catch (e) { /* ignore */ } }
    }
    L(m.guild, 'msgDelete', (ar) => {
      if (m.author && m.author.id === client.user.id) return null;
      const e = new EmbedBuilder().setColor(RED).setTitle(A(ar, '🗑️ رسالة اتحذفت', '🗑️ Message deleted'));
      e.addFields({ name: A(ar, 'الكاتب', 'Author'), value: m.author ? who(m.author) : A(ar, 'غير معروف (الرسالة قديمة)', 'Unknown (uncached)'), inline: true }, { name: A(ar, 'الروم', 'Channel'), value: '<#' + m.channelId + '>', inline: true });
      e.addFields({ name: A(ar, 'المحتوى', 'Content'), value: m.content ? trunc(m.content, 1000) : A(ar, '— غير متاح (يحتاج Message Content Intent أو أن الرسالة قديمة)', '— unavailable (needs Message Content Intent, or message not cached)') });
      if (files.length) { e.addFields({ name: A(ar, 'مرفقات', 'Attachments'), value: A(ar, 'الصور مرفقة مع هذه الرسالة', 'Images are attached to this message'), inline: true }); e.__files = files.map((f) => ({ attachment: f.attachment, name: f.name })); }
      else if (m.attachments && m.attachments.size) e.addFields({ name: A(ar, 'مرفقات', 'Attachments'), value: String(m.attachments.size), inline: true });
      return e;
    });
  });
  client.on('messageUpdate', (o, n) => {
    if (!n.guild || (n.author && n.author.bot)) return;
    if (o.content === n.content) return;
    L(n.guild, 'msgEdit', (ar) => new EmbedBuilder().setColor(YELLOW).setTitle(A(ar, '✏️ رسالة اتعدلت', '✏️ Message edited')).setDescription('[' + A(ar, 'اذهب للرسالة', 'Jump to message') + '](' + n.url + ')')
      .addFields({ name: A(ar, 'الكاتب', 'Author'), value: n.author ? who(n.author) : '—', inline: true }, { name: A(ar, 'الروم', 'Channel'), value: '<#' + n.channelId + '>', inline: true },
        { name: A(ar, 'قبل', 'Before'), value: o.content ? trunc(o.content, 1000) : A(ar, '— غير متاح', '— unavailable') }, { name: A(ar, 'بعد', 'After'), value: n.content ? trunc(n.content, 1000) : A(ar, '— غير متاح', '— unavailable') }));
  });
  client.on('guildBanAdd', async (b) => {
    const a = await audit(b.guild, AuditLogEvent.MemberBanAdd, b.user.id);
    L(b.guild, 'ban', (ar) => { const e = new EmbedBuilder().setColor(RED).setTitle(A(ar, '🔨 حظر', '🔨 Ban')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(b.user), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); e.addFields({ name: A(ar, 'السبب', 'Reason'), value: trunc((a && a.reason) || b.reason || A(ar, 'بدون سبب', 'No reason'), 500) }); return e; });
  });
  client.on('guildBanRemove', async (b) => {
    const a = await audit(b.guild, AuditLogEvent.MemberBanRemove, b.user.id);
    L(b.guild, 'unban', (ar) => { const e = new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '♻️ فك حظر', '♻️ Unban')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(b.user), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
  });
  client.on('guildMemberAdd', async (m) => {
    if (m.user.bot) {
      const a = await audit(m.guild, AuditLogEvent.BotAdd, m.id);
      L(m.guild, 'botAdd', (ar) => { const e = new EmbedBuilder().setColor(BLUE).setTitle(A(ar, '🤖 تمت إضافة بوت جديد', '🤖 Bot added')).addFields({ name: A(ar, 'البوت', 'Bot'), value: who(m.user), inline: true }); U(e, A(ar, 'أضافه', 'Added by'), a && a.executor); return e; });
      return;
    }
    L(m.guild, 'memberJoin', (ar) => new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '📥 عضو دخل', '📥 Member joined')).setThumbnail(m.user.displayAvatarURL())
      .addFields({ name: A(ar, 'العضو', 'Member'), value: who(m.user), inline: true }, { name: A(ar, 'تاريخ إنشاء الحساب', 'Account created'), value: ts(m.user.createdAt), inline: true }, { name: A(ar, 'عدد الأعضاء', 'Member count'), value: String(m.guild.memberCount), inline: true }));
  });
  client.on('guildMemberRemove', (m) => {
    setTimeout(async () => {
      const a = await audit(m.guild, AuditLogEvent.MemberKick, m.id);
      if (a) {
        L(m.guild, 'kick', (ar) => { const e = new EmbedBuilder().setColor(ORANGE).setTitle(A(ar, '👢 كيك', '👢 Kick')).addFields({ name: A(ar, 'العضو', 'Member'), value: m.user ? who(m.user) : m.id, inline: true }); U(e, A(ar, 'بواسطة', 'By'), a.executor); e.addFields({ name: A(ar, 'السبب', 'Reason'), value: trunc(a.reason || A(ar, 'بدون سبب', 'No reason'), 500) }); return e; });
        return;
      }
      L(m.guild, 'memberLeave', (ar) => new EmbedBuilder().setColor(GREY).setTitle(A(ar, '📤 عضو خرج', '📤 Member left')).addFields({ name: A(ar, 'العضو', 'Member'), value: m.user ? who(m.user) : String(m.id), inline: true }, { name: A(ar, 'عدد الأعضاء', 'Member count'), value: String(m.guild.memberCount), inline: true }));
    }, 1500).unref();
  });
  client.on('guildMemberUpdate', async (o, n) => {
    if (o.partial) return;
    if (o.nickname !== n.nickname) {
      const a = await audit(n.guild, AuditLogEvent.MemberUpdate, n.id);
      L(n.guild, 'nickChange', (ar) => { const e = new EmbedBuilder().setColor(BLUE).setTitle(A(ar, '🏷️ تغيير الاسم المستعار', '🏷️ Nickname changed')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(n.user), inline: true }, { name: A(ar, 'قبل', 'Before'), value: o.nickname || '—', inline: true }, { name: A(ar, 'بعد', 'After'), value: n.nickname || '—', inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
    }
    const ot = o.communicationDisabledUntilTimestamp || 0; const nt = n.communicationDisabledUntilTimestamp || 0;
    if (nt > Date.now() && nt !== ot) {
      const a = await audit(n.guild, AuditLogEvent.MemberUpdate, n.id);
      L(n.guild, 'timeout', (ar) => { const e = new EmbedBuilder().setColor(ORANGE).setTitle(A(ar, '⏳ تايم أوت', '⏳ Timeout')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(n.user), inline: true }, { name: A(ar, 'لحد', 'Until'), value: ts(nt), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); if (a && a.reason) e.addFields({ name: A(ar, 'السبب', 'Reason'), value: trunc(a.reason, 500) }); return e; });
    } else if (ot > Date.now() && nt <= Date.now()) {
      const a = await audit(n.guild, AuditLogEvent.MemberUpdate, n.id);
      L(n.guild, 'untimeout', (ar) => { const e = new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '⏱️ فك تايم', '⏱️ Timeout removed')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(n.user), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
    }
    const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id)); const removed = o.roles.cache.filter((r) => !n.roles.cache.has(r.id));
    if (added.size || removed.size) {
      const a = await audit(n.guild, AuditLogEvent.MemberRoleUpdate, n.id);
      if (added.size) L(n.guild, 'roleAddMember', (ar) => { const e = new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '➕ إضافة رتبة لعضو', '➕ Role added to member')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(n.user), inline: true }, { name: A(ar, 'الرتبة', 'Role'), value: added.map((r) => '<@&' + r.id + '> (' + r.name + ')').join('\n'), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
      if (removed.size) L(n.guild, 'roleRemoveMember', (ar) => { const e = new EmbedBuilder().setColor(RED).setTitle(A(ar, '➖ إزالة رتبة من عضو', '➖ Role removed from member')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(n.user), inline: true }, { name: A(ar, 'الرتبة', 'Role'), value: removed.map((r) => '`' + r.name + '`').join('\n'), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
    }
  });
  client.on('guildUpdate', async (o, n) => {
    const ch = [];
    if (o.name !== n.name) ch.push(['الاسم', 'Name', o.name, n.name]);
    if (o.icon !== n.icon) ch.push(['الأيقونة', 'Icon', o.icon ? 'old' : '—', n.icon ? 'new' : '—']);
    if (o.afkChannelId !== n.afkChannelId) ch.push(['روم AFK', 'AFK channel', o.afkChannelId ? '<#' + o.afkChannelId + '>' : '—', n.afkChannelId ? '<#' + n.afkChannelId + '>' : '—']);
    if (o.verificationLevel !== n.verificationLevel) ch.push(['مستوى التحقق', 'Verification level', o.verificationLevel, n.verificationLevel]);
    if (o.systemChannelId !== n.systemChannelId) ch.push(['روم الرسائل النظامية', 'System channel', o.systemChannelId ? '<#' + o.systemChannelId + '>' : '—', n.systemChannelId ? '<#' + n.systemChannelId + '>' : '—']);
    if (o.ownerId !== n.ownerId) ch.push(['المالك', 'Owner', '<@' + o.ownerId + '>', '<@' + n.ownerId + '>']);
    if (o.vanityURLCode !== n.vanityURLCode) ch.push(['الرابط المخصص', 'Vanity URL', o.vanityURLCode || '—', n.vanityURLCode || '—']);
    if (o.banner !== n.banner) ch.push(['البانر', 'Banner', o.banner ? 'old' : '—', n.banner ? 'new' : '—']);
    if (o.description !== n.description) ch.push(['الوصف', 'Description', o.description || '—', n.description || '—']);
    if (!ch.length) return;
    const a = await audit(n, AuditLogEvent.GuildUpdate, null);
    L(n, 'guildEdit', (ar) => { const e = new EmbedBuilder().setColor(BLUE).setTitle(A(ar, '⚙️ تعديل إعدادات السيرفر', '⚙️ Server settings edited')); for (const c of ch) e.addFields({ name: ar ? c[0] : c[1], value: trunc(c[2], 300) + '  ➜  ' + trunc(c[3], 300) }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
  });
  client.on('roleCreate', async (r) => { const a = await audit(r.guild, AuditLogEvent.RoleCreate, r.id); L(r.guild, 'roleCreate', (ar) => { const e = new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '🆕 رتبة جديدة', '🆕 Role created')).addFields({ name: A(ar, 'الرتبة', 'Role'), value: '<@&' + r.id + '> (' + r.name + ')', inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; }); });
  client.on('roleDelete', async (r) => { const a = await audit(r.guild, AuditLogEvent.RoleDelete, r.id); L(r.guild, 'roleDelete', (ar) => { const e = new EmbedBuilder().setColor(RED).setTitle(A(ar, '🗑️ رتبة اتحذفت', '🗑️ Role deleted')).addFields({ name: A(ar, 'الرتبة', 'Role'), value: '`' + r.name + '`', inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; }); });
  client.on('roleUpdate', async (o, n) => {
    const ch = [];
    if (o.name !== n.name) ch.push(['الاسم', 'Name', o.name, n.name]);
    if (o.color !== n.color) ch.push(['اللون', 'Color', '#' + o.color.toString(16), '#' + n.color.toString(16)]);
    if (o.hoist !== n.hoist) ch.push(['عرض منفصل', 'Hoist', String(o.hoist), String(n.hoist)]);
    if (o.mentionable !== n.mentionable) ch.push(['قابلة للمنشن', 'Mentionable', String(o.mentionable), String(n.mentionable)]);
    if (o.permissions.bitfield !== n.permissions.bitfield) {
      const add = n.permissions.missing(o.permissions); const rem = o.permissions.missing(n.permissions);
      ch.push(['الصلاحيات', 'Permissions', rem.length ? '−' + rem.join(', ') : '—', add.length ? '+' + add.join(', ') : '—']);
    }
    if (!ch.length) return;
    const a = await audit(n.guild, AuditLogEvent.RoleUpdate, n.id);
    L(n.guild, 'roleEdit', (ar) => { const e = new EmbedBuilder().setColor(YELLOW).setTitle(A(ar, '🛠️ تعديل رتبة', '🛠️ Role edited')).addFields({ name: A(ar, 'الرتبة', 'Role'), value: '<@&' + n.id + '>', inline: true }); for (const c of ch) e.addFields({ name: ar ? c[0] : c[1], value: trunc(c[2], 400) + '  ➜  ' + trunc(c[3], 400) }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
  });
  client.on('channelCreate', async (c) => { if (!c.guild) return; const a = await audit(c.guild, AuditLogEvent.ChannelCreate, c.id); L(c.guild, 'channelCreate', (ar) => { const e = new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '🆕 روم جديد', '🆕 Channel created')).addFields({ name: A(ar, 'الروم', 'Channel'), value: '<#' + c.id + '> (' + c.name + ')', inline: true }, { name: A(ar, 'النوع', 'Type'), value: ChannelType[c.type] || String(c.type), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; }); });
  client.on('channelDelete', async (c) => { if (!c.guild) return; const a = await audit(c.guild, AuditLogEvent.ChannelDelete, c.id); L(c.guild, 'channelDelete', (ar) => { const e = new EmbedBuilder().setColor(RED).setTitle(A(ar, '🗑️ روم اتحذف', '🗑️ Channel deleted')).addFields({ name: A(ar, 'الروم', 'Channel'), value: '`' + c.name + '`', inline: true }, { name: A(ar, 'النوع', 'Type'), value: ChannelType[c.type] || String(c.type), inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; }); });
  client.on('channelUpdate', async (o, n) => {
    if (!n.guild) return;
    const ch = [];
    if (o.name !== n.name) ch.push(['الاسم', 'Name', o.name, n.name]);
    if (o.topic !== n.topic) ch.push(['الموضوع', 'Topic', o.topic || '—', n.topic || '—']);
    if (o.nsfw !== n.nsfw) ch.push(['NSFW', 'NSFW', String(o.nsfw), String(n.nsfw)]);
    if (o.parentId !== n.parentId) ch.push(['الكاتيجوري', 'Category', o.parentId ? '<#' + o.parentId + '>' : '—', n.parentId ? '<#' + n.parentId + '>' : '—']);
    if (o.rateLimitPerUser !== n.rateLimitPerUser) ch.push(['السلو مود', 'Slowmode', String(o.rateLimitPerUser), String(n.rateLimitPerUser)]);
    if (o.bitrate !== n.bitrate) ch.push(['البت ريت', 'Bitrate', String(o.bitrate), String(n.bitrate)]);
    if (o.userLimit !== n.userLimit) ch.push(['حد الأعضاء', 'User limit', String(o.userLimit), String(n.userLimit)]);
    if (o.permissionOverwrites && n.permissionOverwrites && JSON.stringify(o.permissionOverwrites.cache.map((x) => [x.id, x.allow.bitfield.toString(), x.deny.bitfield.toString()])) !== JSON.stringify(n.permissionOverwrites.cache.map((x) => [x.id, x.allow.bitfield.toString(), x.deny.bitfield.toString()]))) ch.push(['صلاحيات الروم', 'Channel permissions', '—', 'updated']);
    if (!ch.length) return;
    const a = await audit(n.guild, AuditLogEvent.ChannelUpdate, n.id);
    L(n.guild, 'channelEdit', (ar) => { const e = new EmbedBuilder().setColor(YELLOW).setTitle(A(ar, '🛠️ تعديل روم', '🛠️ Channel edited')).addFields({ name: A(ar, 'الروم', 'Channel'), value: '<#' + n.id + '>', inline: true }); for (const c of ch) e.addFields({ name: ar ? c[0] : c[1], value: trunc(c[2], 400) + '  ➜  ' + trunc(c[3], 400) }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
  });
  client.on('voiceStateUpdate', async (o, n) => {
    const g = n.guild || o.guild; const m = n.member || o.member; if (!g || !m || m.user.bot && false) return;
    const u = m.user;
    if (!o.channelId && n.channelId) L(g, 'voiceJoin', (ar) => new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '🎙️ دخول صوتي', '🎙️ Voice join')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(u), inline: true }, { name: A(ar, 'الروم', 'Channel'), value: '<#' + n.channelId + '>', inline: true }));
    else if (o.channelId && !n.channelId) L(g, 'voiceLeave', (ar) => new EmbedBuilder().setColor(RED).setTitle(A(ar, '🔇 خروج صوتي', '🔇 Voice leave')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(u), inline: true }, { name: A(ar, 'الروم', 'Channel'), value: '<#' + o.channelId + '>', inline: true }));
    else if (o.channelId && n.channelId && o.channelId !== n.channelId) {
      const a = await audit(g, AuditLogEvent.MemberMove, null);
      L(g, 'voiceMove', (ar) => { const e = new EmbedBuilder().setColor(BLUE).setTitle(A(ar, '🔀 نقل بين رومات صوتية', '🔀 Voice channel move')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(u), inline: true }, { name: A(ar, 'من', 'From'), value: '<#' + o.channelId + '>', inline: true }, { name: A(ar, 'إلى', 'To'), value: '<#' + n.channelId + '>', inline: true }); U(e, A(ar, 'بواسطة', 'By'), a && a.executor && a.executor.id !== u.id ? a.executor : null); return e; });
    }
    if (o.serverMute !== n.serverMute || o.serverDeaf !== n.serverDeaf) {
      const a = await audit(g, AuditLogEvent.MemberUpdate, m.id);
      L(g, 'voiceMod', (ar) => { const e = new EmbedBuilder().setColor(ORANGE).setTitle(A(ar, '🔈 ميوت/ديفن صوتي من الإدارة', '🔈 Server voice mute/deafen')).addFields({ name: A(ar, 'العضو', 'Member'), value: who(u), inline: true });
        if (o.serverMute !== n.serverMute) e.addFields({ name: A(ar, 'ميوت', 'Mute'), value: n.serverMute ? A(ar, 'اتفعّل', 'on') : A(ar, 'اتفك', 'off'), inline: true });
        if (o.serverDeaf !== n.serverDeaf) e.addFields({ name: A(ar, 'ديفن', 'Deafen'), value: n.serverDeaf ? A(ar, 'اتفعّل', 'on') : A(ar, 'اتفك', 'off'), inline: true });
        U(e, A(ar, 'بواسطة', 'By'), a && a.executor); return e; });
    }
  });
  client.on('inviteCreate', (i) => { if (!i.guild) return; L(i.guild, 'invite', (ar) => { const e = new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '🔗 تم إنشاء دعوة', '🔗 Invite created')).addFields({ name: A(ar, 'الكود', 'Code'), value: i.code, inline: true }, { name: A(ar, 'الروم', 'Channel'), value: i.channel ? '<#' + i.channel.id + '>' : '—', inline: true }, { name: A(ar, 'أقصى استخدام', 'Max uses'), value: String(i.maxUses || '∞'), inline: true }); U(e, A(ar, 'بواسطة', 'By'), i.inviter); return e; }); });
  client.on('inviteDelete', (i) => { if (!i.guild) return; L(i.guild, 'invite', (ar) => new EmbedBuilder().setColor(RED).setTitle(A(ar, '🔗 دعوة اتحذفت', '🔗 Invite deleted')).addFields({ name: A(ar, 'الكود', 'Code'), value: i.code, inline: true }, { name: A(ar, 'الروم', 'Channel'), value: i.channel ? '<#' + i.channel.id + '>' : '—', inline: true })); });
  const emj = (g, ar, kind, color, title, name, extra) => L(g, 'emoji', () => new EmbedBuilder().setColor(color).setTitle(title).addFields({ name: A(ar, kind[0], kind[1]), value: extra }));
  client.on('emojiCreate', (x) => L(x.guild, 'emoji', (ar) => new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '😀 تمت إضافة إيموجي', '😀 Emoji added')).setDescription(x.toString() + ' `' + x.name + '`').setThumbnail(x.imageURL())));
  client.on('emojiDelete', (x) => L(x.guild, 'emoji', (ar) => new EmbedBuilder().setColor(RED).setTitle(A(ar, '😶 إيموجي اتحذف', '😶 Emoji deleted')).setDescription('`' + x.name + '`').setThumbnail(x.imageURL())));
  client.on('emojiUpdate', (o, x) => { if (o.name !== x.name) L(x.guild, 'emoji', (ar) => new EmbedBuilder().setColor(YELLOW).setTitle(A(ar, '😀 إيموجي اتعدل', '😀 Emoji renamed')).setDescription(x.toString() + ' `' + o.name + '` ➜ `' + x.name + '`')); });
  client.on('stickerCreate', (x) => { if (x.guild) L(x.guild, 'emoji', (ar) => new EmbedBuilder().setColor(GREEN).setTitle(A(ar, '🏷️ تمت إضافة ستيكر', '🏷️ Sticker added')).setDescription('`' + x.name + '`').setThumbnail(x.url)); });
  client.on('stickerDelete', (x) => { if (x.guild) L(x.guild, 'emoji', (ar) => new EmbedBuilder().setColor(RED).setTitle(A(ar, '🏷️ ستيكر اتحذف', '🏷️ Sticker deleted')).setDescription('`' + x.name + '`')); });
  client.on('stickerUpdate', (o, x) => { if (x.guild && o.name !== x.name) L(x.guild, 'emoji', (ar) => new EmbedBuilder().setColor(YELLOW).setTitle(A(ar, '🏷️ ستيكر اتعدل', '🏷️ Sticker renamed')).setDescription('`' + o.name + '` ➜ `' + x.name + '`')); });
}

// ---------- لوحة /log جوه ديسكورد ----------
function panelEmbed(bot, guild, ar, selected, note) {
  const g = config(bot)[guild.id] || {};
  const lines = TYPES.map((t) => '• ' + (ar ? t[1] : t[2]) + ': ' + (g[t[0]] ? '<#' + g[t[0]] + '>' : '—'));
  const e = new EmbedBuilder().setColor(BLUE).setTitle(ar ? '📋 إعداد اللوج' : '📋 Log setup')
    .setDescription((note ? note + '\n\n' : '') + (selected ? (ar ? 'النوع المختار: **' : 'Selected type: **') + (selected === 'all' ? (ar ? 'كل الأنواع' : 'All types') : tname(selected, ar)) + (ar ? '**\nاختر الروم من القائمة أدناه.' : '**\nPick the channel from the menu below.') : (ar ? 'اختر نوع السجل من القوائم لتحدد له روماً.' : 'Pick a log type from the menus to set its channel.')) + '\n\n' + lines.join('\n'));
  return e;
}
function panelRows(ar, selected) {
  const opt = (t) => ({ label: ar ? t[1] : t[2], value: t[0] });
  const first = [{ label: ar ? 'كل الأنواع' : 'All types', value: 'all' }].concat(TYPES.slice(0, 12).map(opt));
  const rows = [
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('log:t1').setPlaceholder(ar ? 'نوع اللوج (1/2)' : 'Log type (1/2)').addOptions(first)),
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('log:t2').setPlaceholder(ar ? 'نوع اللوج (2/2)' : 'Log type (2/2)').addOptions(TYPES.slice(12).map(opt)))
  ];
  if (selected) {
    rows.push(new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('log:c:' + selected).setPlaceholder(ar ? 'اختر الروم' : 'Choose the channel').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)));
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('log:off:' + selected).setLabel(ar ? 'تعطيل' : 'Disable').setStyle(ButtonStyle.Danger)));
  }
  return rows;
}
async function showPanel(i, bot) {
  const ar = langAr(bot);
  return i.reply({ embeds: [panelEmbed(bot, i.guild, ar)], components: panelRows(ar, null), ephemeral: true });
}

async function handleComponent(i, botId) {
  const bot = getBot(botId); if (!bot || !i.guild) return;
  const ar = langAr(bot);
  if (!i.memberPermissions || !i.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return i.reply({ content: ar ? 'محتاج صلاحية Manage Server.' : 'You need the Manage Server permission.', ephemeral: true });
  const id = i.customId;
  const upd = (sel, note) => i.update({ embeds: [panelEmbed(getBot(botId), i.guild, ar, sel, note)], components: panelRows(ar, sel) });
  if (id === 'log:t1' || id === 'log:t2') return upd(i.values[0]);
  if (id.startsWith('log:c:')) {
    const type = id.slice(6); const cid = i.values[0];
    const ch = i.guild.channels.cache.get(cid); const me = i.guild.members.me;
    if (!ch || !me || !ch.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return upd(type, ar ? '⚠️ ليست لدى البوت صلاحية الإرسال أو التضمين (Embed) في هذا الروم.' : '⚠️ The bot cannot send embeds in that channel.');
    const had = anyConfigured(getBot(botId));
    saveCfg(botId, i.guild.id, type, cid);
    return upd(null, (ar ? '✅ تم الحفظ: ' : '✅ Saved: ') + (type === 'all' ? (ar ? 'كل الأنواع' : 'All types') : tname(type, ar)) + ' → <#' + cid + '>' + noteIntents(getBot(botId), ar, had));
  }
  if (id.startsWith('log:off:')) {
    const type = id.slice(8); saveCfg(botId, i.guild.id, type, null);
    return upd(null, (ar ? '🚫 اتعطّل: ' : '🚫 Disabled: ') + (type === 'all' ? (ar ? 'كل الأنواع' : 'All types') : tname(type, ar)));
  }
}
function noteIntents(bot, ar, had) {
  const out = [];
  if (wantsMembers(bot)) out.push(ar ? 'أنواع الأعضاء محتاجة تفعيل Server Members Intent من Developer Portal.' : 'Member logs need the Server Members Intent enabled in the Developer Portal.');
  if (wantsMessages(bot)) out.push(ar ? 'لوج الرسائل محتاج Message Content Intent لعرض النص.' : 'Message logs need the Message Content Intent to show text.');
  return out.length ? '\n' + out.map((x) => 'ℹ️ ' + x).join('\n') : '';
}

module.exports = { TYPES, attach, showPanel, handleComponent, wantsMembers, wantsMessages, anyConfigured };
