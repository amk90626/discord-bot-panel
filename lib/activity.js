'use strict';
// سجل نشاط الإدارة: مين عمل إيه ومتى. بيتحفظ في data/activity.json
const fs = require('fs');
const path = require('path');
const store = require('./store');

const FILE = path.join(store.DATA_DIR, 'activity.json');
const MAX = 1000;
let items = [];
try { const raw = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (Array.isArray(raw)) items = raw; } catch (e) { /* none */ }

let timer = null;
function saveSoon() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(items)); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { /* ignore */ }
  }, 500);
  timer.unref();
}

function log(actor, action, target, detail) {
  items.push({ t: Date.now(), actor: actor || '?', action, target: target || '', detail: detail || '' });
  if (items.length > MAX) items.splice(0, items.length - MAX);
  saveSoon();
}
const list = () => items.slice().reverse().slice(0, 300);

module.exports = { log, list };
