'use strict';
const { PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const store = require('./store');

const OPT = { STRING: 3, USER: 6, CHANNEL: 7, ROLE: 8 };
const isAr = (i) => (i.botLang ? i.botLang === 'ar' : String(i.locale || '').toLowerCase().startsWith('ar'));
const pk = (i, a, e) => (isAr(i) ? a : e);
const FLAGS = PermissionFlagsBits;

function getCfg(botId, guildId) {
  const bot = store.readDb().bots.find((b) => b.id === botId);
  return (bot && bot.tickets && bot.tickets[guildId]) || null;
}
function setCfg(botId, guildId, cfg) {
  const db = store.readDb(); const bot = db.bots.find((b) => b.id === botId); if (!bot) return;
  bot.tickets = bot.tickets || {}; bot.tickets[guildId] = cfg; store.writeDb(db);
}
function ticketOwner(ch) { const m = /^ticket:(\d+)/.exec((ch && ch.topic) || ''); return m ? m[1] : null; }
function isStaff(i, cfg) {
  const m = i.member; if (!m) return false;
  if (i.memberPermissions && i.memberPermissions.has(FLAGS.ManageChannels)) return true;
  return !!(cfg && cfg.role && m.roles && m.roles.cache && m.roles.cache.has(cfg.role));
}

async function transcript(ch) {
  let all = []; let before;
  for (let n = 0; n < 5; n++) {
    const batch = await ch.messages.fetch({ limit: 100, before }).catch(() => null);
    if (!batch || !batch.size) break;
    all = all.concat(Array.from(batch.values())); before = batch.last().id;
    if (batch.size < 100) break;
  }
  all.reverse();
  const lines = all.map((m) => '[' + new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19) + '] ' + m.author.tag + ': ' + (m.content || '') + (m.attachments.size ? ' ' + Array.from(m.attachments.values()).map((a) => a.url).join(' ') : '') + (m.embeds.length && !m.content ? ' [embed]' : ''));
  return lines.join('\n') || '(empty)';
}

async function closeTicket(i, cfg, closer) {
  const ch = i.channel; const owner = ticketOwner(ch);
  const text = await transcript(ch);
  const file = new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: ch.name + '-transcript.txt' });
  const logCh = cfg && cfg.log && i.guild.channels.cache.get(cfg.log);
  const e = new EmbedBuilder().setColor(0xe74c3c).setTitle('🎫 ' + pk(i, 'تذكرة اتقفلت', 'Ticket closed') + ': #' + ch.name)
    .addFields({ name: pk(i, 'صاحب التذكرة', 'Opened by'), value: owner ? '<@' + owner + '>' : '—', inline: true }, { name: pk(i, 'اتقفلت بواسطة', 'Closed by'), value: '<@' + closer + '>', inline: true });
  if (logCh && logCh.send) await logCh.send({ embeds: [e], files: [file], allowedMentions: { parse: [] } }).catch(() => {});
  return !!logCh;
}

