/* Toon: the sermon character. One job: show a mouth that follows two numbers.
   Toon.create(el) -> { update(open, width, dt, t), destroy() }
     open  : 0..1        how far the mouth is open (from loudness)
     width : 0.7..1.3    narrow/round .. wide (from the tone of the sound)
     dt    : seconds since the last call,  t : running time in seconds
   The character is six drawn frames that differ only in the mouth (img/toon/m0..m5.webp):
     m0 closed · m1 slightly open · m2 "ah" · m3 big "AH" · m4 "O" · m5 "ee"
   Nothing is rendered ahead of time per sermon: the page picks a frame from the live sound.
   Set window.TOON_BASE before loading this file if the frames live somewhere else. */
(function () {
  'use strict';
  var BASE = window.TOON_BASE || 'img/toon/';
  var N = 6, HOLD = 0.075;   // a frame stays at least this long, which gives the hand-drawn "on twos" feel
  function clamp(v, a, b) { return Math.min(Math.max(v, a), b); }
  function pick(open, width) {
    if (open < 0.07) return 0;
    if (open < 0.3) return 1;
    if (width < 0.88) return 4;
    if (width > 1.12 && open < 0.85) return 5;
    if (open < 0.78) return 2;
    return 3;
  }
  function create(el) {
    el.textContent = '';
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;width:100%;aspect-ratio:1/1;transform-origin:50% 100%;will-change:transform';
    var imgs = [], i, im;
    for (i = 0; i < N; i++) {
      im = new Image();
      im.alt = i === 0 ? '설교하는 캐릭터' : '';
      im.decoding = 'async'; im.draggable = false;
      im.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:' + (i === 0 ? 1 : 0);
      im.src = BASE + 'm' + i + '.webp';
      wrap.appendChild(im); imgs.push(im);
    }
    el.appendChild(wrap);
    var cur = 0, hold = 0, so = 0, sw = 1, env = 0;
    return {
      frame: function () { return cur; },
      update: function (open, width, dt, t) {
        open = clamp(open || 0, 0, 1); width = clamp(width || 1, 0.68, 1.3); dt = dt || 0.016; t = t || 0;
        so += (open - so) * 0.5; sw += (width - sw) * 0.35; env += (open - env) * 0.08;
        hold -= dt;
        var want = pick(so, sw);
        if (want !== cur && hold <= 0 && imgs[want].complete && imgs[want].naturalWidth) {
          imgs[cur].style.opacity = 0; imgs[want].style.opacity = 1; cur = want; hold = HOLD;
        }
        // drawn a little oversized and pushed down, so the bob never lifts the shoulders off the bottom edge
        wrap.style.transform = 'translateY(' + (2.2 + Math.sin(t * 2.1) * 0.4 - env * 1.2).toFixed(3) + '%) rotate(' +
          (Math.sin(t * 1.3) * 0.5 + Math.sin(t * 5.1) * 0.7 * env).toFixed(3) + 'deg) scale(' + (1.05 + env * 0.012).toFixed(4) + ')';
      },
      destroy: function () { el.textContent = ''; }
    };
  }
  window.Toon = { create: create };
})();
