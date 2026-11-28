(function () {
  'use strict';
  // تلاوة سورة الطلاق (65) آية 2 (من «ومن يتق الله») وآية 3 (لحد «من حيث لا يحتسب») - الشيخ عبد الباسط عبد الصمد
  // المصدر: everyayah.com (Abdul_Basit_Murattal_192kbps). لتغيير الملف استبدل public/audio/talaq.mp3
  var audio = new Audio('/audio/talaq.mp3');
  audio.preload = 'auto';
  var started = false;
  var muted = false;
  try { muted = localStorage.getItem('bp_recite_muted') === '1'; } catch (e) { /* ignore */ }

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'recite-btn';
  btn.setAttribute('aria-label', 'تشغيل / إيقاف التلاوة');
  document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(btn); render(); });

  var ICON_ON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3zm13.6 3 2.4-2.4-1.4-1.4-2.4 2.4-2.4-2.4-1.4 1.4 2.4 2.4-2.4 2.4 1.4 1.4 2.4-2.4 2.4 2.4 1.4-1.4z"/></svg>';

  function playing() { return !audio.paused && !audio.ended; }
  function render() { btn.innerHTML = playing() ? ICON_ON : ICON_OFF; btn.classList.toggle('on', playing()); }

  function tryPlay() {
    if (muted || started) return;
    var p = audio.play();
    if (p && p.then) {
      p.then(function () { started = true; cleanup(); render(); }).catch(function () { /* المتصفح منع التشغيل، هنستنى أول لمسة */ });
    } else { started = true; cleanup(); }
  }

  var events = ['pointerdown', 'touchstart', 'click', 'keydown'];
  function onGesture(ev) {
    if (ev.target === btn || (btn.contains && btn.contains(ev.target))) return;
    tryPlay();
  }
  function cleanup() { events.forEach(function (e) { document.removeEventListener(e, onGesture, true); }); }
  events.forEach(function (e) { document.addEventListener(e, onGesture, true); });

  btn.addEventListener('click', function () {
    if (playing()) {
      audio.pause();
      muted = true;
    } else {
      muted = false;
      if (audio.ended) audio.currentTime = 0;
      started = true;
      cleanup();
      audio.play().catch(function () { /* ignore */ });
    }
    try { localStorage.setItem('bp_recite_muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
    render();
  });
  ['play', 'pause', 'ended'].forEach(function (e) { audio.addEventListener(e, render); });

  // محاولة تشغيل تلقائي أول ما الصفحة تفتح (بيشتغل بس لو المتصفح سمح)
  tryPlay();
})();