const commands = [
  {
    id: 'ticket-setup',
    description: { ar: 'إعداد التذاكر: يرسل لوحة فيها زر فتح تذكرة', en: 'Set up tickets: posts a panel with an "open ticket" button' },
    perm: FLAGS.ManageGuild,
    options: [
      { type: OPT.CHANNEL, name: 'channel', description: 'Channel for the panel', descriptionAr: 'الروم الذي سيتم إرسال اللوحة فيه', required: true, channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement] },
      { type: OPT.CHANNEL, name: 'category', description: 'Category for new tickets', descriptionAr: 'الفئة (Category) التي تُفتح فيها التذاكر', required: false, channel_types: [ChannelType.GuildCategory] },
      { type: OPT.ROLE, name: 'role', description: 'Support role that can see tickets', descriptionAr: 'رتبة الدعم التي ترى التذاكر', required: false },
      { type: OPT.CHANNEL, name: 'log', description: 'Channel that receives transcripts', descriptionAr: 'روم السجل الذي يستقبل نسخة المحادثة', required: false, channel_types: [ChannelType.GuildText] }
    ],
    async run(i) {
      const ch = i.options.getChannel('channel', true); const cat = i.options.getChannel('category'); const role = i.options.getRole('role'); const log = i.options.getChannel('log');
      const me = i.guild.members.me;
      if (!ch.permissionsFor(me).has([FLAGS.ViewChannel, FLAGS.SendMessages, FLAGS.EmbedLinks])) return i.reply({ content: pk(i, 'لا يستطيع البوت الإرسال في هذا الروم.', 'The bot cannot send in that channel.'), ephemeral: true });
      if (!me.permissions.has(FLAGS.ManageChannels)) return i.reply({ content: pk(i, 'يحتاج البوت صلاحية Manage Channels لفتح التذاكر.', 'The bot needs the Manage Channels permission to create tickets.'), ephemeral: true });
      setCfg(i.botId, i.guild.id, { channel: ch.id, category: cat ? cat.id : null, role: role ? role.id : null, log: log ? log.id : null });
      const e = new EmbedBuilder().setColor(0x5865f2).setTitle('🎫 ' + pk(i, 'الدعم الفني', 'Support tickets')).setDescription(pk(i, 'تحتاج مساعدة؟ اضغط على الزر أدناه لتُفتح لك تذكرة خاصة مع الإدارة.', 'Need help? Press the button below to open a private ticket with the staff.'));
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tk:open').setLabel(pk(i, 'افتح تذكرة', 'Open ticket')).setEmoji('🎫').setStyle(ButtonStyle.Primary));
      await ch.send({ embeds: [e], components: [row] });
      return i.reply({ content: pk(i, '✅ تم إرسال اللوحة في <#' + ch.id + '>.', '✅ Panel sent to <#' + ch.id + '>.') + (log ? '' : '\n' + pk(i, '(بدون روم سجل: لن تُحفظ نسخة من المحادثة.)', '(No log channel: transcripts will not be saved.)')), ephemeral: true });
    }
  },
  {
    id: 'close', description: { ar: 'قفل التذكرة الحالية وإرسال نسخة المحادثة للوج', en: 'Close this ticket and send the transcript to the log channel' },
    perm: null, options: [],
    async run(i) {
      const cfg = getCfg(i.botId, i.guild.id); const owner = ticketOwner(i.channel);
      if (!owner) return i.reply({ content: pk(i, 'يعمل هذا الأمر داخل التذكرة فقط.', 'This only works inside a ticket.'), ephemeral: true });
      if (!isStaff(i, cfg) && i.user.id !== owner) return i.reply({ content: pk(i, 'ليست لديك صلاحية إغلاق التذكرة.', 'You cannot close this ticket.'), ephemeral: true });
      await i.reply(pk(i, '🔒 التذكرة هتتقفل خلال 5 ثواني...', '🔒 Closing this ticket in 5 seconds...'));
      await closeTicket(i, cfg, i.user.id);
      setTimeout(() => { i.channel.delete('ticket closed').catch(() => {}); }, 5000);
    }
  },
  {
    id: 'add', description: { ar: 'إضافة عضو للتذكرة', en: 'Add a member to this ticket' }, perm: null,
    options: [{ type: OPT.USER, name: 'user', description: 'Member to add', descriptionAr: 'العضو', required: true }],
    async run(i) {
      const cfg = getCfg(i.botId, i.guild.id);
      if (!ticketOwner(i.channel)) return i.reply({ content: pk(i, 'يعمل هذا الأمر داخل التذكرة فقط.', 'This only works inside a ticket.'), ephemeral: true });
      if (!isStaff(i, cfg)) return i.reply({ content: pk(i, 'للإدارة بس.', 'Staff only.'), ephemeral: true });
      const u = i.options.getUser('user', true);
      await i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
      return i.reply({ content: pk(i, '✅ تمت إضافة <@' + u.id + '> إلى التذكرة.', '✅ Added <@' + u.id + '> to the ticket.'), allowedMentions: { users: [u.id] } });
    }
  },
  {
    id: 'remove', description: { ar: 'إزالة عضو من التذكرة', en: 'Remove a member from this ticket' }, perm: null,
    options: [{ type: OPT.USER, name: 'user', description: 'Member to remove', descriptionAr: 'العضو', required: true }],
    async run(i) {
      const cfg = getCfg(i.botId, i.guild.id); const owner = ticketOwner(i.channel);
      if (!owner) return i.reply({ content: pk(i, 'يعمل هذا الأمر داخل التذكرة فقط.', 'This only works inside a ticket.'), ephemeral: true });
      if (!isStaff(i, cfg)) return i.reply({ content: pk(i, 'للإدارة بس.', 'Staff only.'), ephemeral: true });
      const u = i.options.getUser('user', true);
      if (u.id === owner) return i.reply({ content: pk(i, 'مينفعش تشيل صاحب التذكرة. استخدم /close.', 'You cannot remove the ticket owner. Use /close.'), ephemeral: true });
      await i.channel.permissionOverwrites.delete(u.id);
      return i.reply({ content: pk(i, '✅ تمت إزالة <@' + u.id + '> من التذكرة.', '✅ Removed <@' + u.id + '> from the ticket.'), allowedMentions: { parse: [] } });
    }
  },
  {
    id: 'rename', description: { ar: 'تغيير اسم التذكرة', en: 'Rename this ticket' }, perm: null,
    options: [{ type: OPT.STRING, name: 'name', description: 'New name', descriptionAr: 'الاسم الجديد', required: true, max_length: 60 }],
    async run(i) {
      const cfg = getCfg(i.botId, i.guild.id);
      if (!ticketOwner(i.channel)) return i.reply({ content: pk(i, 'يعمل هذا الأمر داخل التذكرة فقط.', 'This only works inside a ticket.'), ephemeral: true });
      if (!isStaff(i, cfg)) return i.reply({ content: pk(i, 'للإدارة بس.', 'Staff only.'), ephemeral: true });
      const name = i.options.getString('name', true).toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'ticket';
      await i.deferReply();
      await i.channel.setName(name);
      return i.editReply(pk(i, '✅ الاسم الجديد: ', '✅ Renamed to: ') + '#' + name);
    }
  }
];

