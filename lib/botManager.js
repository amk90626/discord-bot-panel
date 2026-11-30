'use strict';

const { Client, GatewayIntentBits, AttachmentBuilder, Partials, ActivityType } = require('discord.js');
const xp = require('./xp');
const logsMod = require('./logs');
const voice724 = require('./voice724');
const protect = require('./protect');
const tickets = require('./tickets');
const botwatch = require('./botwatch');
const vars = require('./vars');
const welcomeimg = require('./welcomeimg');
const store = require('./store');
const catalog = require('./catalog');
const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(store.DATA_DIR, 'logs.json');
const LOG_MAX = 200;
const AR_COOLDOWN_MS = 2000;
const STATS_PATH = path.join(store.DATA_DIR, 'stats.json');
const STATS_MAX_USERS = 3000;
const TIMEOUT_MS = 12 * 60 * 60 * 1000;

function normText(str) {
  return String(str || '').normalize('NFKC').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064A').replace(/\s+/g, ' ');
}

function filterMatches(filter, content) {
  const word = normText(filter.word).trim();
  if (!word) return false;
  const text = normText(content);
  const re = new RegExp('(^|[^\\p{L}\\p{N}_])' + escapeRegex(word) + '(?=$|[^\\p{L}\\p{N}_])', 'u');
  return re.test(text);
}
const PENALTY_RANK = { none: 0, timeout: 1, ban: 2 };

function escapeRegex(str) { return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function ruleMatches(rule, content) {
  const trigger = String(rule.trigger || '').trim();
  if (!trigger) return false;
  const text = String(content || '').trim();
  if (rule.match === 'word') {
    const re = new RegExp('(^|[^\\p{L}\\p{N}_])' + escapeRegex(trigger) + '(?=$|[^\\p{L}\\p{N}_])', 'iu');
    return re.test(text);
  }
  return text.toLowerCase() === trigger.toLowerCase();
}

const API_BASE = (process.env.DISCORD_API_BASE || 'https://discord.com/api/v10').replace(/\/+$/, '');

async function validateToken(token) {
  let res;
  try {
    res = await fetch(API_BASE + '/users/@me', {
      headers: { Authorization: 'Bot ' + token, 'User-Agent': 'DiscordBotPanel/1.0' }
    });
  } catch (err) {
    throw new Error('لا أستطيع الوصول إلى ديسكورد من السيرفر. حاول مرة أخرى بعد قليل.');
  }
  if (res.status === 401) {
    throw new Error('التوكن غلط. خده من صفحة Bot ← Reset Token في Discord Developer Portal.');
  }
  if (res.status === 403) {
    throw new Error('رفض ديسكورد التوكن (403). تأكد أنه توكن بوت وليس توكن تطبيق آخر.');
  }
  if (res.status === 429) {
    throw new Error('ديسكورد يطبّق حداً للطلبات (rate limit). انتظر دقيقة ثم حاول مرة أخرى.');
  }
  if (!res.ok) {
    throw new Error('أعاد ديسكورد خطأ (' + res.status + ')، حاول مرة أخرى.');
  }
  const data = await res.json();
  if (!data || !data.id) throw new Error('رد ديسكورد غير مفهوم. حاول مرة أخرى.');
  if (!data.bot) throw new Error('هذا التوكن ليس توكن بوت. يجب أن يكون توكن بوت من تبويب Bot.');
  return data;
}

function describeLoginError(err) {
  const msg = (err && err.message) || String(err);
  const code = err && err.code;
  if (code === 'TokenInvalid' || /invalid token/i.test(msg)) return 'التوكن غير صحيح.';
  if (code === 'DisallowedIntents' || /disallowed intents/i.test(msg)) {
    return 'محتاج تفعّل Message Content Intent من Discord Developer Portal ← Bot ← Privileged Gateway Intents.';
  }
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed/i.test(msg)) {
    return 'لا أستطيع الوصول إلى ديسكورد. تأكد من اتصال السيرفر بالإنترنت.';
  }
  return 'مقدرتش أشغّل البوت: ' + msg;
}

