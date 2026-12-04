/* UI: 화면들이 같이 쓰는 도구. 요소 만들기, 날짜와 시각을 말로 적기, 알림말, 물어보기, 묶음 목록, 녹음 상자.
   App: 주소(#/...)에 맞는 화면을 올린다. 화면은 위 띠("뒤로" 또는 화면 이름, "안내 듣기") · 내용 · 아래 메뉴로 이루어진다. */
(function () {
  'use strict';
  var still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app'), view = $('view');
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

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
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  // 아이콘은 이 파일에 적어 둔 고정 그림이다 (사용자가 쓴 글이 들어가지 않는다). 늘 글과 함께 쓴다
  var ICON = {
    home: '<path d="M4 10.500 12 4l8 6.500V19a1 1 0 0 1-1 1h-4.500v-5.500h-5V20H5a1 1 0 0 1-1-1z"/>',
    word: '<path d="M5 5.500c2.500-1 5-1 7 .5v13c-2-1.500-4.500-1.500-7-.5z"/><path d="M19 5.500c-2.500-1-5-1-7 .5v13c2-1.500 4.500-1.500 7-.5z"/>',
    mine: '<path d="M12 20s-7-4.300-7-9.600A3.900 3.900 0 0 1 12 8a3.900 3.900 0 0 1 7 2.400C19 15.700 12 20 12 20z"/>',
    set: '<circle cx="12" cy="12" r="3"/><path d="M12 3.500v2.500M12 18v2.500M3.500 12H6M18 12h2.500M6 6l1.800 1.800M16.200 16.200 18 18M18 6l-1.800 1.800M7.800 16.200 6 18"/>',
    back: '<path d="M14.500 5 8 12l6.500 7"/>',
    chev: '<path d="M9 5.500 15.500 12 9 18.500"/>',
    check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
    sound: '<path d="M4 9.500v5h3.500l4.500 4v-13l-4.500 4z"/><path d="M15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
    stop: '<rect x="6.500" y="6.500" width="11" height="11" rx="1.500"/>',
    prev: '<path d="M17.500 6v12l-9-6z"/><path d="M6.500 6v12"/>',
    next: '<path d="M6.500 6v12l9-6z"/><path d="M17.500 6v12"/>',
    pause: '<path d="M8.500 6v12M15.500 6v12"/>',
    play: '<path d="M8 5.500v13l10.500-6.500z"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m1-15a3 3 0 0 1 0 6m1 2a5 5 0 0 1 4 5v2"/>',
    star: '<path d="M12 1.5c.5 6.9 3.2 9.6 10.5 10.5-7.3.6-10 3.4-10.5 10.5C11.2 15.4 8.5 12.6 1.5 12 8.5 11.1 11.2 8.4 12 1.5Z"/>'
  };
  function icon(name) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICON[name] || ''; return s;
  }
  function swapIcon(box, name) { box.textContent = ''; box.appendChild(icon(name)); }

  // 삽화와 빛을 분리해 기도 진행 상태에 맞춰 장식 모션만 멈출 수 있게 한다.
  function storyScene(kind, animate) {
    var dawn = kind === 'dawn';
    return h('figure', { class: 'story-frame story-frame--' + kind + (animate ? ' story-intro' : ''), 'aria-hidden': 'true' },
      h('div', { class: 'story-scene' },
        h('img', { src: 'img/storybook/' + (dawn ? 'dawn.webp' : 'prayer-book.webp'), alt: '', decoding: 'async' }),
        dawn ? h('span', { class: 'story-sky' }, h('i', { class: 'story-sun' })) : h('span', { class: 'story-window-light' }),
        h('span', { class: 'story-dust' }, h('i'), h('i'), h('i'))),
      dawn ? h('span', { class: 'story-star' }, icon('star')) : null);
  }

  function clamp(v, a, b) { return Math.min(Math.max(v, a), b); }
  function two(n) { return ('0' + n).slice(-2); }
  function mmss(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + two(s % 60); }
  function ms(x) { return typeof x === 'number' ? x : new Date(x).getTime(); }
  function hm(x) { var d = new Date(x); return two(d.getHours()) + ':' + two(d.getMinutes()); }   // 입력칸(type=time)에 넣는 꼴. 사람에게 보여 줄 때는 clock 을 쓴다
  // 시각은 "오전 8시 3분"처럼 말로 적는다
  function clock(x) { var d = new Date(x), hh = d.getHours(), m = d.getMinutes(); return (hh < 12 ? '오전 ' : '오후 ') + (hh % 12 === 0 ? 12 : hh % 12) + '시' + (m ? ' ' + m + '분' : ''); }
  function clockHM(s) { var m = /^(\d{1,2}):(\d\d)$/.exec(String(s || '')); if (!m) return String(s || ''); var d = new Date(); d.setHours(Number(m[1]), Number(m[2]), 0, 0); return clock(d); }
  // 저장소가 만들어 준 글 속의 "11/30 05:30", "05:30" 을 말로 바꾼다 (처음 한 곳만)
  function sayTime(text) {
    text = String(text || '');
    var a = /(\d{1,2})\/(\d{1,2}) (\d\d:\d\d)/.exec(text);
    if (a) return text.replace(a[0], Number(a[1]) + '월 ' + Number(a[2]) + '일 ' + clockHM(a[3]));
    var b = /\d\d:\d\d/.exec(text);
    return b ? text.replace(b[0], clockHM(b[0])) : text;
  }
  function md(x) { var d = new Date(x); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function ymd(x) { var d = new Date(x); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function day0(x) { var d = new Date(x || Date.now()); d.setHours(0, 0, 0, 0); return d; }
  function dayDiff(x) { return Math.round((day0(x) - day0()) / 86400000); }
  function dayWord(x) { var n = dayDiff(x); return n === 0 ? '오늘' : n === 1 ? '내일' : n === -1 ? '어제' : md(x); }
  function when(x) { return dayWord(x) + ' ' + clock(x); }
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
    if (unit === 'month') return Number(key.slice(0, 4)) + '년 ' + Number(key.slice(5)) + '월';
    var a = new Date(key + 'T00:00:00'), b = new Date(a.getTime() + 6 * 86400000 + 3600000);
    return md(a) + '부터 ' + md(b) + '까지';
  }
  var UNIT_NAME = { year: '연간', month: '월간', week: '주간' };
  function daysText(days) { days = (days || []).slice().sort(); return days.length === 7 ? '매일' : days.length ? days.map(function (x) { return DOW[x]; }).join('·') + '요일' : '요일 없음'; }
  // 낭독 녹음이 없는 제목이 화면에 머무는 시간. 음성 안내가 읽을 만큼 준다 (저장소와 같은 식)
  function textSec(it) { return Math.min(60, Math.max(8, Math.ceil((String((it && it.title) || '').length + String((it && it.body) || '').length) * 0.2))); }
  function durOf(it) { return it && it.reading && it.reading.durationSec > 0 ? it.reading.durationSec : textSec(it); }
  function readSec(items) { var s = 0; (items || []).forEach(function (it) { s += durOf(it); }); return s; }
  function durText(sec) { sec = Math.round(sec); var m = Math.floor(sec / 60), s = sec % 60; return (m ? m + '분' : '') + (s || !m ? (m ? ' ' : '') + s + '초' : ''); }
  function safeUrl(u) { u = String(u || '').trim(); return /^https?:\/\//i.test(u) ? u : ''; }

  // ---------- 알림말, 물어보기, 아래에서 올라오는 창 ----------
  var toastTimer = 0;
  function toast(msg) {
    var old = app.querySelector('.toast'); if (old) old.remove(); clearTimeout(toastTimer);
    var t = h('div', { class: 'toast', role: 'status' }, msg); app.appendChild(t);
    toastTimer = setTimeout(function () { t.remove(); }, 3200);
  }
  function oops(e) { toast((e && e.message) || '문제가 생겼습니다. 다시 해 주세요'); }
  function esc(el, fn) { el.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { ev.stopPropagation(); fn(); } }); }
  // 예 / 아니요를 묻는다. 주된 단추는 하나다
  function ask(msg, okText, warn, sub) {
    return new Promise(function (res) {
      var ok = h('button', { type: 'button', class: 'btn' + (warn ? ' warn' : ''), onclick: function () { done(true); } }, okText || '확인');
      var box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': msg, onclick: function (ev) { if (ev.target === box) done(false); } },
        h('div', null, h('h2', null, msg), sub ? h('p', null, sub) : null, ok, h('button', { type: 'button', class: 'btn line', onclick: function () { done(false); } }, '그만두기')));
      function done(v) { box.remove(); res(v); }
      esc(box, function () { done(false); });
      app.appendChild(box); try { ok.focus(); } catch (e) {}
    });
  }
  // 닫기 단추가 달린 창. o = { label, title, sub, fit, onClose }, kids 는 머리 아래에 들어갈 것들
  function sheet(o, kids) {
    var closed = false;
    function close() { if (closed) return; closed = true; box.remove(); if (o.onClose) o.onClose(); }
    var subEl = h('small', null, o.sub || '');
    var box = h('div', { class: 'chat' + (o.fit ? ' fit' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': o.label || o.title, onclick: function (ev) { if (ev.target === box) close(); } },
      h('div', null,
        h('header', null, h('div', null, h('b', null, o.title), subEl),
          h('button', { type: 'button', class: 'back plain', onclick: close }, '닫기')),
        kids));
    esc(box, close);
    app.appendChild(box);
    return { el: box, close: close, sub: subEl, open: function () { return !closed && box.isConnected; } };
  }
  function closeSheets() { Array.prototype.forEach.call(app.querySelectorAll('.sheet,.chat'), function (x) { x.remove(); }); }

  // ---------- 작은 부품 ----------
  function chev() { return h('span', { class: 'chev' }, icon('chev')); }
  function sec(text) { return h('p', { class: 'sec' }, text); }
  function group() { var g = h('div', { class: 'group' }); for (var i = 0; i < arguments.length; i++) add(g, arguments[i]); return g; }
  // 한 줄. o = { href | onclick, title, sub, val, dim, target }
  function row(o) {
    var kids = [h('span', { class: 'main' }, h('b', null, o.title), o.sub ? h('small', null, o.sub) : null), o.val ? h('span', { class: 'val' + (o.dim ? ' dim' : '') }, o.val) : null, (o.href || o.onclick) ? chev() : null];
    if (o.href) return h('a', { class: 'row', href: o.href, target: o.target || null, rel: o.target ? 'noopener' : null }, kids);
    if (o.onclick) return h('button', { type: 'button', class: 'row', onclick: o.onclick }, kids);
    return h('div', { class: 'row' }, kids);
  }
  function field(label, input, hint) { return h('div', { class: 'fieldbox' }, h('label', { class: 'lab' }, label, input), hint ? h('p', { class: 'note' }, hint) : null); }
  function seg(options, value, onChange, label) {
    var box = h('div', { class: 'seg', role: 'group', 'aria-label': label || null });
    options.forEach(function (o) {
      box.appendChild(h('button', { type: 'button', 'aria-pressed': o.value === value ? 'true' : 'false', disabled: o.disabled, onclick: function () {
        value = o.value; Array.prototype.forEach.call(box.children, function (b, i) { b.setAttribute('aria-pressed', options[i].value === value ? 'true' : 'false'); }); onChange(value);
      } }, o.label));
    });
    box.set = function (v) { value = v; Array.prototype.forEach.call(box.children, function (b, i) { b.setAttribute('aria-pressed', options[i].value === v ? 'true' : 'false'); }); };
    return box;
  }
  // 켜고 끄는 줄
  function sw(label, on, onChange, sub) {
    var b = h('button', { type: 'button', class: 'row', role: 'switch', 'aria-checked': on ? 'true' : 'false', onclick: function () { on = !on; b.setAttribute('aria-checked', on ? 'true' : 'false'); onChange(on); } },
      h('span', { class: 'main' }, h('b', null, label), sub ? h('small', null, sub) : null), h('span', { class: 'sw', 'aria-hidden': 'true' }));
    return b;
  }
  function dayPick(days, onChange) {
    days = (days || []).slice(); var box = h('div', { class: 'days', role: 'group', 'aria-label': '요일' });
    [1, 2, 3, 4, 5, 6, 0].forEach(function (d) {
      var b = h('button', { type: 'button', 'aria-pressed': days.indexOf(d) >= 0 ? 'true' : 'false', onclick: function () {
        var i = days.indexOf(d); if (i >= 0) days.splice(i, 1); else days.push(d); days.sort(); b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true'); onChange(days.slice());
      } }, DOW[d] + '요일');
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

  // 지금 이 기기에서 나고 있는 소리(말씀, 낭독, 미리 듣기, 방장 음성)를 적어 둔다. 알람을 소리 내어 읽어도 되는지 볼 때 쓴다
  var sounds = {};
  function soundSet(k, on) { if (on) sounds[k] = 1; else delete sounds[k]; }
  function soundBusy() { return Object.keys(sounds).length > 0; }

  // 음성 하나를 틀고 멈추는 단추 (미리 듣기, 다시 듣기)
  var nowPlaying = null;
  function playButton(audioId, label) {
    var a = null, url = null, ic = h('span', { style: 'display:grid' }, icon('play')), tx = h('span', null, '듣기');
    function ui(on) { b.setAttribute('aria-pressed', on ? 'true' : 'false'); swapIcon(ic, on ? 'pause' : 'play'); tx.textContent = on ? '멈춤' : '듣기'; }
    var b = h('button', { type: 'button', class: 'mini', 'aria-pressed': 'false', 'aria-label': (label || '음성') + ' 듣기', onclick: function () {
      if (a && !a.paused) { a.pause(); return; }
      if (a) { go(); return; }
      Store.getAudio(audioId).then(function (blob) {
        url = URL.createObjectURL(blob); a = new Audio(url);
        a.onplay = function () { ui(true); soundSet('preview', true); }; a.onpause = a.onended = function () { ui(false); soundSet('preview', false); };
        go();
      }).catch(oops);
    } }, ic, tx);
    function go() { Voice.stop(); if (nowPlaying && nowPlaying !== a) nowPlaying.pause(); nowPlaying = a; a.currentTime = a.ended ? 0 : a.currentTime; a.play().catch(function () { toast('소리를 틀지 못했습니다'); }); }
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
      Voice.stop();
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (st) {
        stream = st; chunks = []; mr = new MediaRecorder(st);
        mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        mr.onstop = function () { var dur = Math.max(1, Math.round((Date.now() - t0) / 1000)), blob = new Blob(chunks, { type: (mr && mr.mimeType) || 'audio/webm' }); mr = null; stopStream(); store(blob, dur); };
        mr.start(); t0 = Date.now(); msg = ''; render();
        var tEl = box.querySelector('.rec-t'), bar = box.querySelector('.lv i');
        timer = setInterval(function () { if (tEl) tEl.textContent = mmss((Date.now() - t0) / 1000); }, 250);
        try {   // 마이크에 소리가 들어오는지 막대 하나로 보여 준다
          var C = window.AudioContext || window.webkitAudioContext; ac = new C(); var an = ac.createAnalyser(); an.fftSize = 256; ac.createMediaStreamSource(st).connect(an); var fd = new Uint8Array(an.frequencyBinCount);
          (function lv() { raf = requestAnimationFrame(lv); an.getByteFrequencyData(fd); var s = 0; for (var i = 2; i < 40; i++) s += fd[i]; if (bar) bar.style.width = Math.min(100, s / 38 / 255 * 220).toFixed(0) + '%'; })();
        } catch (e) {}
      }, function () { msg = '마이크를 쓸 수 없습니다. 브라우저의 마이크 허용을 확인하거나 음성 파일을 올려 주세요'; render(); });
    }
    function render() {
      if (pb) { pb.stop(); pb = null; }
      clear(box);
      if (mr) {
        add(box, [h('div', { class: 'rec-live' }, h('i', { class: 'rec-dot' }), h('span', null, '녹음 중'), h('b', { class: 'rec-t' }, '0:00'), h('span', { class: 'lv', 'aria-hidden': 'true' }, h('i'))),
          h('button', { type: 'button', class: 'btn sm', onclick: function () { if (mr && mr.state !== 'inactive') mr.stop(); } }, '녹음 멈추기')]);
      } else if (busy) {
        add(box, h('p', { class: 'note' }, '음성을 저장하는 중입니다'));
      } else if (cur && cur.audioId) {
        pb = playButton(cur.audioId, '낭독');
        add(box, [h('p', { class: 'note ok' }, '낭독 ' + durText(cur.durationSec) + ' · 올리기 전에 들어 볼 수 있습니다'),
          h('div', { class: 'minis' }, pb, h('button', { type: 'button', class: 'mini', onclick: start }, '다시 녹음'), h('button', { type: 'button', class: 'mini', onclick: function () { fileIn.click(); } }, '파일로 바꾸기'),
            h('button', { type: 'button', class: 'mini warn', onclick: function () { set(null); } }, '낭독 빼기'))]);
      } else {
        add(box, [h('div', { class: 'two' }, h('button', { type: 'button', class: 'btn tonal sm', onclick: start }, '녹음 시작'), h('button', { type: 'button', class: 'btn line sm', onclick: function () { fileIn.click(); } }, '음성 파일 올리기')),
          h('p', { class: 'note' }, opts.hint || '낭독이 없으면 글만 보여 줍니다. 음성 안내를 켠 분에게는 기기가 글을 읽어 드립니다.')]);
      }
      if (msg) box.appendChild(h('p', { class: 'note warn', role: 'alert' }, msg));
      box.appendChild(fileIn);
    }
    render();
    box.destroy = function () { if (mr) { mr.onstop = null; try { mr.stop(); } catch (e) {} mr = null; } stopStream(); if (pb) pb.stop(); };
    return box;
  }

  // ---------- 화면 올리기 ----------
  var routes = [], run = 0, leaves = [], tickFn = null, me = null, bootError = null;
  var guideNow = null, guideHooks = null, sayEl = null, lastPath = null, newAlert = false, loadT = 0;
  var TABS = [['today', '홈', 'home'], ['sermon', '말씀', 'word'], ['mine', '내 기도', 'mine'], ['settings', '설정', 'set']];
  function route(re, fn) { routes.push({ re: re, fn: fn }); }
  function go(path) { if (location.hash === '#' + path) render(); else location.hash = '#' + path; }
  function parse() {
    var hsh = location.hash.replace(/^#/, '') || '/today', qi = hsh.indexOf('?'), q = {};
    if (qi >= 0) { hsh.slice(qi + 1).split('&').forEach(function (p) { var kv = p.split('='); if (kv[0]) q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); }); hsh = hsh.slice(0, qi); }
    return { path: hsh, q: q };
  }
  function tabsNav(cur) {
    return h('nav', { class: 'tabs', 'aria-label': '메뉴' }, TABS.map(function (it) {
      return h('a', { href: '#/' + it[0], 'aria-current': it[0] === cur ? 'page' : null }, icon(it[2]), it[1],
        it[0] === 'settings' && newAlert ? h('i', { class: 'dot', role: 'img', 'aria-label': '새 알림 있음' }) : null);
    }));
  }
  function guideText() { var t = typeof guideNow === 'function' ? guideNow() : guideNow; return t || ''; }
  // "안내 듣기" 단추: 지금 화면의 설명을 읽는다. 읽는 동안에는 "멈추기"로 바뀐다
  function sayBtn() {
    var label = h('span', null, '안내 듣기'), ic = h('span', { style: 'display:grid' }, icon('sound'));
    var b = h('button', { type: 'button', class: 'say', onclick: function () {
      if (b.on) { Voice.stop(); return; }
      if (!Voice.has()) { toast('이 기기에서는 음성 안내를 쓸 수 없습니다'); return; }
      startGuide(true);
    } }, ic, label);
    b.on = false;
    b.set = function (on) { b.on = on; b.classList.toggle('on', on); label.textContent = on ? '멈추기' : '안내 듣기'; swapIcon(ic, on ? 'stop' : 'sound'); };
    return b;
  }
  // 지금 화면의 안내를 읽는다. byUser 면 화면이 맡긴 앞뒤 일(예: 낭독을 잠깐 멈췄다 잇기)도 한다
  function startGuide(byUser) {
    var text = guideText(), b = sayEl, hooks = byUser ? guideHooks : null;
    if (!text) { if (byUser) toast('이 화면에는 안내가 없습니다'); return false; }
    Voice.touch();
    if (hooks && hooks.before) hooks.before();
    var ok = Voice.say(text, function () { if (b) b.set(false); if (hooks && hooks.after) hooks.after(); });
    if (ok && b) b.set(true);
    return ok;
  }
  function speakGuide() { if (Voice.can() && guideNow) startGuide(false); }
  // 처음 한 번: 음성 안내를 켤지 묻는다
  function askVoice() {
    if (app.querySelector('.sheet.voice')) return;
    var box = h('div', { class: 'sheet voice', role: 'dialog', 'aria-modal': 'true', 'aria-label': '음성 안내' });
    function choose(v) { Voice.touch(); Voice.set('auto', v); box.remove(); if (v) speakGuide(); }
    var yes = h('button', { type: 'button', class: 'btn', onclick: function () { choose(true); } }, '네, 읽어 주세요');
    box.appendChild(h('div', null,
      h('h2', null, '화면을 소리로 설명해 드릴까요?'),
      h('p', null, '음성 안내를 켜면 화면이 바뀔 때마다 무엇을 하면 되는지 읽어 드립니다. 설정에서 언제든 바꿀 수 있습니다.'),
      yes, h('button', { type: 'button', class: 'btn line', onclick: function () { choose(false); } }, '아니요, 글로 볼게요')));
    app.appendChild(box);
  }
  var rafOn = false, lastT = 0;
  function frame(now) {
    if (!tickFn) { rafOn = false; return; }
    requestAnimationFrame(frame);
    var dt = Math.min((now - lastT) / 1000, 0.05) || 0; lastT = now;
    try { tickFn(now / 1000, dt); } catch (e) { if (window.console) console.error(e); tickFn = null; }
  }
  function render() {
    var my = ++run, p = parse(), full = location.hash, same = full === lastPath, keepScroll = 0;
    leaves.forEach(function (fn) { try { fn(); } catch (e) {} }); leaves = []; tickFn = null; sounds = {};
    Voice.stop();
    if (!me || !me.name) { if (p.path !== '/hello') { location.replace('#/hello'); return; } }
    else if (p.path === '/hello') { location.replace('#/today'); return; }
    if (same) { var sc = view.querySelector('.scroll'); if (sc) keepScroll = sc.scrollTop; } else closeSheets();
    clearTimeout(loadT);
    // 저장소가 바로 답하면 앞 화면에서 곧장 바뀐다. 늦어질 때만 "불러오는 중"을 보여 준다
    loadT = setTimeout(function () { if (my === run) { clear(view); view.appendChild(h('p', { class: 'loading', role: 'status' }, '불러오는 중입니다')); } }, 400);
    var ctx = {
      q: p.q, path: p.path, me: me, same: same,
      alive: function () { return my === run; },
      onLeave: function (fn) { if (my === run) leaves.push(fn); else fn(); },
      tick: function (fn) { if (my !== run) return; tickFn = fn; if (!rafOn) { rafOn = true; lastT = performance.now(); requestAnimationFrame(frame); } },
      later: function (fn, t) { return setTimeout(function () { if (my === run) fn(); }, t); },
      every: function (fn, t) { var id = setInterval(function () { if (my === run) fn(); else clearInterval(id); }, t); leaves.push(function () { clearInterval(id); }); return id; },
      // 화면 하나를 올린다.
      //   o.tab   아래 메뉴에서 켜질 자리('today'|'sermon'|'mine'|'settings'). 있으면 위 띠에 화면 이름이 나온다
      //   o.back  { href, label }  "뒤로" 단추. 있으면 화면 이름은 내용 맨 위에 나온다
      //   o.title 화면 이름,  o.body 내용,  o.bare 내용을 스크롤 상자에 넣지 않고 그대로 둔다(기도 시간)
      //   o.guide "안내 듣기"가 읽을 글(또는 글을 돌려주는 함수),  o.hooks {before, after},  o.auto=false 면 저절로 읽지 않는다
      page: function (o) {
        if (my !== run) return null;
        clearTimeout(loadT);
        guideNow = o.guide || null; guideHooks = o.hooks || null; sayEl = sayBtn();
        var titleEl = h('h1', { class: o.back ? 'ptitle' : null }, o.title || '',
          o.eyebrow ? h('span', { class: 'story-period', 'aria-hidden': 'true' }, '.') : null);
        var scroll = o.bare ? null : h('div', { class: 'scroll' + (same ? '' : ' fade') }, o.back && o.title ? titleEl : null, o.body);
        var bar = h('header', { class: 'bar' }, o.back ? h('a', { class: 'back', href: o.back.href }, icon('back'), h('span', null, o.back.label || '뒤로')) :
          o.eyebrow ? h('div', { class: 'bar-titles' }, h('time', { class: 'story-date', datetime: ymd(Date.now()) }, o.eyebrow), titleEl) : titleEl, sayEl);
        clear(view);
        view.appendChild(h('div', { class: 'screen' + (o.screenClass ? ' ' + o.screenClass : '') }, bar, o.bare ? o.body : scroll));
        if (o.tab) view.appendChild(tabsNav(o.tab));
        document.title = (o.title ? o.title + ' · ' : '') + '함께 기도해요';
        if (scroll && same) scroll.scrollTop = keepScroll;
        lastPath = full;
        if (me && me.name && Voice.st.auto === null && Voice.has()) askVoice();
        else if (o.auto !== false && !same) speakGuide();
        return { scroll: scroll, setTitle: function (t) { titleEl.textContent = t; }, setGuide: function (g) { guideNow = g; } };
      }
    };
    var hit = null, m = null;
    for (var i = 0; i < routes.length; i++) { m = routes[i].re.exec(p.path); if (m) { hit = routes[i]; break; } }
    if (!hit) { location.replace('#/today'); return; }
    Promise.resolve().then(function () { return hit.fn.apply(null, [ctx].concat(m.slice(1).map(function (x) { return x == null ? x : decodeURIComponent(x); }))); }).catch(function (e) {
      if (my !== run) return; if (window.console) console.error(e);
      var msg = (e && e.message) || '문제가 생겼습니다';
      ctx.page({ back: me && me.name ? { href: '#/today', label: '홈으로' } : null, title: '열지 못했습니다', auto: false,
        guide: '화면을 열지 못했습니다. ' + msg + '. 다시 해 보기 단추를 눌러 주세요.',
        body: [h('p', { class: 'lead' }, msg), h('div', { class: 'acts' },
          h('button', { type: 'button', class: 'btn', onclick: function () { render(); } }, '다시 해 보기'),
          window.STORE_KIND === 'firebase' && window.Views && Views.openFirebaseSetup ? h('button', { type: 'button', class: 'btn line', onclick: function () { Views.openFirebaseSetup(); } }, '파이어베이스 연결 살펴보기')
            : window.StoreConfig && StoreConfig.url && window.Views && Views.openSheetSetup ? h('button', { type: 'button', class: 'btn line', onclick: function () { Views.openSheetSetup(); } }, '구글 시트 연결 살펴보기') : null)] });
    });
  }
  function boot() {
    window.addEventListener('hashchange', render);
    return Store.init().then(function (u) { me = u; bootError = null; render(); }, function (e) { me = { id: '', name: '', isPastor: false }; bootError = e || new Error('저장소를 열지 못했습니다'); render(); });
  }

  window.UI = { h: h, add: add, clear: clear, $: $, icon: icon, swapIcon: swapIcon, storyScene: storyScene, still: still, clamp: clamp, two: two, mmss: mmss, ms: ms, hm: hm, clock: clock, clockHM: clockHM, sayTime: sayTime, md: md, ymd: ymd, day0: day0, dayDiff: dayDiff, dayWord: dayWord, when: when, longDay: longDay, rel: rel, iso: iso,
    monday: monday, periodKeys: periodKeys, periodLabel: periodLabel, UNIT_NAME: UNIT_NAME, DOW: DOW, daysText: daysText, textSec: textSec, durOf: durOf, readSec: readSec, durText: durText, safeUrl: safeUrl,
    toast: toast, oops: oops, ask: ask, sheet: sheet, chev: chev, sec: sec, group: group, row: row, field: field, seg: seg, sw: sw, dayPick: dayPick, select: select, ALARM_OPTS: ALARM_OPTS, playButton: playButton, recorder: recorder, soundSet: soundSet, soundBusy: soundBusy };
  window.App = { route: route, go: go, render: render, boot: boot, speakGuide: speakGuide,
    me: function () { return me; }, setMe: function (u) { me = u; }, bootError: function () { return bootError; }, clearBootError: function () { bootError = null; },
    setNewAlert: function (v) { newAlert = !!v; var a = view.querySelector('.tabs a[href="#/settings"]'), d = a && a.querySelector('.dot'); if (a && newAlert && !d) a.appendChild(h('i', { class: 'dot', role: 'img', 'aria-label': '새 알림 있음' })); if (d && !newAlert) d.remove(); },
    hasNewAlert: function () { return newAlert; } };
})();