async function handleComponent(i, botId) {
  if (!i.isButton || !i.isButton() || !i.guild) return;
  const cfg = getCfg(botId, i.guild.id);
  const bot = store.readDb().bots.find((b) => b.id === botId);
  i.botLang = (bot && bot.lang) || null;
  if (i.customId === 'tk:open') {
    if (!cfg) return i.reply({ content: pk(i, 'لم يتم إعداد التذاكر.', 'Tickets are not set up.'), ephemeral: true });
    const existing = i.guild.channels.cache.find((c) => ticketOwner(c) === i.user.id);
    if (existing) return i.reply({ content: pk(i, 'لديك تذكرة مفتوحة بالفعل: <#' + existing.id + '>', 'You already have an open ticket: <#' + existing.id + '>'), ephemeral: true });
    await i.deferReply({ ephemeral: true });
    const me = i.guild.members.me;
    const over = [
      { id: i.guild.roles.everyone.id, deny: [FLAGS.ViewChannel] },
      { id: i.user.id, allow: [FLAGS.ViewChannel, FLAGS.SendMessages, FLAGS.ReadMessageHistory, FLAGS.AttachFiles] },
      { id: me.id, allow: [FLAGS.ViewChannel, FLAGS.SendMessages, FLAGS.ManageChannels, FLAGS.EmbedLinks, FLAGS.ReadMessageHistory] }
    ];
    if (cfg.role && i.guild.roles.cache.has(cfg.role)) over.push({ id: cfg.role, allow: [FLAGS.ViewChannel, FLAGS.SendMessages, FLAGS.ReadMessageHistory, FLAGS.AttachFiles] });
    const base = String(i.user.username).toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'user';
    let ch;
    try {
      ch = await i.guild.channels.create({ name: 'ticket-' + base, type: ChannelType.GuildText, parent: cfg.category && i.guild.channels.cache.has(cfg.category) ? cfg.category : undefined, topic: 'ticket:' + i.user.id, permissionOverwrites: over, reason: 'ticket opened by ' + i.user.tag });
    } catch (e) { return i.editReply(pk(i, 'تعذّر فتح التذكرة: ', 'Could not create the ticket: ') + ((e && e.message) || '')); }
    const e = new EmbedBuilder().setColor(0x2ecc71).setTitle('🎫 ' + pk(i, 'تذكرة جديدة', 'New ticket')).setDescription(pk(i, 'أهلاً <@' + i.user.id + '>، اكتب مشكلتك وسيرد عليك أحد أفراد الإدارة قريباً.', 'Hi <@' + i.user.id + '>, describe your issue and staff will reply soon.'));
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tk:close').setLabel(pk(i, 'قفل التذكرة', 'Close ticket')).setEmoji('🔒').setStyle(ButtonStyle.Danger));
    await ch.send({ content: '<@' + i.user.id + '>' + (cfg.role ? ' <@&' + cfg.role + '>' : ''), embeds: [e], components: [row], allowedMentions: { users: [i.user.id], roles: cfg.role ? [cfg.role] : [] } });
    return i.editReply(pk(i, '✅ اتفتحت تذكرتك: <#' + ch.id + '>', '✅ Your ticket is open: <#' + ch.id + '>'));
  }
  if (i.customId === 'tk:close') {
    const owner = ticketOwner(i.channel);
    if (!owner) return i.reply({ content: pk(i, 'هذه ليست تذكرة.', 'This is not a ticket.'), ephemeral: true });
    if (!isStaff(i, cfg) && i.user.id !== owner) return i.reply({ content: pk(i, 'ليست لديك صلاحية إغلاق التذكرة.', 'You cannot close this ticket.'), ephemeral: true });
    await i.reply(pk(i, '🔒 التذكرة هتتقفل خلال 5 ثواني...', '🔒 Closing this ticket in 5 seconds...'));
    await closeTicket(i, cfg, i.user.id);
    setTimeout(() => { i.channel.delete('ticket closed').catch(() => {}); }, 5000);
  }
}

module.exports = { commands, handleComponent };
