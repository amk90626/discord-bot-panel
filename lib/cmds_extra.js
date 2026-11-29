'use strict';
const { PermissionFlagsBits, EmbedBuilder, ChannelType } = require('discord.js');
const xp = require('./xp');
const logs = require('./logs');
const voice724 = require('./voice724');
const store = require('./store');

const OPT = { STRING: 3, INTEGER: 4, USER: 6, CHANNEL: 7, ROLE: 8 };
const isAr = (i) => (i.botLang ? i.botLang === 'ar' : String(i.locale || '').toLowerCase().startsWith('ar'));
const pick = (i, a, e) => (isAr(i) ? a : e);
const ts = (d, f) => '<t:' + Math.floor(new Date(d).getTime() / 1000) + ':' + (f || 'F') + '>';
const num = (n) => Number(n).toLocaleString('en-US');

const voiceCommands = [
  {
    id: '724',
    description: { ar: 'البوت يدخل روم صوتي ويفضل فيه 24/7 (من غير الروم = يخرج)', en: 'Make the bot join a voice channel and stay 24/7 (no channel = leave)' },
    perm: PermissionFlagsBits.ManageChannels,
    options: [{ type: OPT.CHANNEL, name: 'channel', description: 'Voice channel to stay in (leave empty to disconnect)', descriptionAr: 'الروم الصوتي (سيبه فاضي عشان البوت يخرج)', required: false, channel_types: [ChannelType.GuildVoice, ChannelType.GuildStageVoice] }],
    async run(i) {
      if (!voice724.available()) return i.reply({ content: pick(i, 'ميزة الصوت مش متاحة على السيرفر ده.', 'Voice is not available on this host.'), ephemeral: true });
      const ch = i.options.getChannel('channel');
      const db = store.readDb(); const bot = db.bots.find((b) => b.id === i.botId);
      if (!bot) return;
      bot.vc724 = bot.vc724 || {};
      if (!ch) {
        const had = !!bot.vc724[i.guild.id];
        delete bot.vc724[i.guild.id]; store.writeDb(db); voice724.leave(i.botId, i.guild.id);
        return i.reply(had ? pick(i, '👋 البوت خرج من الروم الصوتي.', '👋 Left the voice channel.') : pick(i, 'البوت مش في روم صوتي.', 'The bot is not in a voice channel.'));
      }
      const me = i.guild.members.me;
      if (!ch.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect])) return i.reply({ content: pick(i, 'البوت معندوش صلاحية يدخل الروم ده.', 'The bot cannot connect to that channel.'), ephemeral: true });
      bot.vc724[i.guild.id] = ch.id; store.writeDb(db);
      voice724.connect(i.client, i.botId, i.guild.id, ch.id, null);
      return i.reply(pick(i, '🎧 البوت دخل <#' + ch.id + '> وهيفضل فيه 24/7.', '🎧 Joined <#' + ch.id + '> and will stay 24/7.'));
    }
  }
];

const protectionCommands = [
  {
    id: 'log',
    description: { ar: 'إعداد اللوج: اختار روم لكل نوع (26 نوع) لسيرفرك', en: 'Set up logs: pick a channel for each of the 26 log types' },
    perm: PermissionFlagsBits.ManageGuild,
    options: [],
    async run(i) {
      const bot = store.readDb().bots.find((b) => b.id === i.botId);
      return logs.showPanel(i, bot);
    }
  }
];

const PERIODS = { day: ['النهارده', 'Today'], week: ['آخر أسبوع', 'Last 7 days'], month: ['آخر شهر', 'Last 30 days'], all: ['كل الوقت', 'All time'] };
const TYPE_LABEL = { text: ['كتابي', 'Text'], voice: ['صوتي', 'Voice'], all: ['كتابي + صوتي', 'Text + Voice'] };

