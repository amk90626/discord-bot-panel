'use strict';

const { Client, GatewayIntentBits, Partials } = require('discord.js');
const store = require('./store');

const API_BASE = (process.env.DISCORD_API_BASE || 'https://discord.com/api/v10').replace(/\/+$/, '');
const MAX_RESPONSES_PER_MINUTE = 10;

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

function matchCommand(content, commands) {
  const text = String(content || '').trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const command of commands || []) {
    if (!command || command.enabled === false) continue;
    const trigger = String(command.trigger || '').trim().toLowerCase();
    if (!trigger) continue;
    const mode = command.match || 'exact';
    if (mode === 'starts' && lower.startsWith(trigger)) return command;
    if (mode === 'contains' && lower.includes(trigger)) return command;
    if (mode === 'exact' && lower === trigger) return command;
  }
  return null;
}

function renderResponse(template, message) {
  const author = message.author || {};
  return String(template || '')
    .replaceAll('{user}', author.id ? '<@' + author.id + '>' : '')
    .replaceAll('{username}', author.username || '')
    .replaceAll('{server}', message.guild ? message.guild.name : 'الخاص')
    .replaceAll('{channel}', message.channel && message.channel.name ? '#' + message.channel.name : '')
    .replaceAll('{count}', message.guild ? String(message.guild.memberCount || '') : '');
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
      return { status: 'stopped', error: null, tag: null, guilds: 0, startedAt: null, needsMessageContent: false };
    }
    return {
      status: rt.status,
      error: rt.error || null,
      tag: rt.tag || null,
      guilds: rt.guilds || 0,
      startedAt: rt.startedAt || null,
      needsMessageContent: !!rt.needsMessageContent
    };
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
      this.runtime.set(bot.id, { status: 'error', error: 'التوكن المخزّن مش مقروء. احذف البوت وضيفه تاني.', client: null, guilds: 0, startedAt: Date.now(), needsMessageContent: false, rate: new Map() });
      return this.status(bot.id);
    }

    const rt = {
      status: 'starting',
      error: null,
      client: null,
      tag: null,
      guilds: 0,
      startedAt: Date.now(),
      needsMessageContent: false,
      rate: new Map()
    };
    this.runtime.set(bot.id, rt);

    const build = (withMessageContent) => {
      const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.DirectMessages];
      if (withMessageContent) intents.push(GatewayIntentBits.MessageContent);
      const client = new Client({ intents, partials: [Partials.Channel] });
      client.on('messageCreate', (message) => { this.handleMessage(bot.id, rt, message); });
      client.on('guildCreate', () => { rt.guilds = client.guilds.cache.size; });
      client.on('guildDelete', () => { rt.guilds = client.guilds.cache.size; });
      client.on('error', (err) => { rt.error = (err && err.message) || String(err); });
      return client;
    };

    try {
      rt.client = build(true);
      await rt.client.login(token);
    } catch (err) {
      if (rt.client) { try { rt.client.destroy(); } catch (e) { /* ignore */ } rt.client = null; }
      const disallowed = (err && err.code === 'DisallowedIntents') || /disallowed intents/i.test((err && err.message) || '');
      if (disallowed) {
        rt.needsMessageContent = true;
        try {
          rt.client = build(false);
          await rt.client.login(token);
        } catch (err2) {
          rt.status = 'error';
          rt.error = describeLoginError(err2);
          if (rt.client) { try { rt.client.destroy(); } catch (e) { /* ignore */ } rt.client = null; }
          return this.status(bot.id);
        }
      } else {
        rt.status = 'error';
        rt.error = describeLoginError(err);
        return this.status(bot.id);
      }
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
      rt.tag = client.user ? client.user.tag : null;
      rt.guilds = client.guilds.cache.size;
    } else if (rt.status !== 'error') {
      rt.status = 'error';
      rt.error = 'البوت بدأ الاتصال بس لسه مش جاهز. جرّب إعادة التشغيل.';
    }
    return this.status(bot.id);
  }

  async handleMessage(botId, rt, message) {
    try {
      if (!message || !message.author || message.author.bot) return;
      const db = store.readDb();
      const bot = db.bots.find((b) => b.id === botId);
      if (!bot) return;
      const command = matchCommand(message.content, bot.commands || []);
      if (!command) return;

      const now = Date.now();
      const key = message.channelId || 'unknown';
      const hits = (rt.rate.get(key) || []).filter((t) => now - t < 60000);
      if (hits.length >= MAX_RESPONSES_PER_MINUTE) return;
      hits.push(now);
      rt.rate.set(key, hits);

      const text = renderResponse(command.response, message);
      if (!message.channel || typeof message.channel.send !== 'function') return;
      await message.channel.send({ content: text, allowedMentions: { parse: ['users'], repliedUser: false } });
    } catch (err) {
      rt.error = (err && err.message) || String(err);
    }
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

module.exports = { BotManager, validateToken, matchCommand, renderResponse, describeLoginError };
