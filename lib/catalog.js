'use strict';

// كتالوج الأوامر. لإضافة أمر جديد: أضفه في قائمة commands داخل الفئة المناسبة (أو أنشئ فئة جديدة).
// كل أمر: id (اسم السلاش)، وصف عربي/إنجليزي، options، وperm (الصلاحية المطلوبة)، وrun(interaction, t).

const { PermissionFlagsBits, EmbedBuilder, ChannelType } = require('discord.js');

const OPT = { STRING: 3, INTEGER: 4, USER: 6, CHANNEL: 7, ROLE: 8 };

function isAr(interaction) {
  if (interaction.botLang) return interaction.botLang === 'ar';
  return String(interaction.locale || '').toLowerCase().startsWith('ar');
}

function pick(interaction, ar, en) {
  return isAr(interaction) ? ar : en;
}

async function targetOf(interaction) {
  const user = interaction.options.getUser('user', true);
  const member = interaction.options.getMember('user');
  return { user, member };
}

const adminCommands = [
  {
    id: 'clear',
    description: { ar: 'مسح عدد من الرسائل في الروم', en: 'Delete a number of messages in this channel' },
    perm: PermissionFlagsBits.ManageMessages,
    options: [
      { type: OPT.INTEGER, name: 'amount', description: 'How many messages to delete (1-100)', descriptionAr: 'عدد الرسائل (من 1 لـ 100)', required: true, min_value: 1, max_value: 100 }
    ],
    async run(i) {
      const amount = i.options.getInteger('amount', true);
      await i.deferReply({ ephemeral: true });
      const deleted = await i.channel.bulkDelete(amount, true);
      return i.editReply(pick(i, '🧹 تم حذف ' + deleted.size + ' رسالة. (لا يسمح ديسكورد بحذف رسائل أقدم من 14 يوماً)', '🧹 Deleted ' + deleted.size + ' message(s). (Discord cannot bulk delete messages older than 14 days)'));
    }
  },
  {
    id: 'lock',
    description: { ar: 'قفل الروم (منع @everyone من الكتابة)', en: 'Lock this channel (@everyone cannot send messages)' },
    perm: PermissionFlagsBits.ManageChannels,
    options: [],
    async run(i) {
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: false }, { reason: 'lock | ' + i.user.tag });
      return i.reply(pick(i, '🔒 الروم اتقفل.', '🔒 Channel locked.'));
    }
  },
  {
    id: 'unlock',
    description: { ar: 'فتح الروم (السماح لـ @everyone بالكتابة)', en: 'Unlock this channel (@everyone can send messages)' },
    perm: PermissionFlagsBits.ManageChannels,
    options: [],
    async run(i) {
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: null }, { reason: 'unlock | ' + i.user.tag });
      return i.reply(pick(i, '🔓 الروم اتفتح.', '🔓 Channel unlocked.'));
    }
  },
  {
    id: 'ban',
    description: { ar: 'حظر عضو من السيرفر', en: 'Ban a member from the server' },
    perm: PermissionFlagsBits.BanMembers,
    options: [
      { type: OPT.USER, name: 'user', description: 'The member to ban', descriptionAr: 'العضو المراد حظره', required: true },
      { type: OPT.STRING, name: 'reason', description: 'Reason', descriptionAr: 'السبب', required: false, max_length: 300 }
    ],
    async run(i) {
      const { user, member } = await targetOf(i);
      const reason = i.options.getString('reason') || pick(i, 'بدون سبب', 'No reason');
      if (member && !member.bannable) {
        return i.reply({ content: pick(i, 'لا أستطيع حظر هذا العضو (رتبته أعلى مني أو مساوية).', 'I cannot ban this member (their role is higher than or equal to mine).'), ephemeral: true });
      }
      await i.guild.members.ban(user.id, { reason: reason + ' | ' + i.user.tag });
      return i.reply(pick(i, '🔨 اتحظر ' + user.tag + ' — السبب: ' + reason, '🔨 Banned ' + user.tag + ' — reason: ' + reason));
    }
  },
  {
    id: 'kick',
    description: { ar: 'طرد عضو من السيرفر', en: 'Kick a member from the server' },
    perm: PermissionFlagsBits.KickMembers,
    options: [
      { type: OPT.USER, name: 'user', description: 'The member to kick', descriptionAr: 'العضو المراد طرده', required: true },
      { type: OPT.STRING, name: 'reason', description: 'Reason', descriptionAr: 'السبب', required: false, max_length: 300 }
    ],
    async run(i) {
      const { user, member } = await targetOf(i);
      const reason = i.options.getString('reason') || pick(i, 'بدون سبب', 'No reason');
      if (!member) return i.reply({ content: pick(i, 'العضو غير موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.kickable) {
        return i.reply({ content: pick(i, 'لا أستطيع طرد هذا العضو (رتبته أعلى مني أو مساوية).', 'I cannot kick this member (their role is higher than or equal to mine).'), ephemeral: true });
      }
      await member.kick(reason + ' | ' + i.user.tag);
      return i.reply(pick(i, '👢 اتطرد ' + user.tag + ' — السبب: ' + reason, '👢 Kicked ' + user.tag + ' — reason: ' + reason));
    }
  },
  {
    id: 'mute',
    description: { ar: 'كتم عضو لمدة (تايم أوت)', en: 'Mute (timeout) a member for a while' },
    perm: PermissionFlagsBits.ModerateMembers,
    options: [
      { type: OPT.USER, name: 'user', description: 'The member to mute', descriptionAr: 'العضو المراد كتمه', required: true },
      { type: OPT.INTEGER, name: 'minutes', description: 'Duration in minutes (default 10)', descriptionAr: 'المدة بالدقايق (الافتراضي 10)', required: false, min_value: 1, max_value: 40320 },
      { type: OPT.STRING, name: 'reason', description: 'Reason', descriptionAr: 'السبب', required: false, max_length: 300 }
    ],
    async run(i) {
      const { user, member } = await targetOf(i);
      const minutes = i.options.getInteger('minutes') || 10;
      const reason = i.options.getString('reason') || pick(i, 'بدون سبب', 'No reason');
      if (!member) return i.reply({ content: pick(i, 'العضو غير موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.moderatable) {
        return i.reply({ content: pick(i, 'لا أستطيع كتم هذا العضو (رتبته أعلى مني أو مساوية).', 'I cannot mute this member (their role is higher than or equal to mine).'), ephemeral: true });
      }
      await member.timeout(minutes * 60 * 1000, reason + ' | ' + i.user.tag);
      return i.reply(pick(i, '🔇 اتكتم ' + user.tag + ' لمدة ' + minutes + ' دقيقة.', '🔇 Muted ' + user.tag + ' for ' + minutes + ' minute(s).'));
    }
  },
  {
    id: 'unmute',
    description: { ar: 'فك الكتم عن عضو', en: 'Remove the mute (timeout) from a member' },
    perm: PermissionFlagsBits.ModerateMembers,
    options: [
      { type: OPT.USER, name: 'user', description: 'The member to unmute', descriptionAr: 'العضو المراد فك الكتم عنه', required: true }
    ],
    async run(i) {
      const { user, member } = await targetOf(i);
      if (!member) return i.reply({ content: pick(i, 'العضو غير موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.moderatable) {
        return i.reply({ content: pick(i, 'لا أستطيع تعديل هذا العضو.', 'I cannot modify this member.'), ephemeral: true });
      }
      await member.timeout(null, i.user.tag);
      return i.reply(pick(i, '🔊 اتفك الكتم عن ' + user.tag, '🔊 Unmuted ' + user.tag));
    }
  },
  {
    id: 'unban',
    description: { ar: 'فك الحظر عن عضو (بالـ ID)', en: 'Unban a user by ID' },
    perm: PermissionFlagsBits.BanMembers,
    options: [
      { type: OPT.STRING, name: 'user_id', description: 'The ID of the banned user', descriptionAr: 'الـ ID الخاص بالعضو المحظور', required: true, max_length: 25 }
    ],
    async run(i) {
      const id = i.options.getString('user_id', true).trim();
      if (!/^\d{15,25}$/.test(id)) return i.reply({ content: pick(i, 'الـ ID غلط. لازم يكون أرقام بس.', 'Invalid ID. It must be digits only.'), ephemeral: true });
      try {
        await i.guild.members.unban(id, 'unban | ' + i.user.tag);
      } catch (err) {
        return i.reply({ content: pick(i, 'هذا العضو غير محظور أو أن الـ ID خاطئ.', 'That user is not banned or the ID is wrong.'), ephemeral: true });
      }
      return i.reply(pick(i, '✅ اتفك الحظر عن ' + id, '✅ Unbanned ' + id));
    }
  },
  {
    id: 'tos',
    description: { ar: 'إرسال إيمبد فيه قوانين ديسكورد', en: 'Send an embed with the Discord rules' },
    perm: PermissionFlagsBits.ManageGuild,
    options: [],
    async run(i) {
      const ar = isAr(i);
      const fields = ar ? [
        { name: '1. الاحترام', value: 'ممنوع التنمر والمضايقة والتهديد وخطاب الكراهية.' },
        { name: '2. المحتوى', value: 'ممنوع المحتوى العنيف أو الصادم أو الجنسي خارج الرومات المخصصة له، وممنوع أي محتوى يستغل القاصرين.' },
        { name: '3. الأمان', value: 'ممنوع السبام والنصب والروابط الضارة وانتحال الشخصية ونشر معلومات الناس الخاصة.' },
        { name: '4. القانون', value: 'ممنوع أي نشاط غير قانوني أو بيع أو ترويج لأشياء محظورة.' },
        { name: '5. العمر', value: 'لازم يكون عمرك 13 سنة على الأقل (أو الحد الأدنى في بلدك).' },
        { name: '6. المخالفات', value: 'المخالفة ممكن تؤدي للكتم أو الطرد أو الحظر.' }
      ] : [
        { name: '1. Respect', value: 'No bullying, harassment, threats or hate speech.' },
        { name: '2. Content', value: 'No violent, shocking or sexual content outside channels made for it, and no content that exploits minors.' },
        { name: '3. Safety', value: 'No spam, scams, malicious links, impersonation or sharing other people\'s private information.' },
        { name: '4. Law', value: 'No illegal activity, and no selling or promoting prohibited items.' },
        { name: '5. Age', value: 'You must be at least 13 years old (or the minimum age in your country).' },
        { name: '6. Violations', value: 'Breaking the rules can lead to a mute, kick or ban.' }
      ];
      fields.push({ name: ar ? 'المصادر الرسمية' : 'Official sources', value: '[Terms of Service](https://discord.com/terms) · [Community Guidelines](https://discord.com/guidelines)' });
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(ar ? '📜 قوانين ديسكورد' : '📜 Discord Rules')
        .setDescription(ar
          ? 'الالتزام بشروط الخدمة وإرشادات المجتمع الخاصة بديسكورد إلزامي على كل الأعضاء. ملخص أهم النقاط:'
          : 'All members must follow the Discord Terms of Service and Community Guidelines. A summary of the main points:')
        .addFields(fields)
        .setFooter({ text: i.guild.name });
      return i.reply({ embeds: [embed] });
    }
  }
];

const ORDER = ['clear', 'lock', 'unlock', 'kick', 'ban', 'unban', 'mute', 'unmute', 'tos'];

const extra = require('./cmds_extra');
const protect = require('./protect');
const tickets = require('./tickets');

const CATEGORIES = [
  { id: 'admin', name: { ar: 'أوامر إدارة', en: 'Admin commands' }, commands: ORDER.map((id) => adminCommands.find((c) => c.id === id)).filter(Boolean) },
  { id: 'voice', name: { ar: 'أوامر صوتية', en: 'Voice commands' }, commands: extra.voiceCommands },
  { id: 'ticket', name: { ar: 'أوامر تكت', en: 'Ticket commands' }, commands: tickets.commands },
  { id: 'protection', name: { ar: 'بوت حماية', en: 'Protection bot' }, commands: extra.protectionCommands.concat(protect.commands) },
  { id: 'extras', name: { ar: 'أوامر إضافية', en: 'Extra commands' }, commands: extra.extraCommands }
];

function allCommands() {
  const out = [];
  for (const cat of CATEGORIES) for (const cmd of cat.commands) out.push(cmd);
  return out;
}

function findCommand(id) {
  return allCommands().find((c) => c.id === id) || null;
}

// تعريف أوامر السلاش التي تُرسل إلى ديسكورد (صيغة discord.js)
function toDiscordDefinition(cmd) {
  return {
    name: cmd.id,
    description: cmd.description.en,
    descriptionLocalizations: { ar: cmd.description.ar },
    defaultMemberPermissions: cmd.perm ? cmd.perm.toString() : null,
    dmPermission: false,
    options: (cmd.options || []).map((o) => {
      const opt = {
        type: o.type,
        name: o.name,
        description: o.description,
        descriptionLocalizations: { ar: o.descriptionAr || o.description },
        required: !!o.required
      };
      if (o.choices) opt.choices = o.choices.map((c) => ({ name: c.name, value: c.value, nameLocalizations: c.name_localizations }));
      if (o.channel_types) opt.channelTypes = o.channel_types;
      if (o.min_value != null) opt.minValue = o.min_value;
      if (o.max_value != null) opt.maxValue = o.max_value;
      if (o.max_length != null) opt.maxLength = o.max_length;
      return opt;
    })
  };
}

// بيانات الكتالوج للواجهة (من غير دوال)
function publicCatalog() {
  return CATEGORIES.map((cat) => ({
    id: cat.id,
    name: cat.name,
    commands: cat.commands.map((c) => ({
      id: c.id,
      slash: '/' + c.id,
      description: c.description,
      options: (c.options || []).map((o) => ({ name: o.name, required: !!o.required, description: { en: o.description, ar: o.descriptionAr || o.description } }))
    }))
  }));
}

module.exports = { CATEGORIES, findCommand, allCommands, toDiscordDefinition, publicCatalog };