const extraCommands = [
  {
    id: 'top',
    description: { ar: 'ترتيب أكتر الأعضاء تفاعلاً (XP كتابي وصوتي)', en: 'Leaderboard of the most active members (text & voice XP)' },
    perm: null,
    options: [
      { type: OPT.STRING, name: 'type', description: 'Text, voice or both', descriptionAr: 'كتابي أو صوتي أو الاتنين', required: false, choices: [{ name: 'Text', value: 'text', name_localizations: { ar: 'كتابي' } }, { name: 'Voice', value: 'voice', name_localizations: { ar: 'صوتي' } }, { name: 'Both', value: 'all', name_localizations: { ar: 'الاتنين' } }] },
      { type: OPT.STRING, name: 'period', description: 'Time period', descriptionAr: 'الفترة', required: false, choices: [{ name: 'Today', value: 'day', name_localizations: { ar: 'النهارده' } }, { name: 'Week', value: 'week', name_localizations: { ar: 'أسبوع' } }, { name: 'Month', value: 'month', name_localizations: { ar: 'شهر' } }, { name: 'All time', value: 'all', name_localizations: { ar: 'كل الوقت' } }] },
      { type: OPT.ROLE, name: 'role', description: 'Only members with this role', descriptionAr: 'أعضاء الرتبة دي بس', required: false }
    ],
    async run(i) {
      await i.deferReply();
      const type = i.options.getString('type') || 'all';
      const period = i.options.getString('period') || 'week';
      const role = i.options.getRole('role');
      const all = xp.top(i.botId, i.guild.id, type, period);
      const out = [];
      let fetched = 0;
      for (const r of all) {
        if (out.length >= 10) break;
        let m = i.guild.members.cache.get(r.uid);
        if (!m) { if (fetched >= 60) break; fetched++; try { m = await i.guild.members.fetch(r.uid); } catch (e) { continue; } }
        if (role && !m.roles.cache.has(role.id)) continue;
        out.push({ r, m });
      }
      const ar = isAr(i);
      const e = new EmbedBuilder().setColor(0xf1c40f).setTitle('🏆 ' + pick(i, 'ترتيب التفاعل', 'Activity leaderboard') + ' — ' + i.guild.name)
        .setFooter({ text: (ar ? TYPE_LABEL[type][0] : TYPE_LABEL[type][1]) + ' • ' + (ar ? PERIODS[period][0] : PERIODS[period][1]) + (role ? ' • @' + role.name : '') });
      if (!out.length) e.setDescription(pick(i, 'لسه مفيش نقاط في الفترة دي.', 'No XP recorded for this period yet.'));
      else {
        const medals = ['🥇', '🥈', '🥉'];
        e.setDescription(out.map((x, n) => (medals[n] || '**' + (n + 1) + '.**') + ' <@' + x.r.uid + '> — **' + num(x.r.xp) + '** XP' + (type === 'all' ? ' (✍️ ' + num(x.r.t) + ' • 🎙️ ' + num(x.r.v) + ')' : '')).join('\n'));
      }
      return i.editReply({ embeds: [e], allowedMentions: { parse: [] } });
    }
  },
  {
    id: 'emoji',
    description: { ar: 'تكبير إيموجي مخصص أو عرض إيموجيات السيرفر', en: 'Enlarge a custom emoji or list the server emojis' },
    perm: null,
    options: [{ type: OPT.STRING, name: 'emoji', description: 'A custom emoji (leave empty to list server emojis)', descriptionAr: 'إيموجي مخصص (سيبه فاضي لعرض إيموجيات السيرفر)', required: false, max_length: 100 }],
    async run(i) {
      const raw = (i.options.getString('emoji') || '').trim();
      if (!raw) {
        const list = Array.from(i.guild.emojis.cache.values());
        const e = new EmbedBuilder().setColor(0x5865f2).setTitle('😀 ' + pick(i, 'إيموجيات السيرفر', 'Server emojis') + ' (' + list.length + ')');
        e.setDescription(list.length ? list.slice(0, 60).map((x) => x.toString()).join(' ') + (list.length > 60 ? '\n…' : '') : pick(i, 'مفيش إيموجيات.', 'No emojis.'));
        return i.reply({ embeds: [e] });
      }
      const m = /<(a?):(\w{2,32}):(\d{15,25})>/.exec(raw) || /^(\d{15,25})$/.exec(raw);
      if (!m) return i.reply({ content: pick(i, 'ابعت إيموجي مخصص من سيرفر (مش إيموجي عادي).', 'Send a custom server emoji (not a standard Unicode emoji).'), ephemeral: true });
      const animated = m.length > 2 ? m[1] === 'a' : false;
      const name = m.length > 2 ? m[2] : null; const id = m.length > 2 ? m[3] : m[1];
      const base = 'https://cdn.discordapp.com/emojis/' + id;
      const url = base + (animated ? '.gif' : '.png') + '?size=512';
      const e = new EmbedBuilder().setColor(0x5865f2).setTitle(name ? ':' + name + ':' : 'Emoji').setImage(url)
        .addFields({ name: 'ID', value: id, inline: true }, { name: pick(i, 'متحرك', 'Animated'), value: animated ? '✅' : '❌', inline: true }, { name: pick(i, 'الرابط', 'Link'), value: '[PNG/GIF](' + url + ')', inline: true });
      return i.reply({ embeds: [e] });
    }
  },
  {
    id: 'avatar',
    description: { ar: 'عرض صورة عضو', en: "Show a member's avatar" },
    perm: null,
    options: [{ type: OPT.USER, name: 'user', description: 'The member (default: you)', descriptionAr: 'العضو (الافتراضي: إنت)', required: false }],
    async run(i) {
      const user = i.options.getUser('user') || i.user;
      const member = i.options.getMember('user') || (user.id === i.user.id ? i.member : null);
      const global = user.displayAvatarURL({ size: 1024 });
      const server = member && member.avatar ? member.displayAvatarURL({ size: 1024 }) : null;
      const e = new EmbedBuilder().setColor(0x5865f2).setTitle(pick(i, 'صورة ', 'Avatar of ') + user.username).setImage(server || global)
        .setDescription('[PNG](' + user.displayAvatarURL({ extension: 'png', size: 1024 }) + ') • [JPG](' + user.displayAvatarURL({ extension: 'jpg', size: 1024 }) + ') • [WEBP](' + user.displayAvatarURL({ extension: 'webp', size: 1024 }) + ')' + (server ? '\n' + pick(i, 'دي صورته في السيرفر. ', 'This is the server avatar. ') + '[' + pick(i, 'الصورة الأساسية', 'Global avatar') + '](' + global + ')' : ''));
      return i.reply({ embeds: [e] });
    }
  },
  {
    id: 'serverinfo',
    description: { ar: 'معلومات السيرفر', en: 'Server information' },
    perm: null,
    options: [],
    async run(i) {
      const g = i.guild;
      await i.deferReply();
      let owner = '<@' + g.ownerId + '>';
      const ch = g.channels.cache;
      const cnt = (f) => ch.filter(f).size;
      const e = new EmbedBuilder().setColor(0x5865f2).setTitle(g.name).setThumbnail(g.iconURL({ size: 256 }))
        .addFields(
          { name: 'ID', value: g.id, inline: true },
          { name: pick(i, 'المالك', 'Owner'), value: owner, inline: true },
          { name: pick(i, 'اتعمل', 'Created'), value: ts(g.createdAt) + '\n' + ts(g.createdAt, 'R'), inline: true },
          { name: pick(i, 'الأعضاء', 'Members'), value: num(g.memberCount), inline: true },
          { name: pick(i, 'الرومات', 'Channels'), value: pick(i, 'كتابي: ', 'Text: ') + cnt((c) => c.isTextBased() && !c.isVoiceBased() && !c.isThread()) + '\n' + pick(i, 'صوتي: ', 'Voice: ') + cnt((c) => c.isVoiceBased()) + '\n' + pick(i, 'كاتيجوري: ', 'Categories: ') + cnt((c) => c.type === ChannelType.GuildCategory), inline: true },
          { name: pick(i, 'الرتب', 'Roles'), value: String(g.roles.cache.size), inline: true },
          { name: pick(i, 'الإيموجي والستيكرز', 'Emojis & stickers'), value: g.emojis.cache.size + ' / ' + g.stickers.cache.size, inline: true },
          { name: pick(i, 'البوست', 'Boosts'), value: pick(i, 'مستوى ', 'Level ') + g.premiumTier + ' (' + (g.premiumSubscriptionCount || 0) + ')', inline: true },
          { name: pick(i, 'مستوى التحقق', 'Verification'), value: String(g.verificationLevel), inline: true }
        );
      if (g.description) e.setDescription(g.description);
      return i.editReply({ embeds: [e] });
    }
  },
  {
    id: 'userinfo',
    description: { ar: 'معلومات عضو', en: 'Member information' },
    perm: null,
    options: [{ type: OPT.USER, name: 'user', description: 'The member (default: you)', descriptionAr: 'العضو (الافتراضي: إنت)', required: false }],
    async run(i) {
      const user = i.options.getUser('user') || i.user;
      let member = i.options.getMember('user') || (user.id === i.user.id ? i.member : null);
      if (!member) { try { member = await i.guild.members.fetch(user.id); } catch (e) { member = null; } }
      const e = new EmbedBuilder().setColor(member && member.displayColor ? member.displayColor : 0x5865f2).setTitle(user.username).setThumbnail(user.displayAvatarURL({ size: 256 }))
        .addFields(
          { name: 'ID', value: user.id, inline: true },
          { name: pick(i, 'منشن', 'Mention'), value: '<@' + user.id + '>', inline: true },
          { name: pick(i, 'بوت؟', 'Bot?'), value: user.bot ? '✅' : '❌', inline: true },
          { name: pick(i, 'الحساب اتعمل', 'Account created'), value: ts(user.createdAt) + '\n' + ts(user.createdAt, 'R'), inline: true }
        );
      if (member) {
        e.addFields({ name: pick(i, 'دخل السيرفر', 'Joined server'), value: member.joinedAt ? ts(member.joinedAt) + '\n' + ts(member.joinedAt, 'R') : '—', inline: true });
        if (member.nickname) e.addFields({ name: pick(i, 'الاسم المستعار', 'Nickname'), value: member.nickname, inline: true });
        if (member.premiumSince) e.addFields({ name: pick(i, 'بوست من', 'Boosting since'), value: ts(member.premiumSince, 'R'), inline: true });
        const roles = Array.from(member.roles.cache.values()).filter((r) => r.id !== i.guild.id).sort((a, b) => b.position - a.position);
        e.addFields({ name: pick(i, 'الرتب', 'Roles') + ' (' + roles.length + ')', value: roles.length ? roles.slice(0, 20).map((r) => '<@&' + r.id + '>').join(' ') + (roles.length > 20 ? ' …' : '') : '—' });
        if (roles.length) e.addFields({ name: pick(i, 'أعلى رتبة', 'Top role'), value: '<@&' + roles[0].id + '>', inline: true });
      } else e.setFooter({ text: pick(i, 'مش موجود في السيرفر', 'Not in this server') });
      return i.reply({ embeds: [e], allowedMentions: { parse: [] } });
    }
  },
  {
    id: 'nick',
    description: { ar: 'تغيير الاسم المستعار لعضو (سيب الاسم فاضي لإزالته)', en: "Change a member's nickname (leave name empty to reset)" },
    perm: PermissionFlagsBits.ManageNicknames,
    options: [
      { type: OPT.USER, name: 'user', description: 'The member', descriptionAr: 'العضو', required: true },
      { type: OPT.STRING, name: 'name', description: 'New nickname (empty = reset)', descriptionAr: 'الاسم الجديد (فاضي = إزالة)', required: false, max_length: 32 }
    ],
    async run(i) {
      const user = i.options.getUser('user', true);
      const member = i.options.getMember('user');
      const name = (i.options.getString('name') || '').trim();
      if (!member) return i.reply({ content: pick(i, 'العضو مش موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.manageable) return i.reply({ content: pick(i, 'مقدرش أغيّر اسم العضو ده (رتبته أعلى مني أو مساوية).', "I can't change this member's nickname (their role is higher than or equal to mine)."), ephemeral: true });
      const runnerTop = i.member && i.member.roles ? i.member.roles.highest.position : 0;
      if (i.guild.ownerId !== i.user.id && member.id !== i.user.id && member.roles.highest.position >= runnerTop) return i.reply({ content: pick(i, 'رتبة العضو ده أعلى منك أو مساوية لك.', "That member's role is higher than or equal to yours."), ephemeral: true });
      await member.setNickname(name || null, 'nick | ' + i.user.tag);
      return i.reply(name ? pick(i, '🏷️ اتغيّر اسم ' + user.username + ' لـ **' + name + '**', '🏷️ Changed ' + user.username + "'s nickname to **" + name + '**') : pick(i, '🏷️ اتشال الاسم المستعار لـ ' + user.username, '🏷️ Reset nickname for ' + user.username));
    }
  }
];

module.exports = { voiceCommands, protectionCommands, extraCommands };
