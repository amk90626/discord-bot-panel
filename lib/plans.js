'use strict';
// نظام الخطط: الحدود تُفرض من السيرفر
const PLANS = {
  free: { id: 'free', price: 0, bots: 2, rules: 5, adMin: 5, status: false, text: false },
  starter: { id: 'starter', price: 2.99, bots: 5, rules: 10, adMin: 10, status: true, text: false },
  premium: { id: 'premium', price: 5.99, bots: 11, rules: 17, adMin: 0, status: true, text: true }
};
const UNLIMITED = { id: 'owner', price: 0, bots: 100000, rules: 100000, adMin: -1, status: true, text: true };
const IDS = Object.keys(PLANS);

// u: الحساب (أو null للمالك القديم)، owner: هل هو المالك
function limitsFor(u, owner) {
  if (!u || owner) return UNLIMITED;
  if (u.plan && u.planEnd && Date.now() > u.planEnd) return PLANS.free; // انتهى الاشتراك
  return PLANS[u.plan] || PLANS.free;
}
function clampPresence(p, lim) {
  p = p || {};
  const status = lim.status && ['online', 'idle', 'dnd', 'invisible'].includes(p.status) ? p.status : 'online';
  const text = lim.text ? String(p.text || '').trim().slice(0, 128) : '';
  return { status, text };
}
module.exports = { PLANS, IDS, limitsFor, clampPresence };
