/* FirebaseStore: API.md 의 약속을 파이어베이스(Firestore + 익명 로그인)로 지키는 구현.
   서버가 따로 없다. 누가 무엇을 읽고 쓸 수 있는지는 backend-firebase/firestore.rules 가 정하고,
   기도 순서의 "지금 읽는 자리" 같은 계산은 이 기기에서 한다(서버 시각과 기기 시각의 차이를 재어 둔다).

   SDK 는 설정(APP_CONFIG.firebase)이 있을 때에만, 처음 쓰는 순간에 gstatic 에서 불러온다 (compat 빌드, 버전 고정).
   로그인 화면은 없다. 익명 로그인의 uid 가 사용자 id 이고, 기기나 브라우저를 바꾸면 다른 사람으로 본다.

   빠르게 하려고
     - 자주 보는 것(방 목록, 내가 등록한 방, 그 방들의 기도 시간, 교회 모임·설교·주제)은 실시간 듣기로 받아 두고 읽을 때 바로 준다.
       남이 바꾸면 'store:fresh' 로 알려 화면이 고쳐 그리게 한다.
     - 방장의 신청함도 듣기로 받아 둔다. 가끔 보는 것(공지, 올라온 영상, 내 기도의 상태)은 읽은 것을 잠깐 기억했다가 바로 주고 뒤에서 새로 받는다.
     - 기도 시간 진행, 채팅, 방장 음성 신호는 듣기로 바로 받는다: watchLive, watchChat, rtcPoll.

   기도 시간의 id 는 "방id_문서id" 이다 (기도 시간이 방 아래에 놓이므로, id 만 받아도 어느 방인지 알 수 있게).
   API.md 에 없는 보조 메서드: _listRoomPosts, _removePost (LocalStore 와 같은 뜻), watchLive, watchChat, _forget, _stop. */
