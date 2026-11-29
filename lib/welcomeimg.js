'use strict';
// صورة ترحيب بشكل ProBot. لو مكتبة الرسم مش متاحة بنكمل من غير صورة.
const path = require('path');

let canvasLib = null;
try {
  canvasLib = require('@napi-rs/canvas');
  try { canvasLib.GlobalFonts.registerFromPath(path.join(__dirname, '..', 'assets', 'Cairo.ttf'), 'PanelFont'); } catch (e) { /* font optional */ }
} catch (e) { canvasLib = null; }

const available = () => !!canvasLib;
const FONT = 'PanelFont, Arial, sans-serif';

function fit(ctx, text, maxW, size, weight) {
  let s = size;
  ctx.font = weight + ' ' + s + 'px ' + FONT;
  while (ctx.measureText(text).width > maxW && s > 16) { s -= 2; ctx.font = weight + ' ' + s + 'px ' + FONT; }
}

// opts: { username, avatarUrl, memberCount, guildName, title }
async function makeWelcomeImage(opts) {
  if (!canvasLib) return null;
  const { createCanvas, loadImage } = canvasLib;
  const W = 900, H = 320;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1b1f4a'); bg.addColorStop(0.55, '#3b2f8f'); bg.addColorStop(1, '#13715f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath(); ctx.arc(780, 40, 150, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(120, 300, 120, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(ctx, 24, 24, W - 48, H - 48, 28); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
  roundRect(ctx, 24, 24, W - 48, H - 48, 28); ctx.stroke();

  // avatar
  const cx = 170, cy = H / 2, r = 90;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r + 8, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
  let drawn = false;
  if (opts.avatarUrl) {
    try {
      const res = await fetch(opts.avatarUrl);
      if (res.ok) { const img = await loadImage(Buffer.from(await res.arrayBuffer())); ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); drawn = true; }
    } catch (e) { /* fallback below */ }
  }
  if (!drawn) { ctx.fillStyle = '#5865f2'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2); }
  ctx.restore();

  const tx = 300, maxW = W - tx - 60;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffd88a'; fit(ctx, opts.title || 'WELCOME', maxW, 54, '800');
  ctx.fillText(opts.title || 'WELCOME', tx, 128);
  ctx.fillStyle = '#ffffff'; fit(ctx, String(opts.username || ''), maxW, 46, '700');
  ctx.fillText(String(opts.username || ''), tx, 188);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  const sub = (opts.guildName ? String(opts.guildName) : '') + (opts.memberCount ? '  •  Member #' + opts.memberCount : '');
  fit(ctx, sub, maxW, 26, '500'); ctx.fillText(sub, tx, 236);
  return canvas.toBuffer('image/png');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

module.exports = { available, makeWelcomeImage };
