/* Prefs: 이 기기에서 고른 보기 설정(화면 모드 · 글씨 크기 · 글씨 모양 · 음성 안내)을 localStorage 'hamkke.c004.ui.*' 에 둔다.
   Voice: 음성 안내. 기기에 들어 있는 한국어 음성(speechSynthesis)으로 읽는다. 서버도, 미리 만든 녹음도 필요 없다.
     Voice.say(글, done)  글을 읽는다. 다 읽으면 done(true), 못 읽었거나 중간에 끊기면 done(false) 를 한 번 부른다
     Voice.stop()         읽기를 멈춘다 (다른 소리가 시작되거나 화면이 바뀔 때)
     Voice.can()          음성 안내가 켜져 있고, 사용자가 화면을 한 번이라도 눌렀는가 (그래야 브라우저가 소리를 내 준다) */
(function () {
  'use strict';
  var KEY = 'hamkke.c004.ui.';
  function load(k, d) { try { var v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} }

  var SIZES = [['보통', 20], ['크게', 23], ['아주 크게', 26]];
  var FONTS = [['부리', 'buri'], ['둥근', 'round'], ['고딕', 'gothic']];
  var MODES = [['기본 모드', 'basic'], ['어르신 모드', 'senior']];
  var chosenMode = null;
  function mode() { return (chosenMode || load('mode', 'basic')) === 'senior' ? 'senior' : 'basic'; }
  function setMode(v) { chosenMode = v === 'senior' ? 'senior' : 'basic'; save('mode', chosenMode); }
  function size() { var v = Number(load('size', 20)); return SIZES.some(function (s) { return s[1] === v; }) ? v : 20; }
  function font() { var d = mode() === 'senior' ? 'buri' : 'gothic', v = load('font', d); return FONTS.some(function (f) { return f[1] === v; }) ? v : d; }
  function apply() {
    var root = document.documentElement, senior = mode() === 'senior';
    root.setAttribute('data-mode', mode());
    root.setAttribute('data-font', font());
    root.style.fontSize = (size() - (senior ? 0 : 4)) + 'px';
    var color = document.querySelector('meta[name="theme-color"]');
    if (color) color.content = senior ? '#F6F4EF' : '#FBF1E5';
  }
  apply();
  window.Prefs = { load: load, save: save, apply: apply, mode: mode, setMode: setMode, size: size, font: font, SIZES: SIZES, FONTS: FONTS, MODES: MODES };

  var synth = window.speechSynthesis || null, token = 0, keep = [], cur = null, touched = false;
  var auto = load('voice', null);
  var st = { auto: auto === true ? true : auto === false ? false : null, slow: load('slow', true) !== false, speaking: false };
  function ko() { var v = synth ? synth.getVoices() : [], i; for (i = 0; i < v.length; i++) if (/^ko/i.test(v[i].lang)) return v[i]; return null; }
  if (synth) { try { synth.getVoices(); } catch (e) {} }   // 음성 목록은 처음 물어본 뒤에야 채워지는 브라우저가 있다
  // 읽기 하나가 끝났음을 알린다. 끊긴 경우에는 한 박자 늦게 알려서, 알림을 받은 쪽이 곧바로 다시 읽기를 시작해도 서로 엉키지 않게 한다
  function finish(ok, later) {
    var c = cur; cur = null; st.speaking = false;
    if (!c || !c.done) return;
    if (later) setTimeout(function () { c.done(ok); }, 0); else c.done(ok);
  }
  function stop() { token++; keep = []; if (synth) { try { synth.cancel(); } catch (e) {} } finish(false, true); }
  // 긴 글은 문장으로 잘라 차례로 읽는다 (한 번에 길게 읽히면 중간에 끊기는 브라우저가 있다)
  function say(text, done) {
    stop();
    if (!synth || !window.SpeechSynthesisUtterance) { if (done) done(false); return false; }
    var my = token, parts = String(text == null ? '' : text).replace(/([.!?。])\s+/g, '$1|').split(/[|\n]+/).filter(function (p) { return p.trim(); }), v = ko();
    if (!parts.length) { if (done) done(false); return false; }
    st.speaking = true; cur = { done: done };
    parts.forEach(function (p, i) {
      var u = new SpeechSynthesisUtterance(p.trim()); u.lang = 'ko-KR'; if (v) u.voice = v; u.rate = st.slow ? 0.82 : 1;
      if (i === parts.length - 1) u.onend = function () { if (my !== token) return; keep = []; finish(true); };
      u.onerror = function () { if (my !== token) return; token++; keep = []; try { synth.cancel(); } catch (e) {} finish(false); };
      keep.push(u); synth.speak(u);
    });
    return true;
  }
  function touch() { touched = true; }
  // 브라우저는 사용자가 한 번 누른 뒤에야 소리를 내게 해 준다
  document.addEventListener('pointerdown', touch, true);
  document.addEventListener('keydown', touch, true);
  document.addEventListener('click', touch, true);
  window.addEventListener('pagehide', function () { stop(); });

  window.Voice = { st: st, say: say, stop: stop, touch: touch,
    has: function () { return !!(synth && window.SpeechSynthesisUtterance); },
    can: function () { return st.auto === true && touched && !!synth; },
    set: function (k, v) { st[k] = v; save(k === 'auto' ? 'voice' : k, v); } };
})();