class BotManager {
  constructor() {
    this.runtime = new Map();
    this.logs = {};
    this.cooldowns = new Map();
    this.logsDirty = false;
    try {
      const raw = JSON.parse(fs.readFileSync(LOG_PATH, 'utf8'));
      if (raw && typeof raw === 'object') this.logs = raw;
    } catch (err) { /* no logs yet */ }
    this.stats = {};
    this.statsDirty = false;
    try {
      const rawS = JSON.parse(fs.readFileSync(STATS_PATH, 'utf8'));
      if (rawS && typeof rawS === 'object') this.stats = rawS;
    } catch (err) { /* no stats yet */ }
    setInterval(() => { this.flushLogs(); this.flushStats(); }, 5000).unref();
  }

  flushStats() {
    if (!this.statsDirty) return;
    this.statsDirty = false;
    try { fs.writeFileSync(STATS_PATH + '.tmp', JSON.stringify(this.stats)); fs.renameSync(STATS_PATH + '.tmp', STATS_PATH); } catch (err) { /* ignore */ }
  }

  countMessage(botId, message) {
    const b = this.stats[botId] || (this.stats[botId] = { since: Date.now(), guilds: {} });
    const g = b.guilds[message.guild.id] || (b.guilds[message.guild.id] = {});
    const uid = message.author.id;
    const name = (message.member && message.member.displayName) || message.author.globalName || message.author.username || uid;
    if (!g[uid]) {
      if (Object.keys(g).length >= STATS_MAX_USERS) return;
      g[uid] = { n: 0, name };
    }
    g[uid].n += 1;
    g[uid].name = String(name).slice(0, 60);
    this.statsDirty = true;
  }

  getStats(botId, guildId) {
    const b = this.stats[botId];
    const g = b && b.guilds && b.guilds[guildId];
    const top = g ? Object.entries(g).map(([id, v]) => ({ id, name: v.name, n: v.n })).sort((x, y) => y.n - x.n).slice(0, 10) : [];
    return { since: b ? b.since : null, top };
  }

  guildList(botId) {
    const rt = this.runtime.get(botId);
    if (!rt || !rt.client || !rt.client.isReady()) return [];
    return Array.from(rt.client.guilds.cache.values()).map((g) => ({
      id: g.id, name: g.name, memberCount: g.memberCount || 0,
      iconUrl: g.icon ? 'https://cdn.discordapp.com/icons/' + g.id + '/' + g.icon + '.png?size=64' : null
    }));
  }

  flushLogs() {
    if (!this.logsDirty) return;
    this.logsDirty = false;
    try { fs.writeFileSync(LOG_PATH + '.tmp', JSON.stringify(this.logs)); fs.renameSync(LOG_PATH + '.tmp', LOG_PATH); } catch (err) { /* ignore */ }
  }

  log(botId, level, msg) {
    const list = this.logs[botId] || (this.logs[botId] = []);
    list.push({ ts: Date.now(), level, msg: String(msg).slice(0, 400) });
    if (list.length > LOG_MAX) list.splice(0, list.length - LOG_MAX);
    this.logsDirty = true;
  }

  getLogs(botId) {
    return (this.logs[botId] || []).slice().reverse();
  }

  clearLogs(botId) {
    this.logs[botId] = [];
    this.logsDirty = true;
  }

  status(botId) {
    const rt = this.runtime.get(botId);
    if (!rt) {
      return { status: 'stopped', error: null, tag: null, guilds: 0, startedAt: null, onlineSince: null, ping: null, lastSync: null, msgIntent: false };
    }
    let ping = null;
    if (rt.client && rt.status === 'online' && rt.client.ws && Number.isFinite(rt.client.ws.ping) && rt.client.ws.ping >= 0) {
      ping = Math.round(rt.client.ws.ping);
    }
    return {
      status: rt.status,
      error: rt.error || null,
      tag: rt.tag || null,
      guilds: rt.guilds || 0,
      startedAt: rt.startedAt || null,
      onlineSince: rt.onlineSince || null,
      ping,
      lastSync: rt.lastSync || null,
      msgIntent: !!rt.msgIntent,
      memIntent: !!rt.memIntent
    };
  }

