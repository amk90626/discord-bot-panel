'use strict';

// كتالوج الأوامر. عشان تضيف أمر جديد: ضيفه في قائمة commands جوه الفئة المناسبة (أو اعمل فئة جديدة).
// كل أمر: id (اسم السلاش)، وصف عربي/إنجليزي، options، وperm (الصلاحية المطلوبة)، وrun(interaction, t).

const { PermissionFlagsBits } = require('discord.js');

const OPT = { STRING: 3, INTEGER: 4, USER: 6 };

function isAr(interaction) {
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
        return i.reply({ content: pick(i, 'مقدرش أحظر العضو ده (رتبته أعلى مني أو مساوية).', 'I cannot ban this member (their role is higher than or equal to mine).'), ephemeral: true });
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
      if (!member) return i.reply({ content: pick(i, 'العضو مش موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.kickable) {
        return i.reply({ content: pick(i, 'مقدرش أطرد العضو ده (رتبته أعلى مني أو مساوية).', 'I cannot kick this member (their role is higher than or equal to mine).'), ephemeral: true });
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
      if (!member) return i.reply({ content: pick(i, 'العضو مش موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.moderatable) {
        return i.reply({ content: pick(i, 'مقدرش أكتم العضو ده (رتبته أعلى مني أو مساوية).', 'I cannot mute this member (their role is higher than or equal to mine).'), ephemeral: true });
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
      if (!member) return i.reply({ content: pick(i, 'العضو مش موجود في السيرفر.', 'That user is not in this server.'), ephemeral: true });
      if (!member.moderatable) {
        return i.reply({ content: pick(i, 'مقدرش أعدّل العضو ده.', 'I cannot modify this member.'), ephemeral: true });
      }
      await member.timeout(null, i.user.tag);
      return i.reply(pick(i, '🔊 اتفك الكتم عن ' + user.tag, '🔊 Unmuted ' + user.tag));
    }
  }
];

const CATEGORIES = [
  {
    id: 'admin',
    name: { ar: 'أوامر إدارية', en: 'Admin commands' },
    commands: adminCommands
  }
];

function allCommands() {
  const out = [];
  for (const cat of CATEGORIES) for (const cmd of cat.commands) out.push(cmd);
  return out;
}

function findCommand(id) {
  return allCommands().find((c) => c.id === id) || null;
}

// تعريف السلاش كوماند اللي بيتبعت لديسكورد (صيغة discord.js)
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
