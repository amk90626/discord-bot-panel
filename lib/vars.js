'use strict';
// المتغيرات اللي تتحط في رسايل الترحيب وردود الأوامر.
const TZ = 'Africa/Cairo';
const fmtDate = (d) => new Intl.DateTimeFormat('ar-EG', { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric' }).format(d);
const fmtTime = (d) => new Intl.DateTimeFormat('ar-EG', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);

function fill(text, map) {
  return String(text || '').replace(/\{(#?@?[A-Za-z_]+)\}/g, (all, key) => {
    const k = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(map, k) ? String(map[k]) : all;
  });
}

function base(user, member, guild) {
  const now = new Date();
  return {
    '@user': '<@' + user.id + '>',
    user: user.username || '',
    name: (member && member.displayName) || user.globalName || user.username || '',
    id: user.id,
    server: guild ? guild.name : '',
    serverid: guild ? guild.id : '',
    membercount: guild ? guild.memberCount : '',
    date: fmtDate(now),
    time: fmtTime(now)
  };
}

// عضو جديد دخل: ctx = { member, guild, channel? }
function forWelcome(member, guild, channel) {
  const m = base(member.user, member, guild);
  m.number = guild.memberCount;
  m.created = fmtDate(member.user.createdAt);
  m.channel = channel ? channel.name : '';
  m['#channel'] = channel ? '<#' + channel.id + '>' : '';
  return m;
}

// تنفيذ أمر: بيجيب العضو المستهدف والسبب والكمية من خيارات الأمر لو موجودة
function forCommand(interaction, cmdId) {
  const m = base(interaction.user, interaction.member, interaction.guild);
  const o = interaction.options;
  const ch = interaction.channel;
  m.channel = ch && ch.name ? ch.name : '';
  m['#channel'] = interaction.channelId ? '<#' + interaction.channelId + '>' : '';
  m.command = '/' + cmdId;
  m.moderator = m.name;
  m['@moderator'] = m['@user'];
  let tUser = null; let tId = '';
  try { tUser = o.getUser('user'); } catch (e) { /* none */ }
  if (tUser) tId = tUser.id; else { try { tId = o.getString('user_id') || ''; } catch (e) { /* none */ } }
  let tMember = null;
  try { tMember = o.getMember('user'); } catch (e) { /* none */ }
  m['@target'] = tId ? '<@' + tId + '>' : '';
  m.target = tUser ? ((tMember && tMember.displayName) || tUser.globalName || tUser.username) : tId;
  m.targetid = tId;
  let reason = ''; try { reason = o.getString('reason') || ''; } catch (e) { /* none */ }
  m.reason = reason || '—';
  let amount = ''; try { const a = o.getInteger('amount'); amount = a == null ? '' : a; } catch (e) { /* none */ }
  m.amount = amount;
  let minutes = ''; try { const a = o.getInteger('minutes'); minutes = a == null ? '' : a; } catch (e) { /* none */ }
  m.minutes = minutes;
  return m;
}

module.exports = { fill, forWelcome, forCommand };