(function () {
  'use strict';
  var W = window;
  var SDK = '13.4.0', CDN = 'https://www.gstatic.com/firebasejs/' + SDK + '/';
  var MIN = 60000, DAY = 86400000;
  var PEOPLE_WINDOW_MS = 45000;      // 이 시간 안에 "함께하는 표시"를 적은 사람을 지금 함께하는 사람으로 센다
  var BEAT_MS = 25000;               // 함께하는 표시를 다시 적는 간격
  var COUNT_MS = 15000;              // 사람 수를 다시 세는 간격 (셀 때마다 읽기 2번: 집계 1 + 규칙이 등록을 확인하는 1)
  var VOICE_SEEN_MS = 10000;         // 방장이 "보내는 중" 표시를 새로 적는 간격
  var VOICE_QUIET_MS = 25000;        // 방장 쪽 소식이 이만큼 끊기면 보내기가 멈춘 것으로 본다
  var RTC_MSG_TTL_MS = 180000;       // 연결 신호를 맡아 두는 시간
  var RTC_SDP_MAX = 20000;
  var ROLL_AFTER_MS = 3 * 3600000;   // 반복 기도 시간을 시작하지 않고 이만큼 지나면 다음 회차로 넘겨 보여 준다
  var STALE_LIVE_MS = 3 * 3600000;   // 낭독이 다 끝나고 이만큼 지나도 마치지 않았으면 마친 것으로 보여 준다
  var RECENT_DAYS = 15;              // 마친 기도 시간을 듣기로 받아 두는 범위
  var CHAT_PAGE = 50, CHAT_KEEP_DAYS = 90;
  var MAX_AUDIO_BYTES = 5 * 1024 * 1024, CHUNK_BYTES = 700 * 1024;
  var WRITE_WAIT = 20000, AUDIO_WAIT = 90000, READY_WAIT = 20000;
  var FRESH = 5000, KEEP = 10 * 60000;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'], UNITS = ['year', 'month', 'week'];
  var CFG_KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  var DEFAULT_GATHERINGS = [   // 처음 쓰는 교회에 보여 주는 모임 넷. 꺼 둔 채로 시작하고, 목사님이 고치면 그때 저장한다
    { id: 'g-daily', type: 'daily', name: '매일 묵상', days: [0, 1, 2, 3, 4, 5, 6], time: '06:00', alarmBeforeMin: 0, on: false, ord: 0 },
    { id: 'g-wed', type: 'wed', name: '수요예배', days: [3], time: '19:30', alarmBeforeMin: 30, on: false, ord: 1 },
    { id: 'g-fri', type: 'fri', name: '금요기도회', days: [5], time: '21:00', alarmBeforeMin: 30, on: false, ord: 2 },
    { id: 'g-sun', type: 'sun', name: '주일예배 준비', days: [0], time: '10:20', alarmBeforeMin: 40, on: false, ord: 3 }
  ];

  function noop() {}
  function fail(msg, code) { var e = new Error(msg); e.user = true; if (code) e.code = code; throw e; }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function str(x) { return String(x === null || x === undefined ? '' : x).trim(); }
  function hasVal(x) { return x !== null && x !== undefined && x !== ''; }
  function two(n) { return ('0' + n).slice(-2); }
  function cap(s, max, label) { if (s.length > max) fail(label + '은(는) ' + max + '자까지 적을 수 있습니다'); return s; }
  function num(x, min, max, dflt) { var n = Number(x); if (!isFinite(n)) n = dflt; return Math.max(min, Math.min(max, n)); }
  function daysOf(a) {
    var out = [];
    (Array.isArray(a) ? a : []).forEach(function (x) { var n = Number(x); if (n >= 0 && n <= 6 && n === Math.floor(n) && out.indexOf(n) < 0) out.push(n); });
    return out.sort();
  }
  function urlOf(x, label) {
    var u = str(x); if (!u) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(u) || u.length > 500) fail(label + '를 다시 확인해 주세요');
    return u;
  }
  function youtubeOf(x) {
    var u = str(x); if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    if (!/^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be)\/[^\s"'<>]*$/i.test(u) || u.length > 500) fail('유튜브 주소를 붙여 넣어 주세요');
    return u;
  }
  // 시각은 이 기기의 시간대로 적는다 (LocalStore 와 같다)
  function iso(ms) {
    var d = new Date(ms), o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-'; o = Math.abs(o);
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()) + s + two(Math.floor(o / 60)) + ':' + two(o % 60);
  }
  function timeMs(x) { return typeof x === 'number' ? x : new Date(x).getTime(); }
  function ymd(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function monday(d) { d = new Date(d); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; }
  function periodKeys(ms) { var d = new Date(ms); return { year: String(d.getFullYear()), month: d.getFullYear() + '-' + two(d.getMonth() + 1), week: ymd(monday(d)) }; }
  function hm(ms) { var d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function mdhm(ms) { var d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm(ms); }
  function rid() { return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); }
  function splitId(id) { id = str(id); var i = id.indexOf('_'); return i > 0 && i < id.length - 1 && id.length <= 80 && id.indexOf('/') < 0 ? { room: id.slice(0, i), doc: id.slice(i + 1) } : null; }
  function tell(name, detail) { try { W.dispatchEvent(new W.CustomEvent(name, { detail: detail })); } catch (e) {} }
  function timeout(p, ms) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { var e = new Error('서버가 답하지 않습니다. 잠시 뒤 다시 해 주세요'); e.user = true; rej(e); }, ms || WRITE_WAIT);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  // 파이어베이스가 준 오류를 사용자에게 보여 줄 문장으로 바꾼다
  function nice(e) {
    if (e && e.user) return e;
    var code = String((e && e.code) || ''), msg = '문제가 생겼습니다. 다시 해 주세요';
    if (/permission-denied/.test(code)) msg = '할 수 있는 권한이 없습니다. 방을 등록했는지 확인하고 다시 해 주세요';
    else if (/unavailable|deadline-exceeded|network-request-failed|failed to fetch/i.test(code + ' ' + ((e && e.message) || ''))) msg = '서버에 닿지 못했습니다. 인터넷 연결을 확인해 주세요';
    else if (/resource-exhausted|quota/.test(code)) msg = '오늘 쓸 수 있는 양을 다 썼습니다. 내일 다시 해 주세요';
    else if (/operation-not-allowed|admin-restricted-operation/.test(code)) msg = '익명 로그인이 꺼져 있습니다. 파이어베이스 설치 안내의 "익명 로그인 켜기"를 확인해 주세요';
    else if (/api-key|invalid-api-key/.test(code)) msg = '파이어베이스 설정값(apiKey)이 맞지 않습니다. 설정의 파이어베이스 연결을 확인해 주세요';
    else if (W.console) W.console.error(e);
    var out = new Error(msg); out.user = true; out.cause = e; return out;
  }

  // ---------- SDK 불러오기 (설정이 있어 실제로 쓸 때에만) ----------
  var sdkWait = null;
  function script(src) {
    return new Promise(function (res, rej) {
      var s = W.document.createElement('script'); s.src = src; s.async = false;
      s.onload = function () { res(); }; s.onerror = function () { s.remove(); rej(new Error('load')); };
      W.document.head.appendChild(s);
    });
  }
  function loadSdk() {
    if (W.firebase && W.firebase.firestore && W.firebase.auth) return Promise.resolve(W.firebase);
    if (!sdkWait) {
      sdkWait = script(CDN + 'firebase-app-compat.js')
        .then(function () { return Promise.all([script(CDN + 'firebase-auth-compat.js'), script(CDN + 'firebase-firestore-compat.js')]); })
        .then(function () { if (!(W.firebase && W.firebase.firestore && W.firebase.auth)) throw new Error('load'); return W.firebase; })
        .catch(function () { sdkWait = null; var e = new Error('파이어베이스를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요'); e.user = true; throw e; });
    }
    return sdkWait;
  }
  function pickConfig(c) { var o = {}; CFG_KEYS.forEach(function (k) { if (c && typeof c[k] === 'string' && c[k]) o[k] = c[k]; }); return o; }
  function useEmulator(c, auth, db) {
    var e = c && c.emulator; if (!e) return;
    if (e.auth) auth.useEmulator(e.auth, { disableWarnings: true });
    if (e.firestore) { var p = String(e.firestore).split(':'); db.useEmulator(p[0], Number(p[1])); }
  }

  function make(opts) {
    opts = opts || {};
    var S = {}, fb = null, app = null, auth = null, db = null, FV = null;
    var uid = '', me = null, bootP = null, meP = null, offset = 0, offsetAt = 0, stopped = false;
    var USER_KEY = 'hamkke.c004.fbuser';

    function config() { return opts.config || (W.APP_CONFIG && W.APP_CONFIG.firebase) || null; }
    function now() { return Math.round(Date.now() + offset); }
    function getUser() { try { var u = JSON.parse(W.localStorage.getItem(USER_KEY) || 'null'), c = config(); return u && u.id && c && u.pid === c.projectId ? u : null; } catch (e) { return null; } }
    function setUser(u) { try { var c = config(); W.localStorage.setItem(USER_KEY, JSON.stringify({ pid: c && c.projectId, id: u.id, name: u.name, isPastor: !!u.isPastor })); } catch (e) {} }
    function userView() { return { id: uid, name: (me && me.name) || '', isPastor: !!(me && me.isPastor) }; }
    function myName() { return (me && me.name) || ''; }

    // ---------- 시작: SDK, 익명 로그인 ----------
    function boot() {
      if (bootP) return bootP;
      bootP = loadSdk().then(function (f) {
        var c = config();
        if (!c || !c.projectId || !c.apiKey) fail('파이어베이스 설정이 없습니다. 설정의 파이어베이스 연결에서 넣어 주세요');
        fb = f; FV = f.firestore.FieldValue;
        var name = opts.appName || '[DEFAULT]', found = null;
        f.apps.forEach(function (a) { if (a.name === name) found = a; });
        app = found || f.initializeApp(pickConfig(c), name);
        auth = app.auth(); db = app.firestore();
        if (!found) useEmulator(c, auth, db);
        return new Promise(function (res, rej) { var un = auth.onAuthStateChanged(function (u) { un(); res(u); }, rej); });
      }).then(function (u) { return u || auth.signInAnonymously().then(function (r) { return r.user; }); })
        .then(function (u) { uid = u.uid; stopped = false; startTimers(); })
        .catch(function (e) { bootP = null; throw nice(e); });
      return bootP;
    }
    // 내 정보를 읽으면서 서버 시각과 이 기기 시각의 차이도 잰다: 서버 시각을 적게 한 문서를 곧바로 다시 읽는다
    function loadMe() {
      if (meP) return meP;
      meP = boot().then(function () {
        var ref = db.doc('users/' + uid), t0 = Date.now();
        return timeout(ref.set({ seenAt: FV.serverTimestamp() }, { merge: true })).then(function () {
          var t1 = Date.now();
          return Promise.all([ref.get({ source: 'server' }), db.doc('pastors/' + uid).get()]).then(function (r) {
            var d = r[0].data() || {}, at = d.seenAt;
            if (at && at.toMillis) { offset = at.toMillis() - (t0 + t1) / 2; offsetAt = Date.now(); }
            me = { name: typeof d.name === 'string' ? d.name : '', isPastor: r[1].exists };
            setUser(userView());
            return userView();
          });
        });
      }).catch(function (e) {
        meP = null;
        // 내 문서조차 못 쓰면 규칙이 아직 없는 것이다 (프로덕션 모드로 만든 데이터베이스는 처음에 모두 막혀 있다)
        if (e && !e.user && /permission-denied/.test(String(e.code))) { var x = new Error('파이어베이스 규칙이 아직 게시되지 않았습니다. 설치 안내의 "규칙 붙여 넣기"를 확인해 주세요'); x.user = true; throw x; }
        throw nice(e);
      });
      return meP;
    }
    function ready() { return loadMe(); }

    // ---------- 실시간 듣기 ----------
    function listen(ref, apply, meta) {
      var s = { dead: false, first: true, at: Date.now(), stop: noop }, res, rej;
      s.ready = new Promise(function (a, b) { res = a; rej = b; });
      s.ready.catch(noop);
      function onNext(snap) { var was = s.first; try { apply(snap, was); } catch (e) { if (W.console) W.console.error(e); } if (was) { s.first = false; res(); } }
      function onErr(e) { s.dead = true; if (s.first) { s.first = false; rej(e); } }
      s.stop = meta ? ref.onSnapshot({ includeMetadataChanges: true }, onNext, onErr) : ref.onSnapshot(onNext, onErr);
      return s;
    }
    var freshT = 0;
    function fresh(what) { if (stopped) return; clearTimeout(freshT); freshT = setTimeout(function () { tell('store:fresh', { action: what }); }, 50); }

    var subs = {}, rooms = {}, myRooms = {}, privs = {}, pendingJoin = {};
    var gatherings = [], sermons = [], themes = [], myReqs = [], sigs = {};
    function changed(key, value) { var t = JSON.stringify(value); if (sigs[key] === t) return false; sigs[key] = t; return true; }
    function docsOf(snap) { var out = []; snap.forEach(function (d) { var x = d.data({ serverTimestamps: 'estimate' }); x.id = d.id; out.push(x); }); return out; }
    var DEFS = {
      rooms: function () {
        return listen(db.collection('rooms'), function (snap, first) {
          var m = {}; snap.forEach(function (d) { m[d.id] = d.data(); }); rooms = m;
          if (changed('rooms', m) && !first) fresh('listRooms');
        });
      },
      mine: function () {
        return listen(db.collection('users/' + uid + '/rooms'), function (snap, first) {
          var m = {}; snap.forEach(function (d) { m[d.id] = d.data(); }); myRooms = m;
          Object.keys(RS).forEach(function (id) { if (!m[id]) stopRoom(id); });
          // 방의 속은 내 등록이 서버에 닿은 뒤에 듣기 시작한다 (먼저 물으면 규칙이 막는다)
          if (!snap.metadata.hasPendingWrites) Object.keys(m).forEach(function (id) { if (!pendingJoin[id]) roomSub(id); });
          if (changed('mine', m) && !first) fresh('listRooms');
        }, true);
      },
      gatherings: function () {
        return listen(db.collection('gatherings'), function (snap, first) {
          gatherings = docsOf(snap).sort(function (a, b) { return (a.ord || 0) - (b.ord || 0); });
          if (changed('gatherings', gatherings) && !first) fresh('getChurch');
        });
      },
      sermons: function () {
        return listen(db.collection('sermons').orderBy('dateMs', 'desc').limit(40), function (snap, first) {
          sermons = docsOf(snap);
          if (changed('sermons', sermons) && !first) fresh('getChurch');
        });
      },
      themes: function () {   // 지난해부터의 주제만 받는다 (해마다 60개쯤 쌓이므로)
        return listen(db.collection('themes').where('periodKey', '>=', String(new Date().getFullYear() - 1)), function (snap, first) {
          themes = docsOf(snap);
          if (changed('themes', themes) && !first) fresh('getChurch');
        });
      },
      myReqs: function () {
        return listen(db.collection('users/' + uid + '/requests').orderBy('createdAt', 'desc').limit(100), function (snap, first) {
          myReqs = docsOf(snap);
          if (changed('myReqs', myReqs) && !first) fresh('listMyRequests');
        });
      }
    };
    function need(name) {
      var s = subs[name];
      if (s && s.dead && Date.now() - s.at > 3000) { try { s.stop(); } catch (e) {} s = null; }
      if (!s) s = subs[name] = DEFS[name]();
      return s.ready;
    }
    function needAll(names) { return Promise.all(names.map(need)); }

    // 내가 등록한 방마다: 초대 코드·통화 주소, 열려 있는 기도 시간, 요즈음의 기도 시간
    var RS = {};
    function roomSub(id) {
      var r = RS[id];
      if (r && r.dead && Date.now() - r.at > 3000) { stopRoom(id); r = null; }
      if (r) return r;
      r = RS[id] = { byId: {}, kO: {}, kR: {}, dead: false, at: Date.now(), sig: '', step: {} };
      var base = db.collection('rooms').doc(id);
      function apply(mine, other) {
        return function (snap, first) {
          var touched = [];
          snap.docChanges().forEach(function (ch) {
            var sid = ch.doc.id; touched.push(sid);
            if (ch.type === 'removed') { delete r[mine][sid]; if (!r[other][sid]) delete r.byId[sid]; }
            else { r[mine][sid] = 1; r.byId[sid] = ch.doc.data(); }
          });
          if (RS[id] !== r) return;
          touched.forEach(function (sid) {
            // 시작, 넘기기, 마침처럼 모두가 함께 받는 순간에는 사람 수도 다시 센다 (들어와 있는 화면에서만)
            var d = r.byId[sid], key = d ? d.status + '|' + (d.live ? d.live.index + '|' + d.live.startedAt : '') : '', apiId = id + '_' + sid;
            if (r.step[sid] !== undefined && r.step[sid] !== key && d && d.status !== 'ended' && beat[apiId] && ppl[apiId] && Date.now() - ppl[apiId].at > 3000) recount(apiId, true);
            r.step[sid] = key;
            fire(apiId);
          });
          // 화면 목록에 보이는 것이 달라졌을 때만 알린다 (진행 자리나 방장 음성 표시가 바뀐 것은 기도 시간 화면만 안다)
          var sig = JSON.stringify(Object.keys(r.byId).sort().map(function (sid) { var d = r.byId[sid]; return [sid, d.status, d.startMs, (d.topics || []).map(function (t) { return t.title; }), d.repeatDays, d.live && d.live.people]; }));
          if (sig !== r.sig) { r.sig = sig; if (!first) fresh('listSessions'); }
        };
      }
      function watchDead(s) { s.ready.catch(function () { r.dead = true; }); return s; }
      r.priv = watchDead(listen(base.collection('private').doc('info'), function (snap, first) { privs[id] = snap.exists ? snap.data() : null; if (!first) fresh('getRoom'); }));
      r.open = watchDead(listen(base.collection('sessions').where('status', 'in', ['scheduled', 'live']), apply('kO', 'kR')));
      r.recent = watchDead(listen(base.collection('sessions').where('startMs', '>=', now() - RECENT_DAYS * DAY), apply('kR', 'kO')));
      r.ready = Promise.all([r.priv.ready, r.open.ready, r.recent.ready]);
      r.ready.catch(noop);
      return r;
    }
    function stopRoom(id) {
      var r = RS[id]; if (!r) return; delete RS[id]; delete privs[id];
      ['priv', 'open', 'recent', 'inbox'].forEach(function (k) { try { if (r[k]) r[k].stop(); } catch (e) {} });
    }
    function joinedIds() { return Object.keys(myRooms).filter(function (id) { return !!rooms[id]; }); }
    // 방 목록과 내 등록, 그리고 등록한 방들의 속까지 받아 둔 뒤에 이어 간다
    function base() { return ready().then(function () { return needAll(['rooms', 'mine']); }); }
    function full(extra) {
      return ready().then(function () { return needAll(['rooms', 'mine'].concat(extra || [])); }).then(function () {
        return Promise.all(joinedIds().map(function (id) { return pendingJoin[id] ? null : roomSub(id).ready.catch(noop); }));
      });
    }
    function sessionsOf(roomId) { var r = RS[roomId], out = []; if (r) Object.keys(r.byId).forEach(function (sid) { out.push({ sid: sid, d: r.byId[sid] }); }); return out; }

    // ---------- 읽은 것을 잠깐 기억해 두기 (가끔 보는 것) ----------
    var mem = {};
    function load(key, fn, bg) {
      var c = mem[key] || (mem[key] = {});
      if (c.wait) return c.wait;
      c.wait = fn().then(function (v) {
        c.wait = null; if (mem[key] !== c) return v;
        var text = JSON.stringify(v), diff = c.has && c.text !== text;
        c.val = v; c.text = text; c.at = Date.now(); c.has = true;
        if (diff && bg) fresh(key);
        return v;
      }, function (e) { c.wait = null; if (mem[key] === c && !c.has) delete mem[key]; throw e; });
      return c.wait;
    }
    function cached(key, fn) {
      var c = mem[key];
      if (c && c.has) {
        var age = Date.now() - c.at;
        if (age < FRESH) return Promise.resolve(c.val);
        if (age < KEEP) { load(key, fn, true).then(null, noop); return Promise.resolve(c.val); }
      }
      return load(key, fn, false);
    }
    function drop(prefix) { Object.keys(mem).forEach(function (k) { if (k.indexOf(prefix) === 0) delete mem[k]; }); }

    // ---------- 권한 ----------
    function needRoom(id) { id = str(id); var r = rooms[id]; if (!r) fail('없는 기도방입니다'); return r; }
    function needOwner(r) { if (r.ownerId !== uid) fail('방장만 할 수 있습니다'); }
    function needPastor() { if (!(me && me.isPastor)) fail('목사님만 할 수 있습니다'); }
    function joined(id) { return !!myRooms[id]; }

    // ---------- 기도 순서 계산 (서버가 없으므로 기기에서. backend/Code.gs 의 식과 같다) ----------
    function isRepeat(d) { return !!(d.repeatDays && d.repeatDays.length); }
    function nextOcc(startMs, days, after) {
      var a = new Date(startMs), b = new Date(Math.max(after, startMs));
      for (var k = 0; k <= 8; k++) {
        var d = new Date(b.getFullYear(), b.getMonth(), b.getDate() + k, a.getHours(), a.getMinutes(), 0, 0);
        if (days.indexOf(d.getDay()) < 0) continue;
        if (d.getTime() > after && d.getTime() > startMs) return d.getTime();
      }
      return startMs + 7 * DAY;
    }
    function finishAt(L) { var total = 0; (L.durations || []).forEach(function (x) { total += Number(x) || 0; }); return Math.max(L.beganAt || 0, L.startedAt || 0, L.pausedAt || 0) + total * 1000; }
    // 방장이 마치기를 잊은 기도 시간은 읽을 때 마친 것으로 보여 준다
    function statusOf(d, t) {
      if (d.status === 'live' && d.live && t > finishAt(d.live) + STALE_LIVE_MS) return 'ended';
      return d.status === 'live' || d.status === 'ended' ? d.status : 'scheduled';
    }
    function effStart(d, t) {
      var s = d.startMs;
      if (d.status !== 'scheduled' || !isRepeat(d) || t <= s + ROLL_AFTER_MS) return s;
      return nextOcc(s, d.repeatDays, t);
    }
    function norm(L, t) {
      var durs = L.durations || [], i = L.index || 0, st = L.startedAt || t, ref = L.pausedAt || t;
      while (i < durs.length - 1 && ref - st >= durs[i] * 1000) { st += durs[i] * 1000; i++; }
      return { index: i, startedAt: st };
    }
    function textSec(o) { return Math.min(60, Math.max(8, Math.ceil((String(o.title || '').length + String(o.body || '').length) * 0.2))); }
    function durOf(o) { return o.reading && o.reading.durationSec > 0 && o.reading.audioId ? o.reading.durationSec : textSec(o); }
    function readingIn(x) { return x && x.audioId ? { kind: x.kind === 'tts' ? 'tts' : 'record', audioId: str(x.audioId), durationSec: num(x.durationSec, 0, 86400, 0) } : null; }
    function themeView(th, t) {
      var k = periodKeys(t)[th.unit];
      return { id: th.id, unit: th.unit, periodKey: th.periodKey, title: th.title, body: th.body || '', reading: th.reading || null, state: th.periodKey === k ? 'now' : (th.periodKey > k ? 'upcoming' : 'past') };
    }
    function themesAt(ms, t) {
      var k = periodKeys(ms), out = [];
      UNITS.forEach(function (u) { themes.forEach(function (th) { if (th.unit === u && th.periodKey === k[u]) out.push(themeView(th, t)); }); });
      return out;
    }
    function topicsOf(d) { return (d.topics || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }); }
    function durations(d, startMs, t) { return themesAt(startMs, t).map(durOf).concat(topicsOf(d).map(durOf)); }
    function voiceOn(d, t) { return !!(d && d.status === 'live' && d.voice && d.voice.on && t - (d.voice.seen || 0) < VOICE_QUIET_MS); }
    function scheduleText(list, t) {
      var rep = null, next = null, nextT = 0;
      list.slice().sort(function (a, b) { return a.d.startMs - b.d.startMs; }).forEach(function (x) {
        if (statusOf(x.d, t) === 'ended') return;
        var e = effStart(x.d, t);
        if (isRepeat(x.d) && !rep) rep = x.d;
        if (!next || e < nextT) { next = x.d; nextT = e; }
      });
      if (rep) return (rep.repeatDays.length === 7 ? '매일' : rep.repeatDays.slice().sort().map(function (x) { return DOW[x]; }).join('·')) + ' ' + hm(rep.startMs);
      if (next) return mdhm(nextT);
      return '기도 시간 없음';
    }

    // ---------- 지금 함께하는 사람 수 ----------
    // 사람마다 present/{uid} 에 서버 시각을 적고, 요즈음 적힌 것의 수를 센다. 세는 일은 "집계" 한 번으로 한다(읽기 1회).
    var ppl = {}, beat = {};
    function restBase() {
      var c = config(), e = c.emulator && c.emulator.firestore;
      return (e ? 'http://' + e : 'https://firestore.googleapis.com') + '/v1/projects/' + c.projectId + '/databases/(default)/documents/';
    }
    function aggregate(path, collectionId, sinceMs, sumField) {
      var q = { from: [{ collectionId: collectionId }] };
      if (sinceMs) q.where = { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: new Date(sinceMs).toISOString() } } };
      var agg = [{ alias: 'n', count: {} }]; if (sumField) agg.push({ alias: 's', sum: { field: { fieldPath: sumField } } });
      return auth.currentUser.getIdToken().then(function (token) {
        return W.fetch(restBase() + path + ':runAggregationQuery', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: q, aggregations: agg } }) });
      }).then(function (res) { if (!res.ok) throw new Error('aggregate ' + res.status); return res.json(); }).then(function (rows) {
        var f = rows && rows[0] && rows[0].result && rows[0].result.aggregateFields; if (!f || !f.n) throw new Error('aggregate shape');
        var s = f.s ? Number(f.s.integerValue || f.s.doubleValue || 0) : 0;
        return { n: Number(f.n.integerValue || 0), sum: s };
      });
    }
    function presentRef(k) { return db.collection('rooms/' + k.room + '/sessions/' + k.doc + '/present'); }
    function countPresent(k, sinceMs) {
      return aggregate('rooms/' + k.room + '/sessions/' + k.doc, 'present', sinceMs).then(function (r) { return r.n; }, function () {
        // 집계가 안 되는 곳에서는 문서를 직접 읽어 센다 (사람 수만큼 읽게 되므로 드물게만)
        return presentRef(k).where('at', '>=', new Date(sinceMs)).get().then(function (snap) { return snap.size; });
      });
    }
    function recount(id, force) {
      var k = splitId(id), p = ppl[id] || (ppl[id] = { n: 0, at: 0, amen: 0, wait: null });
      if (p.wait) return p.wait;
      if (!force && Date.now() - p.at < COUNT_MS) return Promise.resolve(p.n);
      p.wait = countPresent(k, now() - PEOPLE_WINDOW_MS).then(function (n) {
        p.wait = null; p.at = Date.now();
        if (n !== p.n) { p.n = n; fire(id); }
        return n;
      }, function () { p.wait = null; p.at = Date.now(); return p.n; });
      return p.wait;
    }
    function touchPresent(id, extra) {
      var k = splitId(id), data = { at: FV.serverTimestamp() };
      if (extra) Object.keys(extra).forEach(function (x) { data[x] = extra[x]; });
      beat[id] = Date.now();
      return presentRef(k).doc(uid).set(data, { merge: true }).then(null, function (e) { beat[id] = 0; throw e; });
    }

    // ---------- 기도 시간 진행 상태 ----------
    var watchers = {};
    function sessData(id) { var k = splitId(id), r = k && RS[k.room]; return r ? r.byId[k.doc] || null : null; }
    function liveOf(id, d, t) {
      var L = d && d.live, st = d ? statusOf(d, t) : 'scheduled', p = ppl[id], n = Math.max(p ? p.n : 0, beat[id] ? 1 : 0);
      if (!L || st === 'scheduled') return { serverNow: t, status: 'scheduled', startedAt: null, pausedAt: null, index: 0, people: n, amen: 0, voiceOn: false, videoOn: false };
      if (st === 'ended') {
        var e = d.status === 'live' ? norm(L, finishAt(L)) : L;
        return { serverNow: t, status: 'ended', startedAt: e.startedAt || null, pausedAt: null, index: e.index || 0, people: L.people || 1, amen: L.amen || 0, voiceOn: false, videoOn: false };
      }
      var x = norm(L, t), von = voiceOn(d, t);
      return { serverNow: t, status: 'live', startedAt: x.startedAt, pausedAt: L.pausedAt || null, index: x.index, people: n, amen: Math.max(L.amen || 0, p ? p.amen || 0 : 0), voiceOn: von, videoOn: von && !!d.voice.video };
    }
    function fire(id) {
      var list = watchers[id]; if (!list || !list.length) return;
      var d = sessData(id); if (!d) return;
      var st = liveOf(id, d, now());
      list.slice().forEach(function (cb) { try { cb(clone(st)); } catch (e) { if (W.console) W.console.error(e); } });
    }
    // 기도 시간 문서를 찾는다. 듣고 있는 범위(열려 있는 것, 요즈음 것) 밖이면 한 번 읽어 온다
    function findSession(id) {
      var k = splitId(id);
      if (!k || !rooms[k.room]) fail('없는 기도 시간입니다');
      if (!joined(k.room)) fail('이 방을 등록한 사람만 볼 수 있습니다');
      var d = sessData(id);
      if (d) return Promise.resolve({ k: k, d: d });
      return cached('sess:' + id, function () {
        return db.doc('rooms/' + k.room + '/sessions/' + k.doc).get().then(function (snap) { return snap.exists ? snap.data() : null; });
      }).then(function (x) { if (!x) fail('없는 기도 시간입니다'); return { k: k, d: sessData(id) || x }; });
    }
    function sessionView(roomId, sid, d, t) {
      var id = roomId + '_' + sid, st = statusOf(d, t), start = effStart(d, t), L = d.live, p = ppl[id];
      return { id: id, roomId: roomId, roomName: rooms[roomId] ? rooms[roomId].name : '', startAt: iso(start), repeatDays: d.repeatDays || [], alarmBeforeMin: d.alarmBeforeMin || 0,
        status: st, themes: themesAt(start, t),
        topics: topicsOf(d).map(function (tp) { return { id: tp.id, title: tp.title, body: tp.body || '', order: tp.order || 0, requestIds: tp.requestIds || [], reading: tp.reading || null }; }),
        people: st === 'ended' ? ((L && L.people) || 1) : Math.max(p ? p.n : 0, beat[id] ? 1 : 0), amen: L ? L.amen || 0 : 0 };
    }

    // ---------- 메서드 만들기: 준비(로그인, 내 정보)를 기다린 뒤 하고, 오류는 한국어 문장으로 ----------
    function def(name, fn, wait) {
      S[name] = function () {
        var a = Array.prototype.slice.call(arguments);
        // 첫 자료를 기다리다 인터넷이 끊겨 있으면 끝없이 기다리게 되므로, 기다리는 시간에 끝을 둔다
        return timeout((wait || base)(), READY_WAIT).then(function () { return fn.apply(null, a); }).then(clone, function (e) { throw nice(e); });
      };
    }
    function commit(b) { return timeout(b.commit()); }

    // ---------- 나 ----------
    var inited = false;
    // 앱을 열 때: 지난번에 받은 내 정보가 있으면 그것으로 바로 시작하고, 뒤에서 확인한다. 달라졌으면 'store:user' 로 알린다
    S.init = function () {
      var first = !inited, c = first ? getUser() : null; inited = true;
      var p = loadMe().then(function (u) {
        need('rooms').then(null, noop); need('mine').then(null, noop); need('themes').then(null, noop); need('gatherings').then(null, noop); need('sermons').then(null, noop);
        return userView();
      });
      if (c) {
        p.then(function (u) { if (u.id !== c.id || u.name !== c.name || !!u.isPastor !== !!c.isPastor) tell('store:user', u); }, noop);
        return Promise.resolve({ id: c.id, name: c.name || '', isPastor: !!c.isPastor });
      }
      return p.then(clone);
    };
    def('setName', function (name) {
      name = str(name).replace(/\s+/g, ' ');
      if (!name) fail('이름을 적어 주세요');
      if (name.length > 20) fail('이름은 20자까지 적을 수 있습니다');
      var b = db.batch();
      b.set(db.doc('users/' + uid), { name: name }, { merge: true });
      joinedIds().forEach(function (id) {   // 방에 보이는 내 이름도 함께 바꾼다
        b.update(db.doc('rooms/' + id + '/members/' + uid), { name: name });
        if (rooms[id].ownerId === uid) b.update(db.doc('rooms/' + id), { ownerName: name });
      });
      return commit(b).then(function () { me.name = name; setUser(userView()); return userView(); });
    });
    def('setPastor', function (code) {
      if (me.isPastor) return userView();
      code = str(code);
      if (!code) fail('교회 코드가 맞지 않습니다');
      // 코드가 맞는지는 규칙이 본다 (secret/church 는 아무도 읽지 못한다). 틀리면 쓰기가 막힌다
      return timeout(db.doc('pastors/' + uid).set({ code: code, at: iso(now()) })).then(function () { me.isPastor = true; setUser(userView()); return userView(); },
        function (e) { if (e && /permission-denied/.test(String(e.code))) fail('교회 코드가 맞지 않습니다'); throw e; });
    });

    // ---------- 기도방 ----------
    function roomView(id) {
      var r = rooms[id], m = myRooms[id], j = !!m, p = j ? privs[id] : null, list = sessionsOf(id);
      return { id: id, name: r.name, intro: r.intro || '', joinMode: r.joinMode === 'open' ? 'open' : 'code',
        inviteCode: p ? p.inviteCode || '' : '', discordUrl: p ? p.discordUrl || '' : '',     // 초대 코드와 통화 주소는 등록한 사람에게만
        acceptRequests: !!r.acceptRequests, ownerId: r.ownerId, ownerName: r.ownerId === uid ? myName() || r.ownerName || '' : r.ownerName || '',
        memberCount: r.memberCount || 0, schedule: j && RS[id] ? scheduleText(list, now()) : (r.schedule || '기도 시간 없음'),
        joined: j, isOwner: r.ownerId === uid,
        alarm: { on: m ? m.alarmOn !== false : true, beforeMin: m && typeof m.alarmBeforeMin === 'number' ? m.alarmBeforeMin : 10 } };
    }
    function roomFields(x, creating) {
      var p = {};
      if (creating || x.name !== undefined) { p.name = cap(str(x.name), 40, '방 이름'); if (!p.name) fail('방 이름을 적어 주세요'); }
      if (creating || x.intro !== undefined) p.intro = cap(str(x.intro), 500, '소개');
      if (creating || x.joinMode !== undefined) p.joinMode = x.joinMode === 'open' ? 'open' : 'code';
      if (creating || x.discordUrl !== undefined) p.discordUrl = urlOf(x.discordUrl, '디스코드 초대 주소');
      if (creating || x.acceptRequests !== undefined) p.acceptRequests = x.acceptRequests !== false;
      return p;
    }
    function newCode() { var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', c = ''; for (var i = 0; i < 6; i++) c += A.charAt(Math.floor(Math.random() * 32)); return c; }
    // 등록이 서버에 닿은 뒤: 그 방의 속을 듣기 시작하고 첫 자료를 기다린다
    function afterJoin(id) { delete pendingJoin[id]; return roomSub(id).ready.catch(noop); }
    def('listRooms', function () {
      return Object.keys(rooms).sort(function (a, b) { return String(rooms[a].createdAt) < String(rooms[b].createdAt) ? -1 : 1; }).map(roomView);
    }, full);
    def('getRoom', function (id) { needRoom(id); return roomView(str(id)); }, full);
    def('createRoom', function (x) {
      var p = roomFields(x || {}, true), ref = db.collection('rooms').doc(), at = iso(now()), tries = 0;
      function attempt() {
        var code = newCode(), b = db.batch();
        b.set(ref, { name: p.name, intro: p.intro, joinMode: p.joinMode, acceptRequests: p.acceptRequests, ownerId: uid, ownerName: myName(), schedule: '', memberCount: 1, createdAt: at });
        b.set(ref.collection('private').doc('info'), { inviteCode: code, discordUrl: p.discordUrl });
        b.set(db.doc('codes/' + code), { roomId: ref.id });
        b.set(ref.collection('members').doc(uid), { role: 'owner', name: myName(), joinedAt: at });
        b.set(db.doc('users/' + uid + '/rooms/' + ref.id), { alarmOn: true, alarmBeforeMin: 10, joinedAt: at });
        pendingJoin[ref.id] = 1;
        return commit(b).then(null, function (e) {
          delete pendingJoin[ref.id];
          // 같은 초대 코드가 이미 있으면 규칙이 막는다. 코드를 새로 뽑아 몇 번 더 해 본다
          if (e && /permission-denied/.test(String(e.code)) && ++tries < 4) return attempt();
          throw e;
        });
      }
      return attempt().then(function () { return afterJoin(ref.id); }).then(function () { return need('rooms'); }).then(function () {
        if (!rooms[ref.id]) fail('방을 만들었지만 아직 보이지 않습니다. 잠시 뒤 다시 열어 주세요');
        return roomView(ref.id);
      });
    });
    def('updateRoom', function (roomId, x) {
      var r = needRoom(roomId); needOwner(r); roomId = str(roomId);
      var p = roomFields(x || {}, false), b = db.batch(), patch = {}, any = false;
      ['name', 'intro', 'joinMode', 'acceptRequests'].forEach(function (k) { if (p[k] !== undefined) { patch[k] = p[k]; any = true; } });
      if (any) b.update(db.doc('rooms/' + roomId), patch);
      if (p.discordUrl !== undefined) b.update(db.doc('rooms/' + roomId + '/private/info'), { discordUrl: p.discordUrl });
      return commit(b).then(function () { return roomView(roomId); });
    }, full);
    def('joinRoom', function (key) {
      key = str(key);
      if (!key) fail('방 이름이나 초대 코드를 넣어 주세요');
      var code = key.toUpperCase();
      function go(id, byCode) {
        var r = rooms[id];
        if (!r) fail('그 초대 코드로는 방을 찾지 못했습니다');
        if (joined(id)) return roomView(id);
        if (!byCode && r.joinMode !== 'open') fail('이 방은 초대 코드를 넣어야 등록할 수 있습니다');
        var at = iso(now()), b = db.batch(), m = { role: 'member', name: myName(), joinedAt: at };
        if (byCode) m.code = code;
        b.set(db.doc('rooms/' + id + '/members/' + uid), m);
        b.update(db.doc('rooms/' + id), { memberCount: FV.increment(1) });
        b.set(db.doc('users/' + uid + '/rooms/' + id), { alarmOn: true, alarmBeforeMin: 10, joinedAt: at });
        pendingJoin[id] = 1;
        return commit(b).then(function () { return afterJoin(id); }, function (e) { delete pendingJoin[id]; throw e; }).then(function () { drop('reqs'); return roomView(id); });
      }
      if (rooms[key]) return go(key, false);
      if (!/^[A-Z0-9]{4,12}$/.test(code)) fail('그 초대 코드로는 방을 찾지 못했습니다');
      return db.doc('codes/' + code).get().then(function (snap) {
        if (!snap.exists) fail('그 초대 코드로는 방을 찾지 못했습니다');
        return go(String(snap.data().roomId), true);
      });
    }, full);
    def('leaveRoom', function (roomId) {
      var r = needRoom(roomId); roomId = str(roomId);
      if (r.ownerId === uid) fail('방장은 자기 방을 해제할 수 없습니다');
      if (!joined(roomId)) return true;
      stopRoom(roomId); drop('notices:' + roomId); drop('posts:' + roomId);
      var b = db.batch();
      b.delete(db.doc('rooms/' + roomId + '/members/' + uid));
      b.update(db.doc('rooms/' + roomId), { memberCount: FV.increment(-1) });
      b.delete(db.doc('users/' + uid + '/rooms/' + roomId));
      return commit(b).then(function () { return true; });
    });
    def('setRoomAlarm', function (roomId, a) {
      needRoom(roomId); roomId = str(roomId);
      if (!joined(roomId)) fail('등록한 방에서만 알람을 정할 수 있습니다');
      a = a || {};
      return timeout(db.doc('users/' + uid + '/rooms/' + roomId).update({ alarmOn: !!a.on, alarmBeforeMin: Math.round(num(a.beforeMin, 0, 180, 0)) })).then(function () { return roomView(roomId); });
    }, full);

    // ---------- 공지 ----------
    function noticeView(roomId, n) { return { id: roomId + '_' + n.id, roomId: roomId, title: n.title, body: n.body || '', pinned: !!n.pinned, createdAt: n.createdAt, authorName: n.authorName || '' }; }
    function noticesOf(roomId) {
      return cached('notices:' + roomId, function () { return db.collection('rooms/' + roomId + '/notices').orderBy('createdAt', 'desc').limit(100).get().then(docsOf); });
    }
    def('listNotices', function (roomId) {
      needRoom(roomId); roomId = str(roomId);
      if (!joined(roomId)) return [];          // 그 방을 등록한 사람에게만 보인다
      return noticesOf(roomId).then(function (list) {
        return list.slice().sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || timeMs(b.createdAt) - timeMs(a.createdAt); }).map(function (n) { return noticeView(roomId, n); });
      });
    });
    def('saveNotice', function (roomId, x) {
      var r = needRoom(roomId); needOwner(r); roomId = str(roomId); x = x || {};
      var title = cap(str(x.title), 100, '공지 제목'), body = cap(str(x.body), 5000, '공지 내용');
      if (!title) fail('공지 제목을 적어 주세요');
      var k = x.id ? splitId(x.id) : null, col = db.collection('rooms/' + roomId + '/notices');
      return load('notices:' + roomId, function () { return col.orderBy('createdAt', 'desc').limit(100).get().then(docsOf); }).then(function (list) {
        var old = null; if (k && k.room === roomId) list.forEach(function (n) { if (n.id === k.doc) old = n; });
        var ref = old ? col.doc(old.id) : col.doc(), b = db.batch();
        var n = { title: title, body: body, pinned: !!x.pinned, notify: x.notify !== false, authorName: old ? old.authorName || myName() : myName(), createdAt: old ? old.createdAt : iso(now()) };
        b.set(ref, n);
        if (n.pinned) list.forEach(function (o) { if (o.id !== ref.id && o.pinned) b.update(col.doc(o.id), { pinned: false }); });   // 고정은 방마다 하나
        return commit(b).then(function () { drop('notices:' + roomId); n.id = ref.id; return noticeView(roomId, n); });
      });
    });
    def('deleteNotice', function (noticeId) {
      var k = splitId(noticeId);
      if (!k || !rooms[k.room]) return true;
      needOwner(rooms[k.room]);
      return timeout(db.doc('rooms/' + k.room + '/notices/' + k.doc).delete()).then(function () { drop('notices:' + k.room); return true; });
    });

    // ---------- 기도 신청 ----------
    // 방의 신청함 문서에는 누가 썼는지를 적지 않는다(가린 신청은 이름도 적지 않는다). 내가 쓴 것은 내 문서 아래에 따로 적어 두고,
    // 상태(받음 → 담김 → 기도함)는 내가 아는 문서 id 로 신청함에서 하나씩 읽어 본다.
    function target(roomId, d) { return { roomId: roomId, roomName: rooms[roomId] ? rooms[roomId].name : '', status: d.status, sessionId: d.sessionId || null, prayedAt: d.prayedAt || null, people: d.people || 0 }; }
    function askView(roomId, d) {   // 방 쪽에서 본 신청 (신청함, 올라온 영상)
      return { id: d.id, kind: d.kind === 'youtube' ? 'youtube' : 'text', text: d.text || '', youtubeUrl: d.youtubeUrl || '', anonymous: !!d.anonymous, authorId: null,
        authorName: d.anonymous ? null : (d.authorName || ''), createdAt: d.createdAt, targets: [target(roomId, { status: d.status || 'posted', sessionId: d.sessionId, prayedAt: d.prayedAt, people: d.people })] };
    }
    def('createRequest', function (x) {
      x = x || {};
      var kind = x.kind === 'youtube' ? 'youtube' : 'text', text = cap(str(x.text), 2000, '기도 부탁'), url = '';
      if (kind === 'text' && !text) fail('기도 부탁할 내용을 적어 주세요');
      if (kind === 'youtube') { url = youtubeOf(x.youtubeUrl); if (!url) fail('유튜브 주소를 붙여 넣어 주세요'); }
      var ids = [];
      (Array.isArray(x.roomIds) ? x.roomIds : []).forEach(function (id) { id = str(id); if (id && ids.indexOf(id) < 0) ids.push(id); });
      if (!ids.length) fail('함께 기도해 줄 방을 하나 이상 골라 주세요');
      if (ids.length > 20) fail('한 번에 20곳까지 부탁할 수 있습니다');
      ids.forEach(function (id) {
        var r = needRoom(id);
        if (!joined(id)) fail(r.name + '은(는) 아직 등록하지 않은 방입니다');
        if (!r.acceptRequests) fail(r.name + '은(는) 지금 기도 신청을 받지 않습니다');
      });
      var anon = !!x.anonymous, at = iso(now()), qid = db.collection('users').doc().id, author = anon ? null : myName();
      var ask = { kind: kind, text: text, youtubeUrl: url, anonymous: anon, authorName: author, status: kind === 'youtube' ? 'posted' : 'received', sessionId: null, prayedAt: null, people: 0, removed: false, createdAt: at };
      // 방마다 따로 쓴다 (한 묶음에 규칙이 살펴보는 문서 수에 한도가 있다)
      return Promise.all(ids.map(function (id) {
        var b = db.batch();
        b.set(db.doc('rooms/' + id + '/inbox/' + qid), ask);
        if (kind === 'youtube') b.set(db.doc('rooms/' + id + '/posts/' + qid), { kind: kind, text: text, youtubeUrl: url, anonymous: anon, authorName: author, createdAt: at });
        return commit(b).then(function () { return id; }, function () { return null; });
      })).then(function (done) {
        var okIds = done.filter(Boolean);
        if (!okIds.length) fail('기도 부탁을 전하지 못했습니다. 다시 해 주세요');
        var mine = { kind: kind, text: text, youtubeUrl: url, anonymous: anon, roomIds: okIds, createdAt: at };
        return timeout(db.doc('users/' + uid + '/requests/' + qid).set(mine)).then(function () {
          okIds.forEach(function (id) { tstat[qid + '|' + id] = { d: ask, at: Date.now() }; drop('posts:' + id); drop('inbox:' + id); });
          if (okIds.length < ids.length) fail(ids.filter(function (id) { return okIds.indexOf(id) < 0; }).map(function (id) { return rooms[id].name; }).join(', ') + '에는 전하지 못했습니다. 그 방에 다시 부탁해 주세요');
          mine.id = qid; return myAskView(mine);
        });
      });
    });
    var tstat = {};   // "신청id|방id" → { d: 신청함 문서에서 읽은 상태, at }
    function isFinal(d) { return !d || d.removed || d.gone || d.status === 'prayed'; }
    function myAskView(q) {
      return { id: q.id, kind: q.kind === 'youtube' ? 'youtube' : 'text', text: q.text || '', youtubeUrl: q.youtubeUrl || '', anonymous: !!q.anonymous, authorId: uid, authorName: myName(), createdAt: q.createdAt,
        targets: (q.roomIds || []).map(function (id) { var c = tstat[q.id + '|' + id]; return c && c.d ? (c.d.removed ? null : target(id, c.d)) : target(id, { status: q.kind === 'youtube' ? 'posted' : 'received' }); }).filter(Boolean) };
    }
    function refreshTargets(list, onlyMissing) {
      var jobs = [];
      list.forEach(function (q) {
        (q.roomIds || []).forEach(function (id) {
          var key = q.id + '|' + id, c = tstat[key];
          if (c && (onlyMissing || isFinal(c.d) || Date.now() - c.at < FRESH)) return;
          jobs.push(db.doc('rooms/' + id + '/inbox/' + q.id).get().then(function (snap) { tstat[key] = { d: snap.exists ? snap.data() : { gone: true, status: q.kind === 'youtube' ? 'posted' : 'received' }, at: Date.now() }; },
            function () { tstat[key] = { d: { gone: true, status: (c && c.d && c.d.status) || (q.kind === 'youtube' ? 'posted' : 'received'), sessionId: c && c.d && c.d.sessionId, prayedAt: c && c.d && c.d.prayedAt, people: c && c.d && c.d.people }, at: Date.now() }; }));   // 방을 해제했으면 더는 읽지 못한다. 마지막으로 본 상태를 둔다
        });
      });
      return Promise.all(jobs).then(function () { return jobs.length; });
    }
    def('listMyRequests', function () {
      return need('myReqs').then(function () {
        var list = myReqs.slice(), known = list.every(function (q) { return (q.roomIds || []).every(function (id) { return !!tstat[q.id + '|' + id]; }); });
        function view() { return list.map(myAskView); }
        if (known) {   // 이미 본 것은 바로 주고, 상태는 뒤에서 다시 읽는다
          var before = JSON.stringify(view());
          refreshTargets(list, false).then(function (n) { if (n && JSON.stringify(view()) !== before) fresh('listMyRequests'); }, noop);
          return view();
        }
        return refreshTargets(list, true).then(view);
      });
    });
    // 방장의 신청함은 듣기로 받아 둔다. 새 신청이 오면 바로 보이고, 설정 화면의 "기다리는 신청 N건"도 다시 읽지 않고 센다
    function inboxOf(roomId) {
      var r = roomSub(roomId);
      if (r.inbox && r.inbox.dead && Date.now() - r.inbox.at > 3000) { try { r.inbox.stop(); } catch (e) {} r.inbox = null; }
      if (!r.inbox) r.inbox = listen(db.collection('rooms/' + roomId + '/inbox').orderBy('createdAt', 'desc').limit(100), function (snap, first) { r.inboxList = docsOf(snap); if (!first) fresh('listInbox'); });
      return r.inbox.ready.then(function () { return r.inboxList || []; });
    }
    def('listInbox', function (roomId) {
      var r = needRoom(roomId); needOwner(r); roomId = str(roomId);
      return inboxOf(roomId).then(function (list) { return list.filter(function (d) { return !d.removed; }).map(function (d) { return askView(roomId, d); }); });
    });
    def('_listRoomPosts', function (roomId) {
      needRoom(roomId); roomId = str(roomId);
      if (!joined(roomId)) return [];
      return cached('posts:' + roomId, function () { return db.collection('rooms/' + roomId + '/posts').orderBy('createdAt', 'desc').limit(50).get().then(docsOf); })
        .then(function (list) { return list.map(function (d) { return askView(roomId, d); }); });
    });
    def('_removePost', function (roomId, requestId) {
      var r = needRoom(roomId); needOwner(r); roomId = str(roomId); requestId = str(requestId);
      if (!requestId || requestId.indexOf('/') >= 0) return true;
      var inbox = db.doc('rooms/' + roomId + '/inbox/' + requestId);
      return inbox.get().then(function (snap) {
        var b = db.batch();
        b.delete(db.doc('rooms/' + roomId + '/posts/' + requestId));
        if (snap.exists) b.update(inbox, { removed: true });
        return commit(b);
      }).then(function () { drop('posts:' + roomId); drop('inbox:' + roomId); return true; });
    });

    // ---------- 기도 시간 ----------
    def('listSessions', function (o) {
      o = o || {};
      var t = now(), from = hasVal(o.from) ? timeMs(o.from) : null, to = hasVal(o.to) ? timeMs(o.to) : null, roomId = str(o.roomId);
      if (from !== null && isNaN(from)) from = null;
      if (to !== null && isNaN(to)) to = null;
      if (roomId) needRoom(roomId);
      var ids = roomId ? (joined(roomId) ? [roomId] : []) : joinedIds(), list = [];   // 등록하지 않은 방의 기도 시간은 주지 않는다
      ids.forEach(function (id) {
        var mine = rooms[id].ownerId === uid;
        sessionsOf(id).forEach(function (x) {
          var st = statusOf(x.d, t), e = effStart(x.d, t);
          if (mine && x.d.status === 'live' && st === 'ended') tidy(id, x.sid, x.d);   // 마치기를 잊은 내 방의 기도 시간은 이참에 마친다
          if (st !== 'live') {                                              // 진행 중인 것은 범위와 상관없이 보여 준다
            if (from !== null && e < from) return;
            if (to !== null && e > to) return;
            if (from === null && st === 'ended' && e < t - 14 * DAY) return;
          }
          list.push({ room: id, sid: x.sid, d: x.d, t: e, st: st });
        });
      });
      list.sort(function (a, b) { return a.t - b.t; });
      // 지금 열려 있거나 곧 시작하는 것만 사람 수를 센다
      var jobs = list.filter(function (x) { return x.st === 'live' || (x.st === 'scheduled' && x.t - t < 30 * MIN && x.t - t > -ROLL_AFTER_MS); }).slice(0, 6)
        .map(function (x) { var id = x.room + '_' + x.sid; return ppl[id] ? (recount(id), null) : recount(id); });
      return Promise.all(jobs).then(function () { return list.map(function (x) { return sessionView(x.room, x.sid, x.d, t); }); });
    }, function () { return full(['themes']); });
    def('getSession', function (id) {
      return findSession(id).then(function (x) { return sessionView(x.k.room, x.k.doc, x.d, now()); });
    }, function () { return full(['themes']); });

    function reqIdsOf(d) { var out = []; ((d && d.topics) || []).forEach(function (tp) { (tp.requestIds || []).forEach(function (q) { if (out.indexOf(q) < 0) out.push(q); }); }); return out; }
    function inboxDocs(roomId, ids) {
      return Promise.all(ids.map(function (q) { return db.doc('rooms/' + roomId + '/inbox/' + q).get().then(function (snap) { return snap.exists ? { id: q, d: snap.data() } : null; }, function () { return null; }); }))
        .then(function (list) { return list.filter(Boolean); });
    }
    // 여러 문서를 고친다. 한 묶음에 너무 많이 담지 않는다 (규칙이 살펴보는 문서 수에 한도가 있다)
    function commitAll(ops) {
      var chunks = [], i; for (i = 0; i < ops.length; i += 8) chunks.push(ops.slice(i, i + 8));
      return chunks.reduce(function (p, part) { return p.then(function () { var b = db.batch(); part.forEach(function (op) { op(b); }); return commit(b); }); }, Promise.resolve());
    }
    function scheduleOp(roomId, list) {
      var text = scheduleText(list, now());
      return rooms[roomId] && rooms[roomId].schedule !== text ? function (b) { b.update(db.doc('rooms/' + roomId), { schedule: text }); } : null;
    }
    def('saveSession', function (roomId, x) {
      var r = needRoom(roomId); needOwner(r); roomId = str(roomId); x = x || {};
      var t = now(), start = hasVal(x.startAt) ? timeMs(x.startAt) : NaN;
      if (!start || isNaN(start)) fail('함께 기도할 날짜와 시간을 정해 주세요');
      var k = x.id ? splitId(x.id) : null;
      if (x.id && (!k || k.room !== roomId)) { if (k && rooms[k.room]) fail('다른 방의 기도 시간입니다'); fail('없는 기도 시간입니다'); }
      return (k ? findSession(x.id) : Promise.resolve(null)).then(function (found) {
        var old = found ? found.d : null;
        if (old && statusOf(old, t) === 'ended') fail('이미 마친 기도 시간은 고칠 수 없습니다');
        var list = Array.isArray(x.topics) ? x.topics : [];
        if (list.length > 50) fail('기도 제목은 50개까지 담을 수 있습니다');
        var oldTopics = {}, used = {}, neu = [];
        if (old) (old.topics || []).forEach(function (tp) { oldTopics[tp.id] = 1; });
        var topics = list.map(function (tp, i) {
          tp = tp || {};
          var title = cap(str(tp.title), 100, '기도 제목');
          if (!title) fail((i + 1) + '번째 기도 제목에 제목이 없습니다');
          var id = str(tp.id), reqs = [];
          if (!id || !oldTopics[id] || used[id]) id = 't' + rid();
          used[id] = 1;
          (Array.isArray(tp.requestIds) ? tp.requestIds : []).slice(0, 100).forEach(function (q) { q = str(q); if (q && q.indexOf('/') < 0 && reqs.indexOf(q) < 0) { reqs.push(q); if (neu.indexOf(q) < 0) neu.push(q); } });
          return { id: id, order: i, title: title, body: cap(str(tp.body), 5000, '읽을 내용'), requestIds: reqs, reading: readingIn(tp.reading) };
        });
        var col = db.collection('rooms/' + roomId + '/sessions'), ref = k ? col.doc(k.doc) : col.doc(), sid = roomId + '_' + ref.id;
        var d = old ? clone(old) : { status: 'scheduled', live: null, voice: { on: false, seen: null }, createdAt: iso(t), createdBy: uid, postedAt: '' };
        d.startAt = iso(start); d.startMs = start; d.repeatDays = daysOf(x.repeatDays); d.alarmBeforeMin = Math.round(num(x.alarmBeforeMin, 0, 1440, 0)); d.topics = topics;
        if (topics.length) d.postedAt = iso(t);
        if (d.status === 'live' && d.live) {      // 진행 중에 고치면 재생 목록 길이를 다시 잡는다
          var n = norm(d.live, t), durs = durations(d, d.startMs, t);
          d.live.durations = durs; d.live.index = Math.min(n.index, Math.max(0, durs.length - 1)); d.live.startedAt = n.startedAt;
        }
        var oldIds = reqIdsOf(old), all = oldIds.concat(neu.filter(function (q) { return oldIds.indexOf(q) < 0; }));
        return inboxDocs(roomId, all).then(function (docs) {
          var ops = [function (b) { b.set(ref, d); }];
          // 담긴 신청은 'included', 빠진 신청은 다시 'received'
          docs.forEach(function (q) {
            var tg = q.d, at = db.doc('rooms/' + roomId + '/inbox/' + q.id);
            if (neu.indexOf(q.id) >= 0) { if ((tg.status === 'received' || tg.status === 'included') && (tg.status !== 'included' || tg.sessionId !== sid)) ops.push(function (b) { b.update(at, { status: 'included', sessionId: sid }); }); }
            else if (tg.status === 'included' && tg.sessionId === sid) ops.push(function (b) { b.update(at, { status: 'received', sessionId: null }); });
          });
          var others = sessionsOf(roomId).filter(function (s) { return s.sid !== ref.id; }), sch = scheduleOp(roomId, others.concat([{ sid: ref.id, d: d }]));
          if (sch) ops.push(sch);
          return commitAll(ops).then(function () { drop('inbox:' + roomId); drop('sess:' + sid); return sessionView(roomId, ref.id, d, now()); });
        });
      });
    }, function () { return full(['themes']); });
    def('deleteSession', function (sessionId) {
      return findSession(sessionId).then(function (x) {
        var roomId = x.k.room, sid = roomId + '_' + x.k.doc; needOwner(rooms[roomId]);
        var ids = x.d.status === 'ended' ? [] : reqIdsOf(x.d);
        return inboxDocs(roomId, ids).then(function (docs) {
          var ops = [function (b) { b.delete(db.doc('rooms/' + roomId + '/sessions/' + x.k.doc)); }];
          docs.forEach(function (q) { if (q.d.status === 'included' && q.d.sessionId === sid) ops.push(function (b) { b.update(db.doc('rooms/' + roomId + '/inbox/' + q.id), { status: 'received', sessionId: null }); }); });
          var sch = scheduleOp(roomId, sessionsOf(roomId).filter(function (s) { return s.sid !== x.k.doc; }));
          if (sch) ops.push(sch);
          return commitAll(ops).then(function () { drop('inbox:' + roomId); drop('sess:' + sid); delete ppl[sid]; delete beat[sid]; return true; });
        });
      });
    }, full);

    // ---------- 기도 시간 진행 ----------
    // 마침: 상태를 ended 로, 담긴 신청을 'prayed' 로, 반복이면 다음 회차를 새로 만든다. 서버가 없으므로 방장의 기기가 한다
    function endSession(roomId, docId, d, at) {
      var t = now(), sid = roomId + '_' + docId, k = { room: roomId, doc: docId }, L = d.live || {};
      return Promise.all([
        countPresent(k, (L.beganAt || at) - PEOPLE_WINDOW_MS).catch(function () { return 0; }),
        aggregate('rooms/' + roomId + '/sessions/' + docId, 'present', 0, 'amen').then(function (r) { return r.sum; }, function () { return 0; }),
        inboxDocs(roomId, reqIdsOf(d))
      ]).then(function (r) {
        var people = Math.max(1, L.people || 0, r[0], (ppl[sid] && ppl[sid].n) || 0), n = norm(L, at), col = db.collection('rooms/' + roomId + '/sessions');
        var live = { index: n.index, startedAt: n.startedAt, pausedAt: null, durations: L.durations || [], beganAt: L.beganAt || at, endedAt: at, people: people, amen: Math.max(L.amen || 0, r[1] || 0) };
        var ended = clone(d); ended.status = 'ended'; ended.live = live; ended.voice = { on: false, seen: null };
        var ops = [function (b) { b.update(col.doc(docId), { status: 'ended', live: live, voice: { on: false, seen: null } }); }];
        r[2].forEach(function (q) { if (q.d.status === 'included') ops.push(function (b) { b.update(db.doc('rooms/' + roomId + '/inbox/' + q.id), { status: 'prayed', sessionId: sid, prayedAt: iso(at), people: people }); }); });
        var others = sessionsOf(roomId).filter(function (s) { return s.sid !== docId; }), list = others.concat([{ sid: docId, d: ended }]);
        if (isRepeat(d)) {      // 기도 제목과 낭독은 이어 가고, 이미 기도한 신청은 떼어 낸다
          var nref = col.doc(), start = nextOcc(d.startMs, d.repeatDays, Math.max(t, d.startMs));
          var next = { startAt: iso(start), startMs: start, repeatDays: d.repeatDays, alarmBeforeMin: d.alarmBeforeMin || 0, status: 'scheduled', live: null, voice: { on: false, seen: null },
            createdAt: iso(t), createdBy: d.createdBy || uid, postedAt: '',
            topics: topicsOf(d).map(function (tp, i) { return { id: 't' + rid(), order: i, title: tp.title, body: tp.body || '', requestIds: [], reading: tp.reading || null }; }) };
          ops.push(function (b) { b.set(nref, next); });
          list.push({ sid: nref.id, d: next });
        }
        var sch = scheduleOp(roomId, list); if (sch) ops.push(sch);
        return commitAll(ops).then(function () { drop('inbox:' + roomId); return ended; });
      });
    }
    var tidying = {};
    function tidy(roomId, docId, d) {
      var sid = roomId + '_' + docId; if (tidying[sid]) return; tidying[sid] = 1;
      endSession(roomId, docId, d, finishAt(d.live)).then(function () { delete tidying[sid]; }, function () { setTimeout(function () { delete tidying[sid]; }, 60000); });
    }
    function liveRead(sessionId, doBeat) {
      return findSession(sessionId).then(function (x) {
        var id = x.k.room + '_' + x.k.doc, t = now(), st = statusOf(x.d, t), jobs = [];
        if (st !== 'ended') {
          if (doBeat && Date.now() - (beat[id] || 0) > BEAT_MS) {
            var first = !beat[id], w = touchPresent(id).then(function () { return recount(id, true); }).then(null, noop);
            if (first) { jobs.push(w); setTimeout(function () { if (!stopped && beat[id]) recount(id, true); }, 4000); }      // 처음 들어올 때는 나까지 센 수를 주고, 같이 들어온 사람이 있을까 봐 조금 뒤에 한 번 더 센다
          } else if (!ppl[id]) jobs.push(recount(id));
          else recount(id);
        }
        return Promise.race([Promise.all(jobs), new Promise(function (res) { setTimeout(res, 2500); })]).then(function () { return liveOf(id, sessData(id) || x.d, now()); });
      });
    }
    def('getLive', function (sessionId) { return liveRead(sessionId, false); }, full);
    def('heartbeat', function (sessionId) { return liveRead(sessionId, true); }, full);
    def('amen', function (sessionId) {
      return findSession(sessionId).then(function (x) {
        var id = x.k.room + '_' + x.k.doc, p = ppl[id] || (ppl[id] = { n: 0, at: 0, amen: 0, wait: null });
        if (statusOf(x.d, now()) !== 'live') fail('기도 시간이 열려 있을 때 누를 수 있습니다');
        return timeout(touchPresent(id, { amen: FV.increment(1) })).then(function () {
          p.amen = (p.amen || 0) + 1;
          return aggregate('rooms/' + x.k.room + '/sessions/' + x.k.doc, 'present', 0, 'amen').then(function (r) { p.amen = Math.max(p.amen, r.sum); }, noop);
        }).then(function () { return liveOf(id, sessData(id) || x.d, now()); });
      });
    }, full);
    def('liveAction', function (sessionId, action) {
      return findSession(sessionId).then(function (x) {
        var roomId = x.k.room, docId = x.k.doc, id = roomId + '_' + docId, d = x.d, t = now(), ref = db.doc('rooms/' + roomId + '/sessions/' + docId);
        needOwner(rooms[roomId]);
        action = str(action);
        if (['start', 'pause', 'resume', 'next', 'prev', 'end'].indexOf(action) < 0) fail('알 수 없는 진행 명령입니다');
        var status = statusOf(d, t), L = d.live;
        function done(nd) { return liveOf(id, sessData(id) || nd, now()); }
        if (action === 'start') {
          if (status === 'ended') fail('이미 마친 기도 시간입니다');
          if (status === 'live') return done(d);
          var start = effStart(d, t), patch = { status: 'live', voice: { on: false, seen: null },
            live: { index: 0, startedAt: t, pausedAt: null, durations: durations(d, start, t), beganAt: t, endedAt: null, people: 0, amen: 0 } };
          if (start !== d.startMs) { patch.startMs = start; patch.startAt = iso(start); }
          return timeout(ref.update(patch)).then(function () { var nd = clone(d); Object.keys(patch).forEach(function (key) { nd[key] = patch[key]; }); return done(nd); });
        }
        if (action === 'end' && status === 'ended') {
          if (d.status === 'live') return endSession(roomId, docId, d, finishAt(L)).then(done);
          return done(d);
        }
        if (status !== 'live') fail('먼저 기도를 시작해 주세요');
        if (action === 'end') return endSession(roomId, docId, d, t).then(done);
        var n = norm(L, t), last = Math.max(0, (L.durations || []).length - 1), nl = clone(L);
        nl.index = n.index; nl.startedAt = n.startedAt; nl.people = Math.max(L.people || 0, (ppl[id] && ppl[id].n) || 0);
        if (action === 'pause') { if (!L.pausedAt) nl.pausedAt = t; }
        else if (action === 'resume') { if (L.pausedAt) { nl.startedAt = n.startedAt + (t - L.pausedAt); nl.pausedAt = null; } }
        else if (action === 'next') { if (n.index < last) { nl.index = n.index + 1; nl.startedAt = t; if (L.pausedAt) nl.pausedAt = t; } }
        else { if (n.index > 0) nl.index = n.index - 1; nl.startedAt = t; if (L.pausedAt) nl.pausedAt = t; }
        return timeout(ref.update({ live: nl })).then(function () { var nd = clone(d); nd.live = nl; return done(nd); });
      });
    }, function () { return full(['themes']); });
    // 기도 시간의 상태가 바뀌면 바로 알려 준다. 멈추는 함수를 돌려준다. (등록한 방의 기도 시간은 이미 듣고 있으므로 더 읽지 않는다)
    S.watchLive = function (sessionId, cb) {
      var id = str(sessionId), list = watchers[id] || (watchers[id] = []);
      list.push(cb);
      full().then(function () { var k = splitId(id); if (k && joined(k.room)) roomSub(k.room); }, noop);
      return function () { var l = watchers[id] || [], i = l.indexOf(cb); if (i >= 0) l.splice(i, 1); if (!l.length) delete watchers[id]; };
    };

    // ---------- 음성: 문서에 조각내어 담는다 (Cloud Storage 는 유료 요금제에서만 된다) ----------
    var audioMem = {}, audioKeys = [], audioWait = {};
    var EXT = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm' };
    function typeOf(blob) { if (blob.type) return blob.type; var m = /\.([a-z0-9]+)$/i.exec(blob.name || ''); return (m && EXT[m[1].toLowerCase()]) || 'audio/webm'; }
    function remember(id, blob) { if (!audioMem[id]) audioKeys.push(id); audioMem[id] = blob; while (audioKeys.length > 12) delete audioMem[audioKeys.shift()]; }
    function bytesOf(blob) {
      if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
      return new Promise(function (res, rej) { var fr = new W.FileReader(); fr.onload = function () { res(new Uint8Array(fr.result)); }; fr.onerror = function () { var e = new Error('음성을 읽지 못했습니다. 다시 녹음해 주세요'); e.user = true; rej(e); }; fr.readAsArrayBuffer(blob); });
    }
    S.saveAudio = function (blob, o) {
      if (!blob || !blob.size) return Promise.reject(new Error('음성이 비어 있습니다. 다시 녹음해 주세요'));
      if (blob.size > MAX_AUDIO_BYTES) return Promise.reject(new Error('음성이 너무 깁니다. ' + Math.round(MAX_AUDIO_BYTES / 1048576) + 'MB 안쪽으로 올려 주세요'));
      var type = typeOf(blob), dur = num(o && o.durationSec, 0, 86400, 0);
      return base().then(function () {
        if (!me.isPastor && !Object.keys(rooms).some(function (id) { return rooms[id].ownerId === uid; })) fail('방장이나 목사님만 음성을 올릴 수 있습니다');
        if (!/^(audio\/[a-z0-9.+-]+|video\/(webm|mp4))(\s*;.*)?$/i.test(type) || type.length > 100) fail('음성 파일만 올릴 수 있습니다');
        return bytesOf(blob);
      }).then(function (u8) {
        var ref = db.collection('audio').doc(), n = Math.max(1, Math.ceil(u8.length / CHUNK_BYTES)), i = 0;
        return timeout(ref.set({ mimeType: type, durationSec: dur, size: u8.length, chunks: n, ownerId: uid, createdAt: iso(now()) })).then(function next() {
          if (i >= n) return null;
          var part = u8.subarray(i * CHUNK_BYTES, Math.min(u8.length, (i + 1) * CHUNK_BYTES)), at = ref.collection('chunks').doc(String(i)); i++;
          return timeout(at.set({ data: fb.firestore.Blob.fromUint8Array(part) }), AUDIO_WAIT).then(next);
        }).then(function () { remember(ref.id, blob.type ? blob : new W.Blob([blob], { type: type })); return { audioId: ref.id }; },
          function (e) { ref.delete().then(null, noop); throw e; });
      }).catch(function (e) { throw nice(e); });
    };
    S.getAudio = function (audioId) {
      audioId = str(audioId);
      if (!audioId || audioId.indexOf('/') >= 0) return Promise.reject(new Error('음성이 없습니다'));
      if (audioMem[audioId]) return Promise.resolve(audioMem[audioId]);
      if (audioWait[audioId]) return audioWait[audioId];
      var p = ready().then(function () {
        var ref = db.collection('audio').doc(audioId);
        return Promise.all([ref.get(), ref.collection('chunks').get()]);
      }).then(function (r) {
        if (!r[0].exists) fail('음성을 찾지 못했습니다');
        var meta = r[0].data(), parts = [];
        r[1].forEach(function (d) { parts[Number(d.id)] = d.data().data.toUint8Array(); });
        for (var i = 0; i < (meta.chunks || 0); i++) if (!parts[i]) fail('음성 파일을 읽지 못했습니다');
        var blob = new W.Blob(parts.slice(0, meta.chunks), { type: meta.mimeType || 'audio/webm' });
        remember(audioId, blob);
        return blob;
      }).catch(function (e) { throw nice(e); });
      audioWait[audioId] = p;
      function done() { delete audioWait[audioId]; }
      p.then(done, done);
      return p;
    };

    // ---------- 채팅 ----------
    // 창이 열려 있는 동안 그 방의 최근 글을 듣는다. listChat 은 받아 둔 것을 바로 주고, watchChat 은 새 글이 오는 대로 알린다
    var chats = {}, pruned = {};
    function chatView(roomId, d) {
      var at = d.at && d.at.toMillis ? d.at.toMillis() : now();
      return { id: d.id, roomId: roomId, userName: d.userName || '이름 없음', text: d.text, createdAt: iso(at), mine: d.uid === uid };
    }
    function chatSub(roomId) {
      var c = chats[roomId];
      if (c && c.sub.dead) { try { c.sub.stop(); } catch (e) {} c = null; }
      if (c) { c.touched = Date.now(); return c; }
      c = chats[roomId] = { list: [], cbs: [], touched: Date.now() };
      c.sub = listen(db.collection('rooms/' + roomId + '/chat').orderBy('at', 'asc').limitToLast(CHAT_PAGE), function (snap) {
        var have = {}; c.list.forEach(function (m) { have[m.id] = 1; });
        c.list = docsOf(snap).map(function (d) { return chatView(roomId, d); });
        var added = c.list.filter(function (m) { return !have[m.id]; });
        if (added.length) c.cbs.slice().forEach(function (cb) { try { cb(clone(added)); } catch (e) { if (W.console) W.console.error(e); } });
      });
      // 오래된 글 덜어 내기: 방장의 기기가 채팅을 열 때, 석 달 넘은 글을 한 번에 100개까지 지운다 (지울 수 있는 사람은 방장뿐이다)
      if (rooms[roomId] && rooms[roomId].ownerId === uid && !pruned[roomId]) {
        pruned[roomId] = 1;
        db.collection('rooms/' + roomId + '/chat').where('at', '<', new Date(now() - CHAT_KEEP_DAYS * DAY)).orderBy('at', 'asc').limit(100).get()
          .then(function (snap) { snap.forEach(function (d) { d.ref.delete().then(null, noop); }); }, noop);
      }
      return c;
    }
    function chatRoom(roomId) {
      needRoom(roomId);
      if (!joined(str(roomId))) fail('이 방을 등록한 사람만 채팅할 수 있습니다');
      return str(roomId);
    }
    def('listChat', function (roomId, o) {
      roomId = chatRoom(roomId);
      var c = chatSub(roomId), after = o && o.after ? str(o.after) : '';
      return c.sub.ready.then(function () {
        var list = c.list;
        if (after) { for (var i = 0; i < list.length; i++) if (list[i].id === after) return list.slice(i + 1); }
        return list;
      });
    });
    def('sendChat', function (roomId, text) {
      roomId = chatRoom(roomId); text = str(text);
      if (!text) fail('보낼 글을 적어 주세요');
      if (text.length > 200) fail('글은 200자까지 보낼 수 있습니다');
      var ref = db.collection('rooms/' + roomId + '/chat').doc(), name = myName() || '이름 없음';
      return timeout(ref.set({ uid: uid, userName: name, text: text, at: FV.serverTimestamp() })).then(function () {
        return { id: ref.id, roomId: roomId, userName: name, text: text, createdAt: iso(now()), mine: true };
      });
    });
    S.watchChat = function (roomId, cb) {
      var id = str(roomId), c = null, off = false;
      base().then(function () { if (off || !rooms[id] || !joined(id)) return; c = chatSub(id); c.cbs.push(cb); if (!c.sub.first && c.list.length) cb(clone(c.list)); }, noop);
      return function () { off = true; if (c) { var i = c.cbs.indexOf(cb); if (i >= 0) c.cbs.splice(i, 1); c.touched = Date.now(); } };
    };

    // ---------- 방장 음성 (WebRTC 연결 신호) ----------
    // 소리는 브라우저끼리 직접 흐른다. 여기는 연결을 맺는 짧은 글만 잠깐 맡는다.
    //   교인 → 방장: sessions/{id}/rtcHost/{자동}            방장만 읽는다
    //   방장 → 교인: sessions/{id}/rtcTo/{교인 uid}/msgs/{자동}   그 교인만 읽는다
    // rtcPoll 은 듣기로 받아 둔 것을 바로 돌려준다 (js/rtc.js 는 몇 초마다 묻지만, 여기서는 기다리는 시간이 없다)
    var boxes = {}, seq = 0, seenAt = {};
    function box(key, ref) {
      var b = boxes[key];
      if (b && b.sub.dead) { try { b.sub.stop(); } catch (e) {} b = null; }
      if (b) { b.touched = Date.now(); return b; }
      b = boxes[key] = { list: [], touched: Date.now() };
      b.sub = listen(ref.where('at', '>=', new Date(now() - RTC_MSG_TTL_MS)).orderBy('at', 'asc'), function (snap) {
        snap.docChanges().forEach(function (ch) {
          if (ch.type !== 'added') return;
          var d = ch.doc.data();
          seq = Math.max(seq + 1, Date.now());
          b.list.push({ seq: seq, from: d.from || 'host', fromName: d.fromName || '', type: d.type, tag: d.tag || '', data: d.data || '', at: Date.now() });
          ch.doc.ref.delete().then(null, noop);      // 받은 신호는 지운다
        });
        b.list = b.list.filter(function (m) { return Date.now() - m.at < RTC_MSG_TTL_MS; }).slice(-80);
      });
      return b;
    }
    def('rtcSend', function (sessionId, p) {
      return findSession(sessionId).then(function (x) {
        var roomId = x.k.room, id = roomId + '_' + x.k.doc, d = sessData(id) || x.d, owner = rooms[roomId].ownerId === uid, t = now();
        var sref = db.doc('rooms/' + roomId + '/sessions/' + x.k.doc);
        p = p || {};
        var type = str(p.type), to = str(p.to), tag = str(p.tag).slice(0, 16), data = typeof p.data === 'string' ? p.data : '';
        if (data.length > RTC_SDP_MAX) fail('연결 신호가 너무 깁니다');
        if (type === 'on' || type === 'off') {
          if (!owner) fail('방장만 음성을 보낼 수 있습니다');
          if (type === 'on') {
            if (statusOf(d, t) !== 'live') fail('기도 시간이 진행 중일 때만 음성을 보낼 수 있습니다');
            seenAt[id] = Date.now();
            return timeout(sref.update({ voice: { on: true, seen: t, video: !!p.video } })).then(function () { return { voiceOn: true }; });   // video: 영상도 함께 보내는가
          }
          return timeout(sref.update({ voice: { on: false, seen: null } })).then(function () { return { voiceOn: false }; });
        }
        if (type === 'offer' || (type === 'bye' && !owner)) {
          if (type === 'offer') {
            if (!voiceOn(d, t)) fail('방장이 음성 보내기를 멈췄습니다', 'voice-off');
            if (!data) fail('연결 신호가 비어 있습니다');
          }
          return timeout(sref.collection('rtcHost').add({ from: uid, fromName: myName().slice(0, 20), type: type, tag: tag, data: data, at: FV.serverTimestamp() })).then(function () { return { voiceOn: true }; });
        }
        if (type === 'answer' || type === 'bye') {
          if (!owner) fail('방장만 할 수 있습니다');
          if (!to || to.indexOf('/') >= 0) fail('받는 사람을 찾지 못했습니다');
          return timeout(sref.collection('rtcTo').doc(to).collection('msgs').add({ type: type, tag: tag, data: data, at: FV.serverTimestamp() })).then(function () { return { voiceOn: true }; });
        }
        fail('알 수 없는 신호입니다');
      });
    }, full);
    def('rtcPoll', function (sessionId, o) {
      return findSession(sessionId).then(function (x) {
        var roomId = x.k.room, id = roomId + '_' + x.k.doc, d = sessData(id) || x.d, t = now(), after = Number(o && o.after) || 0;
        var asHost = !!(o && o.as === 'host') && rooms[roomId].ownerId === uid, sref = db.doc('rooms/' + roomId + '/sessions/' + x.k.doc);
        var b = asHost ? box(id + '|host', sref.collection('rtcHost')) : box(id + '|me', sref.collection('rtcTo').doc(uid).collection('msgs'));
        if (asHost && d.status === 'live' && d.voice && d.voice.on && Date.now() - (seenAt[id] || 0) > VOICE_SEEN_MS) {   // 방장이 살아 있다는 표시를 새로 적는다
          seenAt[id] = Date.now();
          sref.update({ 'voice.seen': t }).then(null, noop);
        }
        return b.sub.ready.then(function () {
          return { voiceOn: voiceOn(sessData(id) || d, now()), msgs: b.list.filter(function (m) { return m.seq > after; }).map(function (m) { return { seq: m.seq, from: m.from, fromName: m.fromName, type: m.type, tag: m.tag, data: m.data }; }) };
        });
      });
    }, full);

    // ---------- 교회 전체 ----------
    function gatheringView(g) { return { id: g.id, type: g.type, name: g.name, days: g.days || [], time: g.time, alarmBeforeMin: g.alarmBeforeMin || 0, on: !!g.on }; }
    function sermonView(s) { return { id: s.id, type: s.type, title: s.title, scripture: s.scripture || '', text: s.text || '', audioId: s.audioId || '', durationSec: s.durationSec || 0, youtubeUrl: s.youtubeUrl || '', date: s.date, authorName: s.authorName || '목사님' }; }
    function gatheringList() { return gatherings.length ? gatherings : DEFAULT_GATHERINGS; }
    function church() { return ready().then(function () { return needAll(['gatherings', 'sermons', 'themes']); }); }
    def('getChurch', function () {
      var t = now();
      return {
        gatherings: gatheringList().map(gatheringView),
        themes: themes.slice().sort(function (a, b) { return UNITS.indexOf(a.unit) - UNITS.indexOf(b.unit) || (a.periodKey < b.periodKey ? -1 : 1); }).map(function (th) { return themeView(th, t); }),
        sermons: sermons.slice().sort(function (a, b) { return timeMs(b.date) - timeMs(a.date); }).map(sermonView)
      };
    }, church);
    def('saveGathering', function (x) {
      needPastor(); x = x || {};
      var list = gatheringList(), seeded = !gatherings.length, g = null;
      if (x.id) list.forEach(function (o) { if (o.id === str(x.id)) g = o; });
      var name = cap(str(x.name !== undefined ? x.name : (g && g.name)), 40, '모임 이름');
      if (!name) fail('모임 이름을 적어 주세요');
      var p = g ? clone(g) : { id: db.collection('gatherings').doc().id, type: cap(str(x.type), 40, '모임 종류') || name, days: [], time: '19:00', alarmBeforeMin: 30, on: true, ord: now() };
      p.name = name;
      if (x.days !== undefined) p.days = daysOf(x.days);
      if (x.time !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(str(x.time))) fail('시간을 정해 주세요'); p.time = str(x.time); }
      if (x.alarmBeforeMin !== undefined) p.alarmBeforeMin = Math.round(num(x.alarmBeforeMin, 0, 1440, 0));
      if (x.on !== undefined) p.on = !!x.on;
      var b = db.batch();
      function put(o) { var d = clone(o); delete d.id; b.set(db.doc('gatherings/' + o.id), d); }
      if (seeded) DEFAULT_GATHERINGS.forEach(function (o) { if (o.id !== p.id) put(o); });   // 처음 고칠 때 기본 넷을 함께 저장한다
      put(p);
      return commit(b).then(function () { return gatheringView(p); });
    }, church);
    def('saveSermon', function (x) {
      needPastor(); x = x || {};
      var t = now(), title = cap(str(x.title), 100, '설교 제목');
      if (!title) fail('설교 제목을 적어 주세요');
      var url = youtubeOf(x.youtubeUrl), text = cap(str(x.text), 20000, '설교 글'), audioId = str(x.audioId);
      if (!text && !audioId && !url) fail('글, 음성, 유튜브 가운데 하나는 넣어 주세요');
      var dateMs = hasVal(x.date) ? timeMs(x.date) : t; if (isNaN(dateMs)) dateMs = t;
      var old = null; if (x.id) sermons.forEach(function (o) { if (o.id === str(x.id)) old = o; });
      var ref = old ? db.doc('sermons/' + old.id) : db.collection('sermons').doc();
      var p = { type: cap(str(x.type), 40, '설교 종류') || 'daily', title: title, scripture: cap(str(x.scripture), 100, '본문 말씀'), text: text, audioId: audioId,
        durationSec: num(x.durationSec, 0, 86400, 0), youtubeUrl: url, date: iso(dateMs), dateMs: dateMs, authorName: old ? old.authorName || '목사님' : myName() || '목사님', createdAt: old ? old.createdAt || iso(t) : iso(t) };
      var check = audioId && audioId.indexOf('/') < 0 ? db.doc('audio/' + audioId).get().then(function (snap) { if (!snap.exists) fail('음성을 찾지 못했습니다. 다시 녹음해 주세요'); }) : Promise.resolve();
      return check.then(function () { return timeout(ref.set(p)); }).then(function () { p.id = ref.id; return sermonView(p); });
    }, church);
    def('deleteSermon', function (sermonId) {
      needPastor(); sermonId = str(sermonId);
      if (!sermonId || sermonId.indexOf('/') >= 0) return true;
      return timeout(db.doc('sermons/' + sermonId).delete()).then(function () { return true; });
    }, church);
    def('saveTheme', function (x) {
      needPastor(); x = x || {};
      var unit = str(x.unit), key = str(x.periodKey), title = cap(str(x.title), 100, '주제');
      if (UNITS.indexOf(unit) < 0 || !key) fail('어느 기간의 주제인지 골라 주세요');
      var m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(key);
      if (!m || (unit === 'year' && m[2]) || (unit === 'month' && (!m[2] || m[3])) || (unit === 'week' && !m[3])) fail('어느 기간의 주제인지 골라 주세요');
      if (unit === 'week') key = ymd(monday(new Date(+m[1], +m[2] - 1, +m[3], 12, 0)));       // 그 주 월요일로 맞춘다
      if (!title) fail('주제를 적어 주세요');
      // 같은 기간은 하나만: 문서 이름이 "단위_기간" 이라 있으면 덮어쓴다
      var id = unit + '_' + key, rd = readingIn(x.reading), b = db.batch(), oldId = str(x.id);
      var p = { unit: unit, periodKey: key, title: title, body: cap(str(x.body), 5000, '기도문'), reading: rd ? { kind: 'record', audioId: rd.audioId, durationSec: rd.durationSec } : null, updatedAt: iso(now()) };
      b.set(db.doc('themes/' + id), p);
      if (oldId && oldId !== id && oldId.indexOf('/') < 0 && themes.some(function (o) { return o.id === oldId; })) b.delete(db.doc('themes/' + oldId));   // 기간을 바꿔 저장했으면 옛 자리는 비운다
      return commit(b).then(function () { p.id = id; return themeView(p, now()); });
    }, church);
    def('deleteTheme', function (themeId) {
      needPastor(); themeId = str(themeId);
      if (!themeId || themeId.indexOf('/') >= 0) return true;
      return timeout(db.doc('themes/' + themeId).delete()).then(function () { return true; });
    }, church);

    // ---------- 알림 목록 (저장하지 않고 읽을 때 이 기기에서 만든다) ----------
    def('listAlerts', function () {
      var t = now(), out = [], ids = joinedIds();
      return Promise.all(ids.map(function (id) { return noticesOf(id).catch(function () { return []; }); })).then(function (notices) {
        ids.forEach(function (id, i) {
          var r = rooms[id], m = myRooms[id];
          sessionsOf(id).forEach(function (x) {
            var d = x.d, sid = id + '_' + x.sid, st = statusOf(d, t), start = effStart(d, t), topics = topicsOf(d), n = topics.length;
            var what = n ? topics[0].title + (n > 1 ? ' 외 ' + (n - 1) + '개' : '') : '교회 기도 주제', when = mdhm(start);
            var posted = d.postedAt ? timeMs(d.postedAt) : NaN;
            if (n && posted <= t && posted > t - 7 * DAY) out.push({ id: 'a-t-' + sid, kind: 'topic', title: r.name + '에 새 기도 제목이 올라왔습니다', body: when + '에 함께 기도합니다 · ' + what, at: d.postedAt, roomId: id, sessionId: sid, sermonId: null });
            if (st === 'ended') {
              var endedAt = (d.live && d.live.endedAt) || (d.live && d.status === 'live' ? finishAt(d.live) : start);
              if (endedAt > t - 14 * DAY) out.push({ id: 'a-e-' + sid, kind: 'session', title: r.name + ' 기도를 마쳤습니다', body: ((d.live && d.live.people) || 1) + '명이 함께 기도했습니다', at: iso(endedAt), roomId: id, sessionId: sid, sermonId: null });
              return;
            }
            var before = m.alarmOn !== false ? (typeof m.alarmBeforeMin === 'number' ? m.alarmBeforeMin : 10) : (d.alarmBeforeMin || 0), fireAt = start - before * MIN;
            if (fireAt <= t + DAY) out.push({ id: 'a-s-' + sid, kind: 'session', title: st === 'live' ? r.name + ' 기도가 열려 있습니다' : (before ? before + '분 전 알림 · ' : '') + r.name + ' 기도 ' + when, body: what, at: iso(fireAt), roomId: id, sessionId: sid, sermonId: null });
          });
          notices[i].forEach(function (nt) {
            if (nt.notify !== false) out.push({ id: 'a-n-' + id + '_' + nt.id, kind: 'notice', title: r.name + ' 공지 · ' + nt.title, body: nt.body || '', at: nt.createdAt, roomId: id, sessionId: null, sermonId: null });
          });
        });
        sermons.forEach(function (sm) {
          var g = null; gatheringList().forEach(function (o) { if (!g && o.type === sm.type) g = o; });
          out.push({ id: 'a-m-' + sm.id, kind: 'sermon', title: (g ? g.name : sm.type) + ' · ' + sm.title, body: (sm.scripture ? sm.scripture + ' · ' : '') + (sm.authorName || '목사님'), at: sm.date, roomId: null, sessionId: null, sermonId: sm.id });
        });
        return out.sort(function (a, b) { return timeMs(b.at) - timeMs(a.at); }).slice(0, 100);
      });
    }, function () { return full(['gatherings', 'sermons']); });

    // ---------- 뒷정리: 쓰지 않는 듣기를 닫는다 ----------
    var sweepT = 0;
    function startTimers() {
      if (sweepT) return;
      sweepT = setInterval(function () {
        var t = Date.now();
        Object.keys(chats).forEach(function (id) { var c = chats[id]; if (!c.cbs.length && t - c.touched > 30000) { try { c.sub.stop(); } catch (e) {} delete chats[id]; } });
        Object.keys(boxes).forEach(function (key) { var b = boxes[key]; if (t - b.touched > 40000) { try { b.sub.stop(); } catch (e) {} delete boxes[key]; } });
      }, 15000);
      if (sweepT && sweepT.unref) sweepT.unref();
    }
    // 기억해 둔 것을 모두 버린다 (시험과, 화면에서 "새로 받기"가 필요할 때)
    S._forget = function () { mem = {}; tstat = {}; };
    // 모든 듣기를 닫는다 (시험이 끝날 때)
    S._stop = function () {
      stopped = true; clearInterval(sweepT); sweepT = 0; clearTimeout(freshT);
      Object.keys(subs).forEach(function (k) { try { subs[k].stop(); } catch (e) {} }); subs = {};
      Object.keys(RS).forEach(stopRoom);
      Object.keys(chats).forEach(function (k) { try { chats[k].sub.stop(); } catch (e) {} }); chats = {};
      Object.keys(boxes).forEach(function (k) { try { boxes[k].sub.stop(); } catch (e) {} }); boxes = {};
      watchers = {};
    };
    S._serverOffset = function () { return { offset: offset, measuredAt: offsetAt }; };
    return S;
  }

  // ---------- 설정값이 맞는지 살펴본다 (설정 화면의 "연결 확인하기") ----------
  // 익명 로그인이 되는지, 데이터베이스가 있는지, 규칙이 게시됐는지를 차례로 본다. 실패하면 무엇을 고쳐야 하는지 한국어로 알려 준다
  function testConfig(c) {
    return loadSdk().then(function (f) {
      var same = null; f.apps.forEach(function (a) { if (a.options && a.options.projectId === c.projectId && a.options.apiKey === c.apiKey) same = a; });
      var fresh = !same, app = same || f.initializeApp(pickConfig(c), f.apps.length ? 'check-' + Date.now() : '[DEFAULT]');
      var auth = app.auth(), db = app.firestore();
      if (fresh) useEmulator(c, auth, db);
      function bad(msg) { var e = new Error(msg); e.user = true; return e; }
      function done(v) { return fresh && app.name !== '[DEFAULT]' ? app.delete().then(function () { return v; }, function () { return v; }) : v; }
      var signed = auth.currentUser ? Promise.resolve() : auth.signInAnonymously();
      return timeout(signed, 20000).then(null, function (e) {
        var code = String((e && e.code) || '');
        if (e && e.user) throw bad('파이어베이스가 답하지 않습니다. 인터넷 연결을 확인해 주세요');
        if (/operation-not-allowed|admin-restricted-operation/.test(code)) throw bad('익명 로그인이 꺼져 있습니다. 파이어베이스 콘솔의 Authentication > 로그인 방법(Sign-in method)에서 "익명(Anonymous)"을 켜 주세요');
        if (/api-key|invalid-api-key/.test(code)) throw bad('apiKey 가 맞지 않습니다. 콘솔의 설정값을 다시 복사해 붙여 넣어 주세요');
        if (/configuration-not-found/.test(code)) throw bad('이 프로젝트에 Authentication 이 아직 켜져 있지 않습니다. 콘솔의 Authentication 에서 "시작하기"를 누르고 익명 로그인을 켜 주세요');
        if (/network-request-failed/.test(code)) throw bad('파이어베이스에 닿지 못했습니다. 인터넷 연결을 확인해 주세요');
        throw bad('익명 로그인을 하지 못했습니다 (' + (code || '알 수 없는 오류') + ')');
      }).then(function () {
        return timeout(db.collection('gatherings').limit(1).get({ source: 'server' }), 20000).then(null, function (e) {
          var code = String((e && e.code) || '');
          if (/permission-denied/.test(code)) throw bad('로그인은 됐지만 자료를 읽지 못했습니다. 규칙이 아직 게시되지 않았습니다. 설치 안내의 "규칙 붙여 넣기"를 한 뒤 다시 확인해 주세요');
          if (/not-found|failed-precondition/.test(code)) throw bad('Firestore 데이터베이스가 아직 없습니다. 콘솔의 Firestore 에서 "데이터베이스 만들기"를 해 주세요');
          throw bad('데이터베이스에 닿지 못했습니다. Firestore 데이터베이스를 만들었는지, 인터넷이 되는지 확인해 주세요');
        });
      }).then(function () {
        // 교회 코드 문서가 읽히면 규칙이 열려 있는 것이다(테스트 모드). 막혀야 맞다
        return timeout(db.doc('secret/church').get({ source: 'server' }), 20000).then(function () {
          throw bad('연결은 되지만 규칙이 열려 있습니다(테스트 모드로 보입니다). 이대로는 누구나 모든 자료를 읽고 고칠 수 있습니다. 설치 안내의 규칙을 붙여 넣고 게시한 뒤 다시 확인해 주세요');
        }, function (e) {
          if (e && e.user) throw e;
          if (!/permission-denied/.test(String((e && e.code) || ''))) throw bad('규칙을 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요');
          return { ok: true, note: '프로젝트 ' + c.projectId + ' · 익명 로그인, 자료 읽기, 규칙을 확인했습니다' };
        });
      }).then(done, function (e) { return Promise.resolve(done(null)).then(function () { throw e; }); });
    });
  }

  W.FirebaseStore = make({});
  W.FirebaseStore._make = make;
  W.FirebaseStore._test = testConfig;
  W.FirebaseStore._sdkVersion = SDK;
})();
