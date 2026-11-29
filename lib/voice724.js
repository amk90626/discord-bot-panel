'use strict';
// أمر /724: البوت يدخل روم صوتي ويفضل فيه 24/7 (من غير صوت).
let V = null;
try { V = require('@discordjs/voice'); } catch (e) { V = null; }
const store = require('./store');

const available = () => !!V;

function connect(client, botId, guildId, channelId, log) {
  if (!V) return false;
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return false;
  const old = V.getVoiceConnection(guildId, botId);
  if (old) { try { old.destroy(); } catch (e) { /* ignore */ } }
  const conn = V.joinVoiceChannel({ channelId, guildId, adapterCreator: guild.voiceAdapterCreator, selfDeaf: true, selfMute: false, group: botId });
  conn.on(V.VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([V.entersState(conn, V.VoiceConnectionStatus.Signalling, 5000), V.entersState(conn, V.VoiceConnectionStatus.Connecting, 5000)]);
    } catch (e) {
      try { conn.destroy(); } catch (e2) { /* ignore */ }
      const bot = store.readDb().bots.find((b) => b.id === botId);
      if (bot && bot.vc724 && bot.vc724[guildId] === channelId) setTimeout(() => { try { connect(client, botId, guildId, channelId, log); } catch (e3) { /* ignore */ } }, 5000).unref();
    }
  });
  conn.on('error', (err) => { if (log) log('warn', '724 voice error: ' + ((err && err.message) || err)); });
  return true;
}

function leave(botId, guildId) {
  if (!V) return;
  const c = V.getVoiceConnection(guildId, botId);
  if (c) { try { c.destroy(); } catch (e) { /* ignore */ } }
}

function restore(client, bot, log) {
  const map = bot.vc724 || {};
  for (const [gid, cid] of Object.entries(map)) { try { connect(client, bot.id, gid, cid, log); } catch (e) { if (log) log('warn', '724 restore failed: ' + e.message); } }
}

function leaveAll(botId) {
  if (!V) return;
  try { for (const c of V.getVoiceConnections(botId).values()) c.destroy(); } catch (e) { /* ignore */ }
}

module.exports = { available, connect, leave, restore, leaveAll };
