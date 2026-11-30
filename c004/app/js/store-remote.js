/* RemoteStore: API.md 의 약속을 구글 앱스 스크립트 웹앱(backend/Code.gs)으로 지키는 구현.
   APP_CONFIG.apiUrl 로 { action, token, args } 를 글(text/plain)로 보낸다. 사전 요청(preflight)을 피하려는 것이다.
   서버는 { ok:true, data } 또는 { ok:false, error, code? } 로 답하고, 실패는 Error(error) 로 reject 한다.
   로그인 화면은 없다. init 때 서버가 준 토큰을 이 기기(localStorage 'hamkke.c004.token')에 두고 모든 요청에 붙인다.
   기기나 브라우저를 바꾸면 다른 사람으로 본다.
   API.md 에 없는 보조 메서드: _listRoomPosts, _removePost (LocalStore 와 같은 뜻). _reset, _clearPastor 는 없다. */
(function () {
  'use strict';
  var P = 'hamkke.c004.', TOKEN_KEY = P + 'token';
  var MAX_AUDIO_BYTES = 10 * 1024 * 1024;        // backend/Code.gs 의 MAX_AUDIO_BYTES 와 같은 값
  var TIMEOUT = 30000, TIMEOUT_AUDIO = 120000;
  var memToken = '', boot = null, audioMem = {}, audioKeys = [], audioWait = {};
  var S = {};

  function cfg() { return window.APP_CONFIG || {}; }
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || memToken; } catch (e) { return memToken; } }
  function setToken(t) { memToken = t || ''; try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }

  // ---------- 서버와 주고받기 ----------
  function post(action, args, timeoutMs) {
    var url = cfg().apiUrl;
    if (!url) return Promise.reject(new Error('서버 주소가 정해지지 않았습니다'));
    var opt = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: action, token: getToken(), args: args || [] }), redirect: 'follow' };
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null, timer = 0, timedOut = false;
    if (ctrl) { opt.signal = ctrl.signal; timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs || TIMEOUT); }
    return fetch(url, opt).then(function (res) { return res.text(); }).then(function (text) {
      clearTimeout(timer);
      var r = null;
      try { r = JSON.parse(text); } catch (e) { r = null; }
      if (!r || typeof r !== 'object') throw new Error('서버의 답을 읽지 못했습니다. 잠시 뒤 다시 해 주세요');
      if (r.ok !== true) { var err = new Error(r.error || '문제가 생겼습니다. 다시 해 주세요'); err.code = r.code || ''; err.server = true; throw err; }
      return r.data;
    }, function () {
      clearTimeout(timer);
      throw new Error(timedOut ? '서버가 답하지 않습니다. 잠시 뒤 다시 해 주세요' : '서버에 닿지 못했습니다. 인터넷 연결을 확인해 주세요');
    });
  }
  function doInit() { return post('init', []).then(function (r) { setToken(r.token); return r.user; }); }
  // 첫 init 은 한 번만 보낸다(동시에 여러 요청이 나가도 사용자가 둘 생기지 않게). 실패하면 다음 요청 때 다시 한다.
  function ensure() {
    if (!boot) boot = doInit().catch(function (e) { boot = null; throw e; });
    return boot;
  }
  function call(action, args, timeoutMs) {
    return ensure().then(function () { return post(action, args, timeoutMs); }).catch(function (e) {
      if (!e || e.code !== 'auth') throw e;
      // 서버가 이 기기를 모른다(시트를 새로 만든 경우 등). 새로 등록하고 한 번만 다시 한다.
      setToken(''); boot = null;
      return ensure().then(function () { return post(action, args, timeoutMs); });
    });
  }

  // ---------- 메서드 (이름과 인자는 API.md 그대로, 인자를 순서대로 args 에 담아 보낸다) ----------
  S.init = function () { var first = !boot, p = ensure(); return first ? p : p.then(doInit); };
  ['setName', 'setPastor',
    'listRooms', 'getRoom', 'createRoom', 'updateRoom', 'joinRoom', 'leaveRoom', 'setRoomAlarm',
    'listNotices', 'saveNotice', 'deleteNotice',
    'createRequest', 'listMyRequests', 'listInbox',
    'listSessions', 'getSession', 'saveSession', 'deleteSession',
    'getLive', 'liveAction', 'amen', 'heartbeat',
    'getChurch', 'saveGathering', 'saveSermon', 'deleteSermon', 'saveTheme', 'deleteTheme',
    'listChat', 'sendChat', 'rtcSend', 'rtcPoll',
    'listAlerts'].forEach(function (name) {
    S[name] = function () { return call(name, Array.prototype.slice.call(arguments)); };
  });
  S._listRoomPosts = function (roomId) { return call('listRoomPosts', [roomId]); };
  S._removePost = function (roomId, requestId) { return call('removePost', [roomId, requestId]); };

  // ---------- 음성: base64 로 올리고 내려받는다 ----------
  var EXT = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm' };
  function typeOf(blob) {
    if (blob.type) return blob.type;
    var m = /\.([a-z0-9]+)$/i.exec(blob.name || '');
    return (m && EXT[m[1].toLowerCase()]) || 'audio/webm';
  }
  function bytesToB64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function blobToB64(blob) {
    if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then(function (buf) { return bytesToB64(new Uint8Array(buf)); });
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(String(fr.result).split(',')[1] || ''); };
      fr.onerror = function () { rej(new Error('음성을 읽지 못했습니다. 다시 녹음해 주세요')); };
      fr.readAsDataURL(blob);
    });
  }
  function b64ToBlob(b64, type) {
    var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: type });
  }
  // 한 번 받은 음성은 이 화면이 열려 있는 동안 기억해 둔다(같은 낭독을 다시 받지 않게). 오래된 것부터 버린다.
  function remember(id, blob) {
    if (!audioMem[id]) audioKeys.push(id);
    audioMem[id] = blob;
    while (audioKeys.length > 12) delete audioMem[audioKeys.shift()];
  }
  S.saveAudio = function (blob, o) {
    if (!blob || !blob.size) return Promise.reject(new Error('음성이 비어 있습니다. 다시 녹음해 주세요'));
    if (blob.size > MAX_AUDIO_BYTES) return Promise.reject(new Error('음성이 너무 깁니다. ' + Math.round(MAX_AUDIO_BYTES / 1048576) + 'MB 안쪽으로 올려 주세요'));
    var type = typeOf(blob), dur = (o && Number(o.durationSec)) || 0;
    return blobToB64(blob).then(function (b64) {
      return call('saveAudio', [{ base64: b64, mimeType: type, durationSec: dur }], TIMEOUT_AUDIO);
    }).then(function (r) {
      remember(r.audioId, blob.type ? blob : new Blob([blob], { type: type }));
      return { audioId: r.audioId };
    });
  };
  S.getAudio = function (audioId) {
    if (!audioId) return Promise.reject(new Error('음성이 없습니다'));
    if (audioMem[audioId]) return Promise.resolve(audioMem[audioId]);
    if (audioWait[audioId]) return audioWait[audioId];
    var p = call('getAudio', [audioId], TIMEOUT_AUDIO).then(function (r) {
      var blob = b64ToBlob(r.base64, r.mimeType || 'audio/webm');
      remember(audioId, blob);
      return blob;
    });
    audioWait[audioId] = p;
    function done() { delete audioWait[audioId]; }
    p.then(done, done);
    return p;
  };

  window.RemoteStore = S;
})();
