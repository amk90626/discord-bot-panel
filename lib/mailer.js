'use strict';
// إرسال إيميل عبر Gmail SMTP (TLS على 465) من غير مكتبات خارجية.
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const store = require('./store');

const FROM = 'studionakhlaofficial@gmail.com';
const INTAKE = path.join(store.DATA_DIR, 'mail-pass.txt');
const SAVED = path.join(store.DATA_DIR, 'mail.json');

function consumeIntake() {
  try {
    if (!fs.existsSync(INTAKE)) return;
    const v = fs.readFileSync(INTAKE, 'utf8').replace(/\s+/g, '');
    fs.unlinkSync(INTAKE);
    if (v.length >= 8) {
      fs.writeFileSync(SAVED, JSON.stringify({ user: FROM, passEnc: store.encrypt(v) }), { mode: 0o600 });
      console.log('[mail] تم حفظ كلمة سر البريد');
    }
  } catch (e) { /* ignore */ }
}
consumeIntake();
setInterval(consumeIntake, 4000).unref();

function getPass() {
  try { return store.decrypt(JSON.parse(fs.readFileSync(SAVED, 'utf8')).passEnc); } catch (e) { return null; }
}
function configured() { return !!getPass(); }

function b64(s) { return Buffer.from(String(s), 'utf8').toString('base64'); }
function encHeader(s) { return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?='; }

function send(to, subject, text) {
  const pass = getPass();
  if (!pass) return Promise.reject(new Error('mail_not_configured'));
  if (/[\r\n<>]/.test(to)) return Promise.reject(new Error('bad_recipient'));
  return new Promise((resolve, reject) => {
    let buf = '';
    let step = 0;
    let done = false;
    const finish = (err) => { if (done) return; done = true; try { sock.destroy(); } catch (e) { /* ignore */ } err ? reject(err) : resolve(); };
    const sock = tls.connect({ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com' });
    sock.setTimeout(20000, () => finish(new Error('smtp_timeout')));
    sock.on('error', (e) => finish(e));
    const msg = [
      'From: Studio Nakhla <' + FROM + '>', 'To: <' + to + '>', 'Subject: ' + encHeader(subject),
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
      b64(text).replace(/(.{76})/g, '$1\r\n'), ''
    ].join('\r\n');
    const steps = [
      [220, 'EHLO panel.local'],
      [250, 'AUTH LOGIN'],
      [334, b64(FROM)],
      [334, b64(pass)],
      [235, 'MAIL FROM:<' + FROM + '>'],
      [250, 'RCPT TO:<' + to + '>'],
      [250, 'DATA'],
      [354, msg + '\r\n.'],
      [250, 'QUIT']
    ];
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      const lines = buf.split('\r\n');
      const last = lines[lines.length - 2];
      if (!last || !/^\d{3} /.test(last)) return; // رد متعدد الأسطر لم ينتهِ بعد
      buf = '';
      const code = parseInt(last.slice(0, 3), 10);
      if (step >= steps.length) return finish();
      if (code !== steps[step][0]) return finish(new Error('smtp_' + code + (code === 535 ? '_auth' : '')));
      sock.write(steps[step][1] + '\r\n');
      step += 1;
      if (step === steps.length) setTimeout(() => finish(), 800);
    });
  });
}

module.exports = { send, configured };
