/* window.Store 를 고른다. 연결 주소가 있고 RemoteStore 가 실려 있으면 그것을, 아니면 LocalStore 를 쓴다.
   연결 주소는 두 곳에서 온다.
     1) 이 기기의 설정 화면에서 넣은 주소 (localStorage 'hamkke.c004.api')  — 먼저 쓴다
     2) config.js 의 APP_CONFIG.apiUrl                                      — 올릴 때 넣어 두면 모든 사람이 같은 시트를 쓴다
   window.StoreConfig 로 설정 화면이 주소를 확인하고 바꾼다. 주소를 바꾸면 화면을 새로 연다. */
(function () {
  'use strict';
  var cfg = window.APP_CONFIG = window.APP_CONFIG || {};
  var KEY = 'hamkke.c004.api', RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  var builtIn = String(cfg.apiUrl || '').trim(), saved = '';
  try { saved = String(localStorage.getItem(KEY) || '').trim(); } catch (e) {}
  if (saved && !RE.test(saved)) saved = '';
  if (saved) cfg.apiUrl = saved;

  var remote = !!(cfg.apiUrl && window.RemoteStore);
  window.Store = remote ? window.RemoteStore : window.LocalStore;
  window.STORE_KIND = remote ? 'remote' : 'local';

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
