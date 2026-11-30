/* window.Store 를 고른다. 고르는 순서:
     1) 파이어베이스 설정이 있으면            FirebaseStore  (js/store-firebase.js)
     2) 없고 구글 시트 연결 주소가 있으면      RemoteStore    (js/store-remote.js, 예전 방식)
     3) 둘 다 없으면                         LocalStore     (이 기기 안에만 저장)
   window.STORE_KIND 는 'firebase' | 'remote' | 'local'.

   파이어베이스 설정은 두 곳에서 온다.
     가) 이 기기의 설정 화면에서 넣은 것 (localStorage 'hamkke.c004.fb')   — 먼저 쓴다
     나) config.js 의 APP_CONFIG.firebase                                — 올릴 때 넣어 두면 모든 사람이 같은 곳을 쓴다
   구글 시트 연결 주소도 두 곳에서 온다: 이 기기의 설정(localStorage 'hamkke.c004.api') 먼저, 그다음 APP_CONFIG.apiUrl.

   window.FirebaseConfig 와 window.StoreConfig 로 설정 화면이 확인하고 바꾼다. 바꾸면 화면을 새로 연다. */
(function () {
  'use strict';
  var cfg = window.APP_CONFIG = window.APP_CONFIG || {};

  // ---------- 구글 시트 연결 주소 (예전 방식) ----------
  var KEY = 'hamkke.c004.api', RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  var builtIn = String(cfg.apiUrl || '').trim(), saved = '';
  try { saved = String(localStorage.getItem(KEY) || '').trim(); } catch (e) {}
  if (saved && !RE.test(saved)) saved = '';
  if (saved) cfg.apiUrl = saved;

  // ---------- 파이어베이스 설정 ----------
  var FB_KEY = 'hamkke.c004.fb', FB_KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  var LOCAL_HOST = /^(127\.0\.0\.1|localhost):\d{2,5}$/;
  // 필요한 값만 골라 담는다. 모양이 맞지 않으면 null
  function clean(o) {
    if (!o || typeof o !== 'object') return null;
    var out = {};
    FB_KEYS.forEach(function (k) { if (typeof o[k] === 'string' && o[k].trim() && o[k].length < 300) out[k] = o[k].trim(); });
    if (!/^[\w-]{10,}$/.test(out.apiKey || '') || !/^[a-z0-9][a-z0-9-]{2,60}$/.test(out.projectId || '') || !/^[\w:.-]{6,}$/.test(out.appId || '')) return null;
    // 시험할 때만 쓰는 항목: 이 컴퓨터에서 도는 에뮬레이터에 붙인다. 이 컴퓨터 주소가 아니면 받지 않는다
    var e = o.emulator;
    if (e && typeof e === 'object' && LOCAL_HOST.test(String(e.firestore || '')) && LOCAL_HOST.test(String(e.auth || '').replace(/^http:\/\//, ''))) {
      out.emulator = { firestore: String(e.firestore), auth: 'http://' + String(e.auth).replace(/^http:\/\//, '') };
    }
    return out;
  }
  // 파이어베이스 콘솔이 보여 주는 글( const firebaseConfig = { apiKey: "...", ... }; )을 통째로 붙여 넣어도, JSON 을 넣어도 읽는다.
  // 글을 코드로 돌리지 않고, 필요한 이름의 값만 찾아낸다
  function parse(text) {
    text = String(text || '').trim();
    if (!text) throw new Error('파이어베이스 설정값을 붙여 넣어 주세요');
    if (text.length > 5000) throw new Error('붙여 넣은 글이 너무 깁니다. firebaseConfig 부분만 붙여 넣어 주세요');
    var raw = null;
    try { raw = JSON.parse(text); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') {
      raw = {};
      FB_KEYS.forEach(function (k) {
        var m = new RegExp('(?:^|[^\\w])["\']?' + k + '["\']?\\s*:\\s*(["\'`])([^"\'`\\r\\n]*)\\1').exec(text);
        if (m) raw[k] = m[2];
      });
    }
    var missing = ['apiKey', 'projectId', 'appId'].filter(function (k) { return typeof raw[k] !== 'string' || !raw[k].trim(); });
    if (missing.length) throw new Error('설정값에서 ' + missing.join(', ') + ' 을(를) 찾지 못했습니다. 파이어베이스 콘솔의 firebaseConfig 글을 { 부터 } 까지 통째로 붙여 넣어 주세요');
    var out = clean(raw);
    if (!out) throw new Error('설정값의 모양이 맞지 않습니다. 파이어베이스 콘솔에서 다시 복사해 붙여 넣어 주세요');
    return out;
  }
  var fbBuilt = clean(cfg.firebase), fbSaved = null;
  try { fbSaved = clean(JSON.parse(localStorage.getItem(FB_KEY) || 'null')); } catch (e) { fbSaved = null; }
  var fb = fbSaved || fbBuilt;
  cfg.firebase = fb || null;

  // ---------- 고르기 ----------
  var kind = fb && window.FirebaseStore ? 'firebase' : (cfg.apiUrl && window.RemoteStore ? 'remote' : 'local');
  window.Store = kind === 'firebase' ? window.FirebaseStore : kind === 'remote' ? window.RemoteStore : window.LocalStore;
  window.STORE_KIND = kind;

  window.FirebaseConfig = {
    value: fb || null,            // 지금 쓰는 설정 (없으면 null)
    fromDevice: !!fbSaved,        // true 면 이 기기의 설정에서 넣은 것
    builtIn: fbBuilt || null,     // config.js 에 들어 있던 것
    parse: parse,
    // 그 설정으로 익명 로그인이 되는지, 데이터베이스와 규칙이 준비됐는지 살펴본다. 안 되면 무엇을 고칠지 적힌 Error 로 reject
    test: function (c) {
      c = clean(c);
      if (!c) return Promise.reject(new Error('설정값의 모양이 맞지 않습니다'));
      if (!window.FirebaseStore || !window.FirebaseStore._test) return Promise.reject(new Error('파이어베이스에 연결하는 코드를 불러오지 못했습니다. 화면을 새로 열어 주세요'));
      return window.FirebaseStore._test(c);
    },
    // 설정을 이 기기에 적어 두고 화면을 새로 연다
    set: function (c) {
      c = clean(c);
      if (!c) throw new Error('설정값의 모양이 맞지 않습니다');
      try { localStorage.setItem(FB_KEY, JSON.stringify(c)); } catch (e) { throw new Error('이 브라우저에서는 설정을 저장할 수 없습니다'); }
      location.reload();
    },
    // 이 기기에 적어 둔 설정을 지운다. config.js 에 설정이 있으면 그쪽으로, 없으면 구글 시트나 이 기기 안 저장으로 돌아간다
    clear: function () { try { localStorage.removeItem(FB_KEY); } catch (e) {} location.reload(); }
  };

  function valid(u) { return RE.test(String(u || '').trim()); }
  window.StoreConfig = {
    url: cfg.apiUrl || '',        // 지금 쓰는 주소 ('' 이면 이 기기 안에만 저장)
    fromDevice: !!saved,          // true 면 이 기기의 설정에서 넣은 주소
    builtIn: builtIn,             // config.js 에 들어 있던 주소
    valid: valid,
    // 주소가 "함께 기도해요" 창구인지 물어본다. 맞으면 서버가 돌려준 한 줄(준비 상태)을 준다
    test: function (u) {
      u = String(u || '').trim();
      if (!valid(u)) return Promise.reject(new Error('주소 모양이 맞지 않습니다. https://script.google.com/macros/s/ 로 시작하고 /exec 로 끝나야 합니다'));
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null, timer = 0, opt = { method: 'GET', redirect: 'follow' };
      if (ctrl) { opt.signal = ctrl.signal; timer = setTimeout(function () { ctrl.abort(); }, 20000); }
      return fetch(u, opt).then(function (res) { return res.text(); }).then(function (text) {
        clearTimeout(timer);
        if (text.indexOf('함께 기도해요') < 0) throw new Error('이 주소는 함께 기도해요 창구가 아닙니다. 웹 앱 주소를 다시 확인해 주세요');
        return { ok: true, note: text.slice(0, 200), ready: text.indexOf('setup') < 0 };
      }, function () { clearTimeout(timer); throw new Error('주소에 닿지 못했습니다. 인터넷 연결과, 웹 앱의 액세스 권한이 "모든 사용자"인지 확인해 주세요'); });
    },
    // 주소를 이 기기에 적어 두고 화면을 새로 연다
    set: function (u) {
      u = String(u || '').trim();
      if (!valid(u)) throw new Error('주소 모양이 맞지 않습니다');
      try { localStorage.setItem(KEY, u); } catch (e) { throw new Error('이 브라우저에서는 주소를 저장할 수 없습니다'); }
      location.reload();
    },
    // 이 기기에 적어 둔 주소를 지운다. config.js 에 주소가 있으면 그쪽으로, 없으면 이 기기 안 저장으로 돌아간다
    clear: function () { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); }
  };
})();
