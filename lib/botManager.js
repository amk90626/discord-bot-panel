'use strict';

const { Client, GatewayIntentBits } = require('discord.js');
const store = require('./store');
const catalog = require('./catalog');
const fs = require('fs');
const path = require('path');

const LOG_PATH = path.join(store.DATA_DIR, 'logs.json');
const LOG_MAX = 200;
const AR_COOLDOWN_MS = 2000;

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
    throw new Error('مش قادر أوصل لديسكورد من السيرفر. جرّب تاني بعد شوية.');
  }
  if (res.status === 401) {
    throw new Error('التوكن غلط. خده من صفحة Bot ← Reset Token في Discord Developer Portal.');
  }
  if (res.status === 403) {
    throw new Error('ديسكورد رفض التوكن (403). اتأكد إنه توكن بوت مش توكن تطبيق تاني.');
  }
  if (res.status === 429) {
    throw new Error('ديسكورد عامل rate limit. استنى دقيقة وجرّب تاني.');
  }
  if (!res.ok) {
    throw new Error('ديسكورد رجّع خطأ (' + res.status + '). جرّب تاني.');
  }
  const data = await res.json();
  if (!data || !data.id) throw new Error('رد ديسكورد مش مفهوم. جرّب تاني.');
  if (!data.bot) throw new Error('التوكن ده مش توكن بوت. لازم يكون توكن بوت من تبويب Bot.');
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
    return 'مش قادر أوصل لديسكورد. اتأكد من اتصال السيرفر بالنت.';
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
    setInterval(() => this.flushLogs(), 5000).unref();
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
      msgIntent: !!rt.msgIntent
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

  async handleMessage(botId, message) {
    try {
      if (!message || message.author.bot || !message.guild || !message.content) return;
      const bot = store.readDb().bots.find((b) => b.id === botId);
      if (!bot || !Array.isArray(bot.autoReplies)) return;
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

  async handleInteraction(botId, rt, interaction) {
    try {
      if (!interaction || !interaction.isChatInputCommand || !interaction.isChatInputCommand()) return;
      const db = store.readDb();
      const bot = db.bots.find((b) => b.id === botId);
      if (!bot) return;
      const cmd = catalog.findCommand(interaction.commandName);
      const ar = String(interaction.locale || '').toLowerCase().startsWith('ar');
      if (!cmd || !(bot.enabledCommands || []).includes(cmd.id)) {
        return interaction.reply({ content: ar ? 'الأمر ده مش مفعّل.' : 'This command is not enabled.', ephemeral: true });
      }
      if (!interaction.guild) {
        return interaction.reply({ content: ar ? 'الأمر ده بيشتغل جوه سيرفر بس.' : 'This command only works inside a server.', ephemeral: true });
      }
      if (cmd.perm && !(interaction.memberPermissions && interaction.memberPermissions.has(cmd.perm))) {
        return interaction.reply({ content: ar ? 'معندكش صلاحية تستخدم الأمر ده.' : 'You do not have permission to use this command.', ephemeral: true });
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
      this.runtime.set(bot.id, { status: 'error', error: 'التوكن المخزّن مش مقروء. احذف البوت وضيفه تاني.', client: null, guilds: 0, startedAt: Date.now() });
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

    const wantMsg = Array.isArray(bot.autoReplies) && bot.autoReplies.length > 0;
    const attempts = wantMsg ? [true, false] : [false];
    let loginErr = null;
    this.log(bot.id, 'info', 'starting bot');
    for (const withMsg of attempts) {
      try {
        const intents = [GatewayIntentBits.Guilds];
        if (withMsg) intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
        const client = new Client({ intents });
        rt.client = client;
        rt.msgIntent = withMsg;
        client.on('interactionCreate', (interaction) => { this.handleInteraction(bot.id, rt, interaction); });
        if (withMsg) client.on('messageCreate', (message) => { this.handleMessage(bot.id, message); });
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
        if (withMsg && disallowed) {
          this.log(bot.id, 'warn', 'Message Content Intent is off in the Developer Portal; auto replies are disabled until it is turned on');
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
      const fresh = store.readDb().bots.find((b) => b.id === bot.id) || bot;
      this.syncCommands(fresh).catch(() => {});
    } else if (rt.status !== 'error') {
      rt.status = 'error';
      rt.error = 'البوت بدأ الاتصال بس لسه مش جاهز. جرّب إعادة التشغيل.';
      this.log(bot.id, 'error', 'login timed out before ready');
    }
    return this.status(bot.id);
  }

  stop(botId) {
    const rt = this.runtime.get(botId);
    if (!rt) return this.status(botId);
    this.log(botId, 'info', 'stopped');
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