  // يسجّل الأوامر المفعّلة للبوت في كل سيرفر هو فيه
  async syncCommands(bot) {
    const rt = this.runtime.get(bot.id);
    const enabled = (bot.enabledCommands || []).map((id) => catalog.findCommand(id)).filter(Boolean);
    if (!rt || !rt.client || rt.status !== 'online') {
      return { applied: false, reason: 'offline', guilds: [] };
    }
    const defs = enabled.map(catalog.toDiscordDefinition);
    const results = [];
    for (const guild of rt.client.guilds.cache.values()) {
      try {
        await guild.commands.set(defs);
        results.push({ id: guild.id, name: guild.name, ok: true });
      } catch (err) {
        const missing = err && (err.code === 50001 || err.status === 403);
        results.push({
          id: guild.id,
          name: guild.name,
          ok: false,
          error: missing ? 'missing_scope' : ((err && err.message) || 'error')
        });
      }
    }
    for (const r of results) { if (!r.ok) this.log(bot.id, 'error', 'sync commands failed in ' + r.name + ': ' + r.error); }
    this.log(bot.id, 'info', 'commands synced: ' + results.filter((r) => r.ok).length + ' ok, ' + results.filter((r) => !r.ok).length + ' failed');
    rt.lastSync = { at: Date.now(), ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
    return { applied: true, guilds: results };
  }

  applyPresence(botId, botArg) {
    try {
      const rt = this.runtime.get(botId);
      if (!rt || !rt.client || !rt.client.user || !rt.client.isReady()) return false;
      const bot = botArg || store.readDb().bots.find((b) => b.id === botId);
      const cp = this.presenceFor ? this.presenceFor(bot) : (bot && bot.presence) || {};
      const status = ['online', 'idle', 'dnd', 'invisible'].includes(cp.status) ? cp.status : 'online';
      const text = String(cp.text || '').trim().slice(0, 128);
      rt.client.user.setPresence({ status, activities: text ? [{ name: 'Custom Status', type: ActivityType.Custom, state: text }] : [] });
      return true;
    } catch (e) { return false; }
  }

  async handleMemberAdd(botId, member) {
    try {
      if (!member || !member.guild || member.user.bot) return;
      const bot = store.readDb().bots.find((b) => b.id === botId);
      const w = bot && bot.welcome;
      if (!w) return;
      const guild = member.guild;
      let file = null;
      if ((w.enabled || w.dmEnabled) && w.image && welcomeimg.available() && w.enabled) {
        try {
          const buf = await welcomeimg.makeWelcomeImage({ username: member.displayName || member.user.username, avatarUrl: member.user.displayAvatarURL({ extension: 'png', size: 256 }), memberCount: guild.memberCount, guildName: guild.name, title: 'WELCOME' });
          if (buf) file = new AttachmentBuilder(buf, { name: 'welcome.png' });
        } catch (e) { this.log(botId, 'warn', 'welcome image failed: ' + ((e && e.message) || e)); }
      }
      if (w.enabled && Array.isArray(w.channels)) {
        for (const cid of w.channels) {
          const ch = guild.channels.cache.get(cid);
          if (!ch || !ch.isTextBased || !ch.isTextBased()) continue;
          const me = guild.members.me;
          const perms = me && ch.permissionsFor(me);
          if (!perms || !perms.has('SendMessages')) { this.log(botId, 'warn', 'welcome skipped: no Send Messages permission in #' + ch.name); continue; }
          try {
            let content;
            if (w.mode === 'mention') content = '<@' + member.id + '>';
            else {
              content = vars.fill(w.message || '', vars.forWelcome(member, guild, ch));
              if (!/\{@user\}/i.test(w.message || '')) content = '<@' + member.id + '> ' + content;
            }
            const payload = { content: content.slice(0, 2000), allowedMentions: { users: [member.id] } };
            if (file) payload.files = [file];
            const sent = await ch.send(payload);
            if (w.mode === 'mention') {
              const secs = Math.min(300, Math.max(3, parseInt(w.deleteAfter, 10) || 10));
              setTimeout(() => { sent.delete().catch(() => {}); }, secs * 1000).unref();
            }
          } catch (err) { this.log(botId, 'warn', 'welcome failed in #' + ch.name + ': ' + ((err && err.message) || err)); }
        }
      }
      if (w.dmEnabled && String(w.dmText || '').trim()) {
        try {
          let text = vars.fill(w.dmText, vars.forWelcome(member, guild, null));
          if (w.dmMention && !/\{@user\}/i.test(w.dmText)) text = '<@' + member.id + '> ' + text;
          await member.send({ content: text.slice(0, 2000) });
          botwatch.note(botId, bot.globalName || bot.username, 'dm', guild.id, guild.name, { target: member.user.tag + ' (' + member.id + ')' });
        } catch (err) { this.log(botId, 'warn', 'welcome DM failed (the member may have DMs closed)'); }
      }
      this.log(botId, 'info', 'welcomed ' + member.user.tag + ' in ' + guild.name);
    } catch (err) {
      this.log(botId, 'error', 'welcome error: ' + ((err && err.message) || err));
    }
  }

  async handleMessage(botId, message) {
    try {
      if (!message || !message.author || message.author.bot || !message.guild) return;
      this.countMessage(botId, message);
      const bot = store.readDb().bots.find((b) => b.id === botId);
      if (!bot) return;
      if ((bot.enabledCommands || []).includes('top')) xp.addText(botId, message.guild.id, message.author.id);
      if (await protect.onMessage(this, bot, message)) return;
      if (!message.content) return;
      if (Array.isArray(bot.filters) && bot.filters.length) {
        const hit = await this.applyFilters(bot, message);
        if (hit) return;
      }
      if (!Array.isArray(bot.autoReplies)) return;
      const rule = bot.autoReplies.find((r) => ruleMatches(r, message.content));
      if (!rule) return;
      const replies = (rule.replies || []).filter((r) => String(r).trim());
      if (!replies.length) return;
      const key = botId + ':' + message.channel.id + ':' + rule.id;
      const now = Date.now();
      if (now - (this.cooldowns.get(key) || 0) < AR_COOLDOWN_MS) return;
      this.cooldowns.set(key, now);
      if (this.cooldowns.size > 2000) this.cooldowns.clear();
      const me = message.guild.members.me;
      const perms = me && message.channel.permissionsFor(me);
      if (!perms || !perms.has('SendMessages')) {
        this.log(botId, 'warn', 'auto reply skipped: no Send Messages permission in #' + (message.channel.name || message.channel.id));
        return;
      }
      const list = replies.length > 1 && rule.multi !== 'all' ? [replies[Math.floor(Math.random() * replies.length)]] : replies;
      for (const text of list) {
        if (rule.asReply) {
          await message.reply({ content: String(text).slice(0, 2000), allowedMentions: { parse: [], repliedUser: !!rule.mention } });
        } else {
          await message.channel.send({ content: String(text).slice(0, 2000), allowedMentions: { parse: [] } });
        }
      }
      this.log(botId, 'info', 'auto reply sent in ' + message.guild.name);
    } catch (err) {
      this.log(botId, 'error', 'auto reply failed: ' + ((err && err.message) || err));
    }
  }

  async applyFilters(bot, message) {
    const hits = bot.filters.filter((f) => filterMatches(f, message.content));
    if (!hits.length) return false;
    hits.sort((a, b) => (PENALTY_RANK[b.penalty] || 0) - (PENALTY_RANK[a.penalty] || 0));
    const penalty = hits[0].penalty;
    const where = message.guild.name + ' / #' + (message.channel.name || message.channel.id);
    try {
      await message.delete();
    } catch (err) {
      this.log(bot.id, 'warn', 'filter: could not delete the message in ' + where + ' (needs Manage Messages permission): ' + ((err && err.message) || err));
    }
    const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
    if (penalty === 'timeout') {
      try {
        if (!member) throw new Error('member not found');
        await member.timeout(TIMEOUT_MS, 'Word filter');
        this.log(bot.id, 'info', 'filter: timeout 12h for ' + message.author.tag + ' in ' + message.guild.name);
      } catch (err) {
        this.log(bot.id, 'warn', 'filter: could not timeout ' + message.author.tag + ' (needs Moderate Members and a role above the member): ' + ((err && err.message) || err));
      }
    } else if (penalty === 'ban') {
      try {
        await message.guild.members.ban(message.author.id, { reason: 'Word filter' });
        this.log(bot.id, 'info', 'filter: banned ' + message.author.tag + ' in ' + message.guild.name);
      } catch (err) {
        this.log(bot.id, 'warn', 'filter: could not ban ' + message.author.tag + ' (needs Ban Members and a role above the member): ' + ((err && err.message) || err));
      }
    } else {
      this.log(bot.id, 'info', 'filter: deleted a message in ' + where);
    }
    return true;
  }

  async handleInteraction(botId, rt, interaction) {
    try {
      if (interaction && interaction.customId && String(interaction.customId).indexOf('log:') === 0 && !(interaction.isChatInputCommand && interaction.isChatInputCommand())) { return await logsMod.handleComponent(interaction, botId); }
      if (interaction && interaction.customId && String(interaction.customId).indexOf('tk:') === 0 && !(interaction.isChatInputCommand && interaction.isChatInputCommand())) { return await tickets.handleComponent(interaction, botId); }
      if (!interaction || !interaction.isChatInputCommand || !interaction.isChatInputCommand()) return;
      const db = store.readDb();
      const bot = db.bots.find((b) => b.id === botId);
      if (!bot) return;
      const cmd = catalog.findCommand(interaction.commandName);
      interaction.botLang = bot.lang || null; interaction.botId = botId;
      const ar = bot.lang ? bot.lang === 'ar' : String(interaction.locale || '').toLowerCase().startsWith('ar');
      if (!cmd || !(bot.enabledCommands || []).includes(cmd.id)) {
        return interaction.reply({ content: ar ? 'هذا الأمر غير مفعّل.' : 'This command is not enabled.', ephemeral: true });
      }
      if (!interaction.guild) {
        return interaction.reply({ content: ar ? 'يعمل هذا الأمر داخل السيرفر فقط.' : 'This command only works inside a server.', ephemeral: true });
      }
      if (cmd.perm && !(interaction.memberPermissions && interaction.memberPermissions.has(cmd.perm))) {
        return interaction.reply({ content: ar ? 'ليست لديك صلاحية استخدام هذا الأمر.' : 'You do not have permission to use this command.', ephemeral: true });
      }
      const custom = bot.customReplies && String(bot.customReplies[cmd.id] || '').trim();
      if (custom && cmd.id !== 'log') {
        const vm = vars.forCommand(interaction, cmd.id);
        const text = vars.fill(custom, vm);
        const mentionIds = [interaction.user.id]; if (vm.targetid && /^\d+$/.test(String(vm.targetid))) mentionIds.push(String(vm.targetid));
        let used = false;
        for (const fn of ['reply', 'editReply', 'followUp']) {
          const orig = interaction[fn] && interaction[fn].bind(interaction);
          if (!orig) continue;
          interaction[fn] = (payload) => {
            if (used) return orig(payload);
            used = true;
            const base = typeof payload === 'object' && payload ? payload : {};
            return orig({ content: text.slice(0, 2000), embeds: [], components: [], ephemeral: base.ephemeral, allowedMentions: { users: mentionIds } });
          };
        }
      }
      {
        const vm = vars.forCommand(interaction, cmd.id);
        const bn = bot.globalName || bot.username;
        const ev = { guild: interaction.guild.name, guildId: interaction.guild.id, channel: interaction.channel && interaction.channel.name, actor: interaction.user.tag + ' (' + interaction.user.id + ')', command: '/' + cmd.id, target: vm.targetid ? ((vm.target && vm.target !== vm.targetid ? vm.target + ' ' : '') + '(' + vm.targetid + ')') : '', reason: vm.reason !== '—' ? vm.reason : '', amount: vm.amount !== '' ? vm.amount : (vm.minutes !== '' ? vm.minutes + 'm' : '') };
        botwatch.record(botId, bn, 'command', ev);
        if (cmd.id === 'ban' || cmd.id === 'kick') botwatch.note(botId, bn, cmd.id, interaction.guild.id, interaction.guild.name, ev);
      }
      await cmd.run(interaction);
      this.log(botId, 'info', '/' + cmd.id + ' by ' + interaction.user.tag + ' in ' + interaction.guild.name);
    } catch (err) {
      rt.error = (err && err.message) || String(err);
      this.log(botId, 'error', 'command ' + ((interaction && interaction.commandName) || '?') + ': ' + rt.error);
      try {
        const ar = String((interaction && interaction.locale) || '').toLowerCase().startsWith('ar');
        const content = (ar ? 'حصل خطأ وأنا بنفّذ الأمر: ' : 'Something went wrong: ') + ((err && err.message) || '');
        if (interaction.replied || interaction.deferred) await interaction.followUp({ content, ephemeral: true });
        else await interaction.reply({ content, ephemeral: true });
      } catch (e) { /* ignore */ }
    }
  }

  async start(bot) {
    const current = this.runtime.get(bot.id);
    if (current && (current.status === 'online' || current.status === 'starting')) {
      return this.status(bot.id);
    }
    if (current && current.client) {
      try { current.client.destroy(); } catch (err) { /* ignore */ }
    }

    let token;
    try {
      token = store.decrypt(bot.tokenEnc);
    } catch (err) {
      this.runtime.set(bot.id, { status: 'error', error: 'التوكن المخزّن غير مقروء. احذف البوت وأضفه مرة أخرى.', client: null, guilds: 0, startedAt: Date.now() });
      return this.status(bot.id);
    }

    const rt = {
      status: 'starting',
      error: null,
      client: null,
      tag: null,
      guilds: 0,
      startedAt: Date.now(),
      onlineSince: null,
      lastSync: null
    };
    this.runtime.set(bot.id, rt);

    const wantMsg = (Array.isArray(bot.autoReplies) && bot.autoReplies.length > 0) || (Array.isArray(bot.filters) && bot.filters.length > 0) || logsMod.wantsMessages(bot) || protect.wantsMessages(bot);
    const w0 = bot.welcome || {};
    const wantMem = !!(w0.enabled || w0.dmEnabled) || logsMod.wantsMembers(bot) || protect.wantsMembers(bot);
    const attempts = [];
    for (const m of (wantMsg ? [true, false] : [false])) for (const g of (wantMem ? [true, false] : [false])) attempts.push({ msg: m, mem: g });
    let loginErr = null;
    this.log(bot.id, 'info', 'starting bot');
    for (const att of attempts) {
      const withMsg = att.msg, withMem = att.mem;
      try {
        const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildInvites, GatewayIntentBits.GuildExpressions];
        if (withMsg) intents.push(GatewayIntentBits.MessageContent);
        if (withMem) intents.push(GatewayIntentBits.GuildMembers);
        const client = new Client({ intents, partials: [Partials.Message, Partials.Channel, Partials.GuildMember] });
        rt.client = client;
        rt.msgIntent = withMsg;
        rt.memIntent = withMem;
        client.on('interactionCreate', (interaction) => { this.handleInteraction(bot.id, rt, interaction); });
        client.on('messageCreate', (message) => {
          try { if (client.user && message.author && message.author.id === client.user.id && message.guild) botwatch.note(bot.id, bot.globalName || bot.username, 'message', message.guild.id, message.guild.name, { channel: message.channel && message.channel.name, t: Date.now() }); } catch (e) { /* ignore */ }
          this.handleMessage(bot.id, message);
        });
        try { logsMod.attach(client, bot.id); } catch (e) { this.log(bot.id, 'warn', 'log attach failed: ' + e.message); }
        client.on('guildMemberAdd', (member) => { this.handleMemberAdd(bot.id, member); protect.onMemberAdd(this, bot.id, member, client); });
        client.on('protectChanged', () => {
          const fb = store.readDb().bots.find((b) => b.id === bot.id); if (!fb) return;
          if ((protect.wantsMembers(fb) && !rt.memIntent) || (protect.wantsMessages(fb) && !rt.msgIntent)) setTimeout(() => { this.restart(fb).catch(() => {}); }, 2500);
        });
        client.on('guildCreate', (g) => {
          rt.guilds = client.guilds.cache.size;
          this.log(bot.id, 'info', 'joined server ' + g.name);
          const fresh = store.readDb().bots.find((b) => b.id === bot.id);
          if (fresh) this.syncCommands(fresh).catch(() => {});
        });
        client.on('guildDelete', (g) => { rt.guilds = client.guilds.cache.size; this.log(bot.id, 'info', 'removed from server ' + ((g && g.name) || '')); });
        client.on('error', (err) => { rt.error = (err && err.message) || String(err); this.log(bot.id, 'error', rt.error); });
        client.on('warn', (m) => { this.log(bot.id, 'warn', m); });
        client.on('shardDisconnect', (ev, id) => { this.log(bot.id, 'warn', 'disconnected (code ' + (ev && ev.code) + ')'); });
        client.on('shardReconnecting', () => { this.log(bot.id, 'warn', 'reconnecting'); });
        client.on('shardResume', () => { this.log(bot.id, 'info', 'connection resumed'); });
        await client.login(token);
        loginErr = null;
        break;
      } catch (err) {
        loginErr = err;
        if (rt.client) { try { rt.client.destroy(); } catch (e) { /* ignore */ } rt.client = null; }
        const disallowed = err && (err.code === 'DisallowedIntents' || /disallowed intents/i.test(err.message || ''));
        if (disallowed && (withMsg || withMem)) {
          if (withMsg) this.log(bot.id, 'warn', 'Message Content Intent is off in the Developer Portal; auto replies and the word filter are disabled until it is turned on');
          if (withMem) this.log(bot.id, 'warn', 'Server Members Intent is off in the Developer Portal; the welcome feature is disabled until it is turned on');
          continue;
        }
        break;
      }
    }
    if (loginErr) {
      rt.status = 'error';
      rt.error = describeLoginError(loginErr);
      this.log(bot.id, 'error', rt.error);
      return this.status(bot.id);
    }

    const client = rt.client;
    if (client && !client.isReady()) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => { if (!settled) { settled = true; resolve(); } };
        client.once('ready', done);
        client.once('error', done);
        setTimeout(done, 20000);
      });
    }

    if (client && client.isReady()) {
      rt.status = 'online';
      rt.error = null;
      rt.onlineSince = Date.now();
      this.log(bot.id, 'info', 'online as ' + (client.user ? client.user.tag : '?') + ' in ' + client.guilds.cache.size + ' server(s)');
      rt.tag = client.user ? client.user.tag : null;
      rt.guilds = client.guilds.cache.size;
      try {
        const dbm = store.readDb();
        const bm = dbm.bots.find((b) => b.id === bot.id);
        if (bm && client.guilds.cache.size === 1 && !bm.mainGuildId) { bm.mainGuildId = client.guilds.cache.first().id; store.writeDb(dbm); }
      } catch (e) { /* ignore */ }
      const fresh = store.readDb().bots.find((b) => b.id === bot.id) || bot;
      this.syncCommands(fresh).catch(() => {});
      this.applyPresence(bot.id, fresh);
      try { voice724.restore(client, fresh, (lv, m) => this.log(bot.id, lv || 'info', m)); } catch (e) { /* ignore */ }
      rt.xpTimer = setInterval(() => { try { xp.voiceTick(bot.id, client); } catch (e) { /* ignore */ } }, 60000);
      if (rt.xpTimer.unref) rt.xpTimer.unref();
    } else if (rt.status !== 'error') {
      rt.status = 'error';
      rt.error = 'بدأ البوت الاتصال لكنه ليس جاهزاً بعد. جرّب إعادة التشغيل.';
      this.log(bot.id, 'error', 'login timed out before ready');
    }
    return this.status(bot.id);
  }

  stop(botId) {
    const rt = this.runtime.get(botId);
    if (!rt) return this.status(botId);
    this.log(botId, 'info', 'stopped');
    this.flushStats();
    if (rt.xpTimer) clearInterval(rt.xpTimer);
    try { voice724.leaveAll(botId); } catch (e) { /* ignore */ }
    if (rt.client) {
      try { rt.client.destroy(); } catch (err) { /* ignore */ }
    }
    this.runtime.delete(botId);
    return this.status(botId);
  }

  async restart(bot) {
    this.stop(bot.id);
    return this.start(bot);
  }

  remove(botId) {
    this.stop(botId);
    this.runtime.delete(botId);
  }

  stopAll() {
    for (const id of Array.from(this.runtime.keys())) this.stop(id);
  }
}

module.exports = { BotManager, validateToken, describeLoginError };
