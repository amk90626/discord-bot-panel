'use strict';

const { Client, GatewayIntentBits } = require('discord.js');
const store = require('./store');
const catalog = require('./catalog');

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
  }

  status(botId) {
    const rt = this.runtime.get(botId);
    if (!rt) {
      return { status: 'stopped', error: null, tag: null, guilds: 0, startedAt: null, onlineSince: null, ping: null, lastSync: null };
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
      lastSync: rt.lastSync || null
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
    rt.lastSync = { at: Date.now(), ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
    return { applied: true, guilds: results };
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
    } catch (err) {
      rt.error = (err && err.message) || String(err);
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

    try {
      const client = new Client({ intents: [GatewayIntentBits.Guilds] });
      rt.client = client;
      client.on('interactionCreate', (interaction) => { this.handleInteraction(bot.id, rt, interaction); });
      client.on('guildCreate', () => {
        rt.guilds = client.guilds.cache.size;
        const fresh = store.readDb().bots.find((b) => b.id === bot.id);
        if (fresh) this.syncCommands(fresh).catch(() => {});
      });
      client.on('guildDelete', () => { rt.guilds = client.guilds.cache.size; });
      client.on('error', (err) => { rt.error = (err && err.message) || String(err); });
      await client.login(token);
    } catch (err) {
      rt.status = 'error';
      rt.error = describeLoginError(err);
      if (rt.client) { try { rt.client.destroy(); } catch (e) { /* ignore */ } rt.client = null; }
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
      rt.tag = client.user ? client.user.tag : null;
      rt.guilds = client.guilds.cache.size;
      const fresh = store.readDb().bots.find((b) => b.id === bot.id) || bot;
      this.syncCommands(fresh).catch(() => {});
    } else if (rt.status !== 'error') {
      rt.status = 'error';
      rt.error = 'البوت بدأ الاتصال بس لسه مش جاهز. جرّب إعادة التشغيل.';
    }
    return this.status(bot.id);
  }

  stop(botId) {
    const rt = this.runtime.get(botId);
    if (!rt) return this.status(botId);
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
