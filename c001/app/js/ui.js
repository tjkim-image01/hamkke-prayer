/* UI: 화면들이 같이 쓰는 도구. 요소 만들기, 날짜 글, 알림말, 물어보기, 아멘 빛, 녹음 상자.
   App: 주소(#/...)에 맞는 장면을 무대에 올리고, 위 띠(이름·지금 화면·진행 줄)를 고치고, 뒤의 하늘(Sky) 장면을 바꾼다. */
(function () {
  'use strict';
  var still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var $ = function (id) { return document.getElementById(id); };
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var COLORS = ['acc', 'cream', 'lav', 'sky', 'coral', 'butter', 'blush', 'coal'];

  function add(e, c) {
    if (c == null || c === false || c === true) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(e, x); }); return; }
    e.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  // h('div', {class:'x', onclick:fn}, 자식...)  — 글은 늘 textContent 로 들어가므로 사용자가 쓴 글을 그대로 넣어도 된다
  function h(tag, attrs) {
    var e = document.createElement(tag), k, v;
    if (attrs) for (k in attrs) {
      v = attrs[k]; if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'open') e[k] = !!v;
      else if (k === 'vars') { for (var s in v) e.style.setProperty(s, v[s]); }
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  function clamp(v, a, b) { return Math.min(Math.max(v, a), b); }
  function two(n) { return ('0' + n).slice(-2); }
  function mmss(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + two(s % 60); }
  function ms(x) { return typeof x === 'number' ? x : new Date(x).getTime(); }
  function hm(x) { var d = new Date(x); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function md(x) { var d = new Date(x); return (d.getMonth() + 1) + '/' + d.getDate(); }
  function ymd(x) { var d = new Date(x); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function day0(x) { var d = new Date(x || Date.now()); d.setHours(0, 0, 0, 0); return d; }
  function dayDiff(x) { return Math.round((day0(x) - day0()) / 86400000); }
  function dayWord(x) { var n = dayDiff(x); return n === 0 ? '오늘' : n === 1 ? '내일' : n === -1 ? '어제' : md(x); }
  function when(x) { return dayWord(x) + ' ' + hm(x); }
  function longDay(x) { var d = new Date(x || Date.now()); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DOW[d.getDay()] + '요일'; }
  function rel(x) {
    var diff = ms(x) - Date.now(), a = Math.abs(diff), m = Math.round(a / 60000), txt;
    if (a < 45000) return diff >= 0 ? '곧' : '방금';
    if (m < 60) txt = m + '분'; else if (m < 60 * 24) txt = Math.round(m / 60) + '시간'; else txt = Math.round(m / 1440) + '일';
    return txt + (diff >= 0 ? ' 뒤' : ' 전');
  }
  function iso(x) {
    var d = new Date(x), o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-'; o = Math.abs(o);
    return ymd(d) + 'T' + hm(d) + ':' + two(d.getSeconds()) + s + two(Math.floor(o / 60)) + ':' + two(o % 60);
  }
  function monday(x) { var d = day0(x); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; }
  function periodKeys(x) { var d = new Date(x || Date.now()); return { year: String(d.getFullYear()), month: d.getFullYear() + '-' + two(d.getMonth() + 1), week: ymd(monday(d)) }; }
  function periodLabel(unit, key) {
    if (unit === 'year') return key + '년';
    if (unit === 'month') return Number(key.slice(5)) + '월';
    var a = new Date(key + 'T00:00:00'), b = new Date(a.getTime() + 6 * 86400000 + 3600000);
    return md(a) + '–' + md(b);
  }
  var UNIT_NAME = { year: '연간', month: '월간', week: '주간' };
  function daysText(days) { days = (days || []).slice().sort(); return days.length === 7 ? '매일' : days.length ? days.map(function (x) { return DOW[x]; }).join('·') : '요일 없음'; }
  function countWord(n) { return ['없음', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉', '열'][n] || (n + '개'); }
  function readSec(items) { var s = 0; (items || []).forEach(function (it) { s += it.reading && it.reading.durationSec > 0 ? it.reading.durationSec : 8; }); return s; }
  function durText(sec) { sec = Math.round(sec); var m = Math.floor(sec / 60), s = sec % 60; return (m ? m + '분' : '') + (s || !m ? (m ? ' ' : '') + s + '초' : ''); }
  function safeUrl(u) { u = String(u || '').trim(); return /^https?:\/\//i.test(u) ? u : ''; }

  // 큰 제목: 낱말이 차례로 떠오르고, 마지막 낱말은 기울인 명조로
  function kin(text, cls) {
    var words = String(text || '').trim().split(/\s+/), el = h('h1', { class: (cls || 'title') + ' kin' });
    words.forEach(function (w, i) {
      el.appendChild(h(i === words.length - 1 && words.length > 1 ? 'em' : 'span', { class: 'w', vars: { '--i': i } }, w));
      if (i < words.length - 1) el.appendChild(document.createTextNode(' '));
    });
    return el;
  }
  // 차례로 들어오는 묶음
  function stag(cls, kids) {
    var el = h('div', { class: (cls || '') + ' stag' }), i = 0;
    (kids || []).forEach(function (k) { if (k && k.nodeType) { k.style.setProperty('--i', Math.min(i++, 10)); el.appendChild(k); } });
    return el;
  }

  // ---------- 알림말, 물어보기 ----------
  var toastTimer = 0;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3000); }
  function oops(e) { toast((e && e.message) || '문제가 생겼습니다. 다시 해 주세요'); }
  function ask(msg, okText, warn) {
    return new Promise(function (res) {
      var ok = h('button', { type: 'button', class: 'btn' + (warn ? ' warn' : ''), onclick: function () { done(true); } }, okText || '확인');
      var veil = h('div', { class: 'veil', role: 'dialog', 'aria-modal': 'true', onclick: function (ev) { if (ev.target === veil) done(false); }, onkeydown: function (ev) { if (ev.key === 'Escape') done(false); } },
        h('div', { class: 'sheet' }, h('p', null, msg), h('div', { class: 'acts end' }, h('button', { type: 'button', class: 'btn line', onclick: function () { done(false); } }, '그만두기'), ok)));
      function done(v) { veil.remove(); res(v); }
      $('stage').appendChild(veil); ok.focus();
    });
  }

  // ---------- 아멘: 빛과 입자가 터져 오른다 ----------
  var fx = null, fxc = null, parts = [], rings = [], fxOn = false;
  function fxSize() { var r = fx.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2); fx.width = Math.round(r.width * dpr); fx.height = Math.round(r.height * dpr); fxc.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function burst(x, y, power) {
    if (still) return;
    if (!fx) { fx = $('fx'); fxc = fx.getContext('2d'); window.addEventListener('resize', fxSize); }
    if (!fxOn) fxSize();
    var sky = !!(window.Sky && Sky.ok);
    if (sky) Sky.amen(x / Math.max(1, fx.clientWidth), power || 1);   // 큰 불꽃은 하늘에 올라간다. 여기서는 단추 둘레의 작은 빛만 그린다
    // 그림자 번짐(shadowBlur)은 쓰지 않는다: 아멘이 몰리면 수백 번의 번짐이 그래픽 처리를 멈춰 세운다. 입자 수도 묶어 둔다
    var cols = ['#F0A04B', '#FFF3E0', '#FFC27A', '#F4715D', '#F0A04B', '#F7B8C4'], n = Math.round((sky ? 22 : 40) * (power || 1));
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9, sp = 260 + Math.random() * 620;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 1.6 + Math.random() * 3.6, life: 0, max: 0.9 + Math.random() * 0.9, c: cols[i % cols.length], sq: Math.random() < 0.3, rot: Math.random() * 6 });
    }
    if (parts.length > 200) parts.splice(0, parts.length - 200);
    rings.push({ x: x, y: y, life: 0, max: 0.7 }); if (rings.length > 4) rings.shift();
    if (!fxOn) { fxOn = true; var last = performance.now(); requestAnimationFrame(function loop(now) {
      var dt = Math.max(0, Math.min((now - last) / 1000, 0.05)); last = now;   // 첫 장은 now 가 last 보다 이를 수 있다(음수면 반지름이 음수가 되어 그리기가 멈춘다)
      var w = fx.clientWidth, hh = fx.clientHeight; fxc.clearRect(0, 0, w, hh);
      fxc.globalCompositeOperation = 'lighter';
      rings = rings.filter(function (r) {
        r.life += dt; var k = r.life / r.max; if (k >= 1) return false;
        var rad = 30 + 300 * (1 - Math.pow(1 - k, 3)), g = fxc.createRadialGradient(r.x, r.y, 0, r.x, r.y, rad);   // 큰 불꽃은 하늘이 맡으므로 단추 둘레의 빛은 작게
        g.addColorStop(0, 'rgba(255,194,122,' + (0.4 * (1 - k)).toFixed(3) + ')'); g.addColorStop(0.5, 'rgba(240,160,75,' + (0.12 * (1 - k)).toFixed(3) + ')'); g.addColorStop(1, 'rgba(240,160,75,0)');
        fxc.fillStyle = g; fxc.beginPath(); fxc.arc(r.x, r.y, rad, 0, 6.3); fxc.fill(); return true;
      });
      parts = parts.filter(function (p) {
        p.life += dt; if (p.life >= p.max) return false;
        p.vy += 420 * dt; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += dt * 5;
        var k = 1 - p.life / p.max, al = Math.min(1, k * 1.6); fxc.fillStyle = p.c;
        fxc.globalAlpha = al * 0.22; fxc.beginPath(); fxc.arc(p.x, p.y, p.r * 3, 0, 6.3); fxc.fill();   // 번짐 대신 흐린 큰 동그라미 하나로 빛을 낸다
        fxc.globalAlpha = al;
        if (p.sq) { fxc.save(); fxc.translate(p.x, p.y); fxc.rotate(p.rot); fxc.fillRect(-p.r, -p.r, p.r * 2, p.r * 2); fxc.restore(); }
        else { fxc.beginPath(); fxc.arc(p.x, p.y, p.r * (0.6 + k * 0.6), 0, 6.3); fxc.fill(); }
        return true;
      });
      fxc.globalAlpha = 1; fxc.globalCompositeOperation = 'source-over';
      if (parts.length || rings.length) requestAnimationFrame(loop); else { fxOn = false; fxc.clearRect(0, 0, w, hh); }
    }); }
  }
  function burstFrom(el, power) { var s = $('stage').getBoundingClientRect(), r = el.getBoundingClientRect(); burst(r.left - s.left + r.width / 2, r.top - s.top + r.height / 2, power); }

  // ---------- 작은 부품 ----------
  function field(label, input, hint) { var id = input.id || (input.id = 'f' + Math.random().toString(36).slice(2, 8)); return h('div', { class: 'f' }, h('label', { for: id }, label), input, hint ? h('p', { class: 'note' }, hint) : null); }
  function seg(options, value, onChange, label) {
    var box = h('div', { class: 'seg', role: 'group', 'aria-label': label || null });
    options.forEach(function (o) {
      box.appendChild(h('button', { type: 'button', 'aria-pressed': o.value === value ? 'true' : 'false', disabled: o.disabled, title: o.title || null, onclick: function () {
        value = o.value; Array.prototype.forEach.call(box.children, function (b, i) { b.setAttribute('aria-pressed', options[i].value === value ? 'true' : 'false'); }); onChange(value);
      } }, o.label));
    });
    return box;
  }
  function sw(label, on, onChange, sub) {
    var b = h('button', { type: 'button', class: 'sw', role: 'switch', 'aria-checked': on ? 'true' : 'false', onclick: function () { on = !on; b.setAttribute('aria-checked', on ? 'true' : 'false'); onChange(on); } },
      h('span', null, label, sub ? h('small', null, sub) : null), h('i'));
    return b;
  }
  function dayPick(days, onChange) {
    days = (days || []).slice(); var box = h('div', { class: 'days', role: 'group', 'aria-label': '요일' });
    [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
      var b = h('button', { type: 'button', 'aria-pressed': days.indexOf(d) >= 0 ? 'true' : 'false', 'aria-label': DOW[d] + '요일', onclick: function () {
        var i = days.indexOf(d); if (i >= 0) days.splice(i, 1); else days.push(d); days.sort(); b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true'); onChange(days.slice());
      } }, DOW[d]);
      box.appendChild(b);
    });
    return box;
  }
  function select(options, value, onChange) {
    var s = h('select', { class: 'inp', onchange: function () { onChange(s.value); } });
    options.forEach(function (o) { var op = h('option', { value: String(o.value) }, o.label); if (String(o.value) === String(value)) op.selected = true; s.appendChild(op); });
    return s;
  }
  var ALARM_OPTS = [{ value: 0, label: '시작할 때' }, { value: 5, label: '5분 전' }, { value: 10, label: '10분 전' }, { value: 30, label: '30분 전' }, { value: 60, label: '1시간 전' }];

  // 음성 하나를 틀고 멈추는 단추 (미리 듣기, 다시 듣기)
  var nowPlaying = null;
  function playButton(audioId, label) {
    var a = null, url = null;
    var b = h('button', { type: 'button', class: 'play sm', 'aria-pressed': 'false', 'aria-label': (label || '음성') + ' 듣기', onclick: function () {
      if (a && !a.paused) { a.pause(); return; }
      if (a) { go(); return; }
      Store.getAudio(audioId).then(function (blob) {
        url = URL.createObjectURL(blob); a = new Audio(url);
        a.onplay = function () { b.setAttribute('aria-pressed', 'true'); }; a.onpause = a.onended = function () { b.setAttribute('aria-pressed', 'false'); };
        go();
      }).catch(oops);
    } }, h('i'));
    function go() { if (nowPlaying && nowPlaying !== a) nowPlaying.pause(); nowPlaying = a; a.currentTime = a.ended ? 0 : a.currentTime; a.play().catch(function () { toast('소리를 틀지 못했습니다'); }); }
    b.stop = function () { if (a) { a.pause(); a.src = ''; } if (url) URL.revokeObjectURL(url); a = null; url = null; };
    return b;
  }

  // 녹음 상자: 녹음 → 미리 듣기 → 다시 녹음. 마이크를 못 쓰면 음성 파일을 올린다.
  function recorder(opts) {
    var cur = opts.reading || null, box = h('div', { class: 'rec' }), mr = null, stream = null, chunks = [], t0 = 0, timer = 0, raf = 0, ac = null, msg = '', busy = false, pb = null;
    var fileIn = h('input', { type: 'file', name: 'audioFile', accept: 'audio/*', hidden: true, 'aria-label': '음성 파일 고르기', onchange: function () { var f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (f) fromFile(f); } });
    function set(r) { cur = r; opts.onChange(r); render(); }
    function stopStream() { cancelAnimationFrame(raf); clearInterval(timer); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; if (ac) { try { ac.close(); } catch (e) {} ac = null; } }
    function store(blob, dur) {
      busy = true; render();
      Store.saveAudio(blob, { durationSec: dur }).then(function (r) { busy = false; msg = ''; set({ kind: 'record', audioId: r.audioId, durationSec: dur }); }, function (e) { busy = false; msg = (e && e.message) || '음성을 저장하지 못했습니다'; render(); });
    }
    function fromFile(f) {
      if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|wav|ogg|webm|aac)$/i.test(f.name)) { msg = '음성 파일(mp3, m4a, wav)을 골라 주세요'; render(); return; }
      var url = URL.createObjectURL(f), a = new Audio(); a.preload = 'metadata';
      a.onloadedmetadata = function () { var dur = isFinite(a.duration) ? Math.round(a.duration) : 0; URL.revokeObjectURL(url); if (!dur) { msg = '이 파일의 길이를 알 수 없습니다. 다른 파일을 골라 주세요'; render(); return; } store(f, dur); };
      a.onerror = function () { URL.revokeObjectURL(url); msg = '이 파일은 열 수 없습니다. mp3, m4a, wav 파일을 골라 주세요'; render(); };
      a.src = url;
    }
    function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { msg = '이 브라우저에서는 바로 녹음할 수 없습니다. 음성 파일을 올려 주세요'; render(); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (st) {
        stream = st; chunks = []; mr = new MediaRecorder(st);
        mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        mr.onstop = function () { var dur = Math.max(1, Math.round((Date.now() - t0) / 1000)), blob = new Blob(chunks, { type: (mr && mr.mimeType) || 'audio/webm' }); mr = null; stopStream(); store(blob, dur); };
        mr.start(); t0 = Date.now(); msg = ''; render();
        var tEl = box.querySelector('.rec-t'), bars = box.querySelectorAll('.lv i');
        timer = setInterval(function () { if (tEl) tEl.textContent = mmss((Date.now() - t0) / 1000); }, 250);
        try {
          var C = window.AudioContext || window.webkitAudioContext; ac = new C(); var an = ac.createAnalyser(); an.fftSize = 256; ac.createMediaStreamSource(st).connect(an); var fd = new Uint8Array(an.frequencyBinCount);
          (function lv() { raf = requestAnimationFrame(lv); an.getByteFrequencyData(fd); for (var i = 0; i < bars.length; i++) bars[i].style.height = Math.max(8, fd[2 + i * 4] / 255 * 100) + '%'; })();
        } catch (e) {}
      }, function () { msg = '마이크를 쓸 수 없습니다. 브라우저의 마이크 허용을 확인하거나 음성 파일을 올려 주세요'; render(); });
    }
    function render() {
      if (pb) { pb.stop(); pb = null; }
      clear(box);
      if (mr) {
        var lv = h('span', { class: 'lv', 'aria-hidden': 'true' }); for (var i = 0; i < 14; i++) lv.appendChild(h('i'));
        add(box, [h('div', { class: 'rec-live' }, h('i', { class: 'rec-dot' }), h('b', { class: 'rec-t' }, '0:00'), lv, h('span', { class: 'mono dim' }, '녹음 중')),
          h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: function () { if (mr && mr.state !== 'inactive') mr.stop(); } }, '녹음 멈추기'))]);
      } else if (busy) {
        add(box, h('p', { class: 'mono dim' }, '음성을 저장하는 중'));
      } else if (cur && cur.audioId) {
        pb = playButton(cur.audioId, '낭독');
        add(box, [h('div', { class: 'acts' }, pb, h('span', { class: 'mono' }, '낭독 ' + mmss(cur.durationSec) + ' · 미리 듣기')),
          h('div', { class: 'acts' }, h('button', { type: 'button', class: 'ghost', onclick: start }, '다시 녹음'), h('button', { type: 'button', class: 'ghost', onclick: function () { fileIn.click(); } }, '파일로 바꾸기'),
            h('button', { type: 'button', class: 'ghost', onclick: function () { set(null); } }, '낭독 빼기'))]);
      } else {
        add(box, [h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn sm', onclick: start }, '녹음 시작'), h('button', { type: 'button', class: 'ghost', onclick: function () { fileIn.click(); } }, '음성 파일 올리기'),
          opts.tts ? h('button', { type: 'button', class: 'ghost', disabled: true, title: 'TTS 낭독은 나중에 넣습니다' }, 'TTS로 읽기 · 나중에') : null),
          h('p', { class: 'note' }, opts.hint || '낭독이 없으면 글만 8초 동안 보여 줍니다.')]);
      }
      if (msg) box.appendChild(h('p', { class: 'note', role: 'alert', style: 'color:var(--coral)' }, msg));
      box.appendChild(fileIn);
    }
    render();
    box.destroy = function () { if (mr) { mr.onstop = null; try { mr.stop(); } catch (e) {} mr = null; } stopStream(); if (pb) pb.stop(); };
    return box;
  }

  // ---------- 장면 올리기 ----------
  var routes = [], run = 0, leaves = [], tickFn = null, barFn = null, sceneAt = performance.now(), scene = null, me = null;
  var MAIN = [{ path: '/today', name: '오늘' }, { path: '/rooms', name: '기도방' }, { path: '/mine', name: '내 기도' }, { path: '/alerts', name: '알림' }, { path: '/settings', name: '설정' }];
  function route(re, fn) { routes.push({ re: re, fn: fn }); }
  function go(path) { if (location.hash === '#' + path) render(); else location.hash = '#' + path; }
  function parse() {
    var hsh = location.hash.replace(/^#/, '') || '/today', qi = hsh.indexOf('?'), q = {};
    if (qi >= 0) { hsh.slice(qi + 1).split('&').forEach(function (p) { var kv = p.split('='); if (kv[0]) q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); }); hsh = hsh.slice(0, qi); }
    return { path: hsh, q: q };
  }
  // 주소마다 하늘의 장면. 기도 시간(/session)은 그 화면이 스스로 정한다
  function skyFor(path) {
    if (path === '/hello') return 'hello';
    if (path === '/today') return 'today';
    if (/^\/session\//.test(path)) return null;
    if (/^\/sermon/.test(path)) return 'sermon';
    if (/^\/room/.test(path)) return 'rooms';
    if (path === '/mine' || path === '/ask') return 'mine';
    if (path === '/alerts') return 'alerts';
    return 'settings';
  }
  function hud(o) {
    var tl = $('hudTl'); clear(tl); tl.appendChild(h('b', null, '함께 기도해요'));
    tl.appendChild(h('span', { class: 'rm' }, o.room || (window.APP_CONFIG && APP_CONFIG.churchName) || ''));
    $('hudTr').textContent = o.name || '';
    $('hudBr').textContent = o.br || (me && me.name ? me.name + (me.isPastor ? ' · 목사님' : '') : '');
    document.title = (o.name ? o.name + ' · ' : '') + '함께 기도해요';
    Array.prototype.forEach.call($('dock').querySelectorAll('a'), function (a, i) { if (i + 1 === o.sec) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  function render() {
    var my = ++run, p = parse();
    leaves.forEach(function (fn) { try { fn(); } catch (e) {} }); leaves = []; tickFn = null; barFn = null;
    if (!me || !me.name) { if (p.path !== '/hello') { location.replace('#/hello'); return; } }
    else if (p.path === '/hello') { location.replace('#/today'); return; }
    $('dock').hidden = p.path === '/hello';
    if (scene) {
      if (still) scene.remove();
      else { var old = scene; old.classList.add('out'); old.setAttribute('aria-hidden', 'true'); old.inert = true; setTimeout(function () { old.remove(); }, 340); }
    }
    scene = h('section', { class: 'scene' }, h('p', { class: 'loading' }, '불러오는 중'));
    $('stage').insertBefore(scene, $('hud'));
    var sk = skyFor(p.path); if (sk && window.Sky) Sky.setScene(sk);
    sceneAt = performance.now();
    var ctx = {
      scene: scene, q: p.q, path: p.path, me: me, hud: hud,
      alive: function () { return my === run; },
      onLeave: function (fn) { if (my === run) leaves.push(fn); else fn(); },
      tick: function (fn) { if (my === run) tickFn = fn; },
      bar: function (fn) { if (my === run) barFn = fn; },
      later: function (fn, t) { var id = setTimeout(function () { if (my === run) fn(); }, t); return id; },
      every: function (fn, t) { var id = setInterval(function () { if (my === run) fn(); else clearInterval(id); }, t); leaves.push(function () { clearInterval(id); }); return id; },
      show: function () { if (my !== run) return; var l = scene.querySelector('.loading'); if (l) l.remove(); for (var i = 0; i < arguments.length; i++) add(scene, arguments[i]); void scene.offsetWidth; scene.classList.add('in'); sceneAt = performance.now(); scene.scrollTop = 0; }
    };
    var hit = null, m = null;
    for (var i = 0; i < routes.length; i++) { m = routes[i].re.exec(p.path); if (m) { hit = routes[i]; break; } }
    if (!hit) { location.replace('#/today'); return; }
    Promise.resolve().then(function () { return hit.fn.apply(null, [ctx].concat(m.slice(1).map(function (x) { return x == null ? x : decodeURIComponent(x); }))); }).catch(function (e) {
      if (my !== run) return; if (window.console) console.error(e);
      clear(scene); hud({ sec: 1, name: '오류' });
      ctx.show(h('div', { class: 'hello' }, h('p', { class: 'eyebrow' }, '열지 못했습니다'), h('h1', { class: 'title' }, (e && e.message) || '문제가 생겼습니다'), h('div', { class: 'acts' }, h('a', { class: 'btn', href: '#/today' }, '오늘로 가기'))));
    });
  }
  function boot() {
    window.addEventListener('hashchange', render);
    var last = performance.now(), bar = $('hudBar'), barW = '';
    if (window.Sky) Sky.init($('sky'), $('stage'));   // WebGL 이 안 되면 CSS 하늘이 그대로 보인다
    (function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min((now - last) / 1000, 0.05) || 0; last = now;
      // 진행 줄: 기도 시간과 설교처럼 길이가 있는 화면에서만 차오른다
      var w = barFn ? (clamp(barFn() || 0, 0, 1) * 100).toFixed(1) + '%' : '0%';
      if (w !== barW) { barW = w; bar.style.width = w; }
      if (tickFn) { try { tickFn(now / 1000, dt); } catch (e) { if (window.console) console.error(e); tickFn = null; } }
      if (window.Sky) Sky.frame(dt);
    })(last);
    return Store.init().then(function (u) { me = u; render(); }, function (e) { me = { id: '', name: '', isPastor: false }; render(); oops(e); });
  }

  window.UI = { h: h, add: add, clear: clear, $: $, still: still, clamp: clamp, two: two, mmss: mmss, ms: ms, hm: hm, md: md, ymd: ymd, day0: day0, dayDiff: dayDiff, dayWord: dayWord, when: when, longDay: longDay, rel: rel, iso: iso,
    monday: monday, periodKeys: periodKeys, periodLabel: periodLabel, UNIT_NAME: UNIT_NAME, DOW: DOW, COLORS: COLORS, daysText: daysText, countWord: countWord, readSec: readSec, durText: durText, safeUrl: safeUrl,
    kin: kin, stag: stag, toast: toast, oops: oops, ask: ask, burst: burst, burstFrom: burstFrom, field: field, seg: seg, sw: sw, dayPick: dayPick, select: select, ALARM_OPTS: ALARM_OPTS, playButton: playButton, recorder: recorder };
  window.App = { route: route, go: go, render: render, boot: boot, MAIN: MAIN, me: function () { return me; }, setMe: function (u) { me = u; } };
})();
