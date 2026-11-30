/* RemoteStore: API.md 의 약속을 구글 앱스 스크립트 웹앱(backend/Code.gs)으로 지키는 구현.
   APP_CONFIG.apiUrl 로 { action, token, args } 를 글(text/plain)로 보낸다. 사전 요청(preflight)을 피하려는 것이다.
   서버는 { ok:true, data } 또는 { ok:false, error, code? } 로 답하고, 실패는 Error(error) 로 reject 한다.
   로그인 화면은 없다. init 때 서버가 준 토큰을 이 기기(localStorage 'hamkke.c004.token')에 두고 모든 요청에 붙인다.
   기기나 브라우저를 바꾸면 다른 사람으로 본다.
   API.md 에 없는 보조 메서드: _listRoomPosts, _removePost (LocalStore 와 같은 뜻). _reset, _clearPastor 는 없다. */
(function () {
  'use strict';
  var P = 'hamkke.c004.', TOKEN_KEY = P + 'token', USER_KEY = P + 'user';
  var MAX_AUDIO_BYTES = 10 * 1024 * 1024;        // backend/Code.gs 의 MAX_AUDIO_BYTES 와 같은 값
  var TIMEOUT = 30000, TIMEOUT_AUDIO = 120000;
  var memToken = '', boot = null, audioMem = {}, audioKeys = [], audioWait = {};
  var S = {};

  function cfg() { return window.APP_CONFIG || {}; }
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || memToken; } catch (e) { return memToken; } }
  function setToken(t) { memToken = t || ''; try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  // 지난번에 받은 내 정보. 앱을 열 때 서버의 답을 기다리지 않고 바로 화면을 띄우는 데 쓴다
  function getUser() { try { var u = JSON.parse(localStorage.getItem(USER_KEY) || 'null'); return u && u.id ? u : null; } catch (e) { return null; } }
  function setUser(u) { try { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); } catch (e) {} }
  function tell(name, detail) { try { window.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) {} }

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
  function doInit() { return post('init', []).then(function (r) { setToken(r.token); setUser(r.user); return r.user; }); }
  // 첫 init 은 한 번만 보낸다(동시에 여러 요청이 나가도 사용자가 둘 생기지 않게). 실패하면 다음 요청 때 다시 한다.
  function ensure() {
    if (!boot) boot = doInit().catch(function (e) { boot = null; throw e; });
    return boot;
  }
  function call(action, args, timeoutMs) {
    // 이 기기에 표식(토큰)이 이미 있으면 init 의 답을 기다리지 않고 바로 보낸다 (요청 하나에 2초쯤 걸리므로 줄을 세우지 않는다)
    var first = getToken() ? post(action, args, timeoutMs) : ensure().then(function () { return post(action, args, timeoutMs); });
    return first.catch(function (e) {
      if (!e || e.code !== 'auth') throw e;
      // 서버가 이 기기를 모른다(시트를 새로 만든 경우 등). 새로 등록하고 한 번만 다시 한다.
      setToken(''); setUser(null); boot = null; dropAll();
      return ensure().then(function () { return post(action, args, timeoutMs); });
    });
  }

  // ---------- 읽은 것을 잠깐 기억해 두기 ----------
  // 구글 쪽은 요청 하나에 2초쯤 걸린다. 화면을 옮길 때마다 같은 것을 다시 받으면 매번 기다려야 하므로,
  // 읽은 결과를 이 화면이 열려 있는 동안 기억한다.
  //   FRESH 안쪽    : 기억한 것을 그대로 준다
  //   KEEP 안쪽     : 기억한 것을 바로 주고, 뒤에서 새로 받아 둔다. 달라졌으면 'store:fresh' 로 알려 화면이 고쳐 그리게 한다
  //   그보다 오래됨 : 새로 받는다
  // 내가 무언가를 쓰면 그 일과 얽힌 기억은 지운다 (AFTER 표). 기도 시간 진행, 채팅, 방장 음성 신호는 기억하지 않는다.
  var FRESH = 15000, KEEP = 10 * 60000;
  var READS = { listRooms: 1, getRoom: 1, listNotices: 1, listMyRequests: 1, listInbox: 1, listSessions: 1, getSession: 1, getChurch: 1, listAlerts: 1, listRoomPosts: 1 };
  var ALL = Object.keys(READS);
  var AFTER = {
    setName: ALL, leaveRoom: ALL,
    setPastor: [],
    createRoom: ['listRooms', 'listSessions', 'listAlerts'], joinRoom: ALL,
    updateRoom: ['listRooms', 'getRoom'], setRoomAlarm: ['listRooms', 'getRoom', 'listAlerts'],
    saveNotice: ['listNotices', 'listAlerts'], deleteNotice: ['listNotices', 'listAlerts'],
    createRequest: ['listMyRequests', 'listInbox', 'listRoomPosts'], removePost: ['listRoomPosts', 'listMyRequests'],
    saveSession: ['listSessions', 'getSession', 'listInbox', 'listMyRequests', 'listAlerts', 'listRooms', 'getRoom'],
    deleteSession: ['listSessions', 'getSession', 'listInbox', 'listMyRequests', 'listAlerts', 'listRooms', 'getRoom'],
    liveAction: ['listSessions', 'getSession', 'listMyRequests', 'listAlerts', 'listInbox'],
    saveGathering: ['getChurch', 'listAlerts'], saveSermon: ['getChurch', 'listAlerts'], deleteSermon: ['getChurch', 'listAlerts'],
    saveTheme: ['getChurch', 'listSessions', 'getSession'], deleteTheme: ['getChurch', 'listSessions', 'getSession'],
    amen: [], heartbeat: [], getLive: [], listChat: [], sendChat: [], rtcSend: [], rtcPoll: []
  };
  var mem = {}, epoch = 0;
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function dropAll() { mem = {}; epoch++; }
  function drop(names) { epoch++; Object.keys(mem).forEach(function (k) { if (names.indexOf(k.slice(0, k.indexOf(':'))) >= 0) delete mem[k]; }); }
  function fetchInto(k, action, args) {
    var c = mem[k];
    if (!c) {
      var keys = Object.keys(mem);
      if (keys.length >= 80) {   // 끝없이 쌓이지 않게, 가장 오래된 것부터 버린다
        keys.sort(function (x, y) { return (mem[x].at || 0) - (mem[y].at || 0); }).slice(0, 20).forEach(function (x) { if (!mem[x].wait) delete mem[x]; });
      }
      c = mem[k] = {};
    }
    if (c.wait) return c.wait;
    var gen = epoch;
    c.wait = call(action, args).then(function (d) {
      c.wait = null;
      if (gen === epoch && mem[k] === c) {
        var text = JSON.stringify(d), changed = c.has && c.text !== text;
        c.text = text; c.at = Date.now(); c.has = true;
        if (changed) tell('store:fresh', { action: action });
      }
      return d;
    }, function (e) { c.wait = null; if (mem[k] === c && !c.has) delete mem[k]; throw e; });
    return c.wait;
  }
  function read(action, args) {
    var k = action + ':' + JSON.stringify(args), c = mem[k];
    if (c && c.has) {
      var age = Date.now() - c.at;
      if (age < FRESH) return Promise.resolve(JSON.parse(c.text));
      if (age < KEEP) { fetchInto(k, action, args).then(null, function () {}); return Promise.resolve(JSON.parse(c.text)); }
    }
    return fetchInto(k, action, args).then(clone);
  }
  function write(action, args, timeoutMs) {
    return call(action, args, timeoutMs).then(function (d) {
      var names = AFTER[action]; if (!names) dropAll(); else if (names.length) drop(names);
      // 방을 돌려주는 쓰기는 그 답으로 방의 기억을 바로 채운다. 누른 뒤 화면이 다시 2초를 기다리지 않게
      if (d && d.id && d.joinMode && (action === 'updateRoom' || action === 'setRoomAlarm' || action === 'joinRoom' || action === 'createRoom')) {
        mem['getRoom:' + JSON.stringify([d.id])] = { text: JSON.stringify(d), at: Date.now(), has: true };
      }
      if (action === 'setName' || action === 'setPastor') setUser(d);
      return d;
    });
  }

  // ---------- 메서드 (이름과 인자는 API.md 그대로, 인자를 순서대로 args 에 담아 보낸다) ----------
  // 앱을 열 때: 지난번에 받은 내 정보가 있으면 그것으로 바로 시작하고, 서버에는 뒤에서 물어본다. 달라졌으면 'store:user' 로 알린다
  S.init = function () {
    var cached = getToken() ? getUser() : null, first = !boot, p = ensure();
    if (first && cached) {
      p.then(function (u) { if (u && (u.name !== cached.name || !!u.isPastor !== !!cached.isPastor || u.id !== cached.id)) tell('store:user', u); }, function () {});
      return Promise.resolve(cached);
    }
    return first ? p : p.then(doInit);
  };
  ['setName', 'setPastor',
    'listRooms', 'getRoom', 'createRoom', 'updateRoom', 'joinRoom', 'leaveRoom', 'setRoomAlarm',
    'listNotices', 'saveNotice', 'deleteNotice',
    'createRequest', 'listMyRequests', 'listInbox',
    'listSessions', 'getSession', 'saveSession', 'deleteSession',
    'getLive', 'liveAction', 'amen', 'heartbeat',
    'getChurch', 'saveGathering', 'saveSermon', 'deleteSermon', 'saveTheme', 'deleteTheme',
    'listChat', 'sendChat', 'rtcSend', 'rtcPoll',
    'listAlerts'].forEach(function (name) {
    S[name] = function () { var args = Array.prototype.slice.call(arguments); return READS[name] ? read(name, args) : write(name, args); };
  });
  S._listRoomPosts = function (roomId) { return read('listRoomPosts', [roomId]); };
  S._removePost = function (roomId, requestId) { return write('removePost', [roomId, requestId]); };
  // 기억해 둔 것을 모두 버린다 (시험과, 화면에서 "새로 받기"가 필요할 때)
  S._forget = dropAll;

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
