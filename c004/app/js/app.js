/* 시작과 알람.
   알람: 앱이 열려 있는 동안 다가오는 기도 시간·교회 모임을 살펴, 화면 위에 알람 띠를 내리고
   음성 안내가 켜져 있으면 읽어 준다. 브라우저 알림 권한이 있으면 Notification 도 보낸다.
   앱을 닫았을 때 오는 알람은 아직 없다. */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var KEY = 'hamkke.c004.ui.fired', memFired = {}, hideT = 0, shownPath = '';
  // 알람이 가리키는 화면에 들어가면 띠는 저절로 걷힌다
  window.addEventListener('hashchange', function () { if (shownPath && location.hash.indexOf('#' + shownPath) === 0) { shownPath = ''; clearTimeout(hideT); U.clear(U.$('banners')); } });
  function fired() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return memFired; } }
  function mark(k) { var f = fired(), now = Date.now(); f[k] = now; Object.keys(f).forEach(function (x) { if (now - f[x] > 3 * 86400000) delete f[x]; }); memFired = f; try { localStorage.setItem(KEY, JSON.stringify(f)); } catch (e) {} }
  // 지금 다른 소리(말씀, 낭독, 미리 듣기)가 나고 있는가. 그럴 때는 알람을 소리 내어 읽지 않는다
  function soundBusy() { return U.soundBusy() || Voice.st.speaking; }
  function show(title, body, path, go) {
    var box = U.$('banners'); U.clear(box); clearTimeout(hideT);
    function close() { shownPath = ''; U.clear(box); }
    shownPath = path;
    box.appendChild(h('div', { class: 'banner', role: 'alert' },
      h('div', null, h('b', null, title), body ? h('small', null, body) : null),
      h('div', { class: 'two' },
        h('button', { type: 'button', class: 'btn sm', onclick: function () { close(); A.go(path); } }, go || '들어가기'),
        h('button', { type: 'button', class: 'btn line sm', onclick: close }, '닫기'))));
    hideT = setTimeout(close, 30000);
    if (location.hash.indexOf('#/alerts') !== 0) A.setNewAlert(true);
    // 음성 안내가 켜져 있으면 알람도 읽는다. 다른 소리가 나는 중이면 띠만 보여 준다
    if (Voice.can() && !soundBusy()) Voice.say(title + '. ' + (body ? body + '. ' : '') + '화면 위의 ' + (go || '들어가기') + ' 단추를 누르세요.');
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        var n = new Notification(title, { body: body || '', tag: path });
        n.onclick = function () { window.focus(); A.go(path); n.close(); };
      }
    } catch (e) {}
  }
  function check() {
    var me = A.me(); if (!me || !me.name) return;
    var now = Date.now();
    Promise.all([Store.listSessions({ from: U.iso(now - 3600000), to: U.iso(now + 4 * 3600000) }), Store.listRooms(), Store.getChurch()]).then(function (r) {
      var rooms = {}, f = fired(), pick = null;
      r[1].forEach(function (x) { rooms[x.id] = x; });
      r[0].forEach(function (s) {
        var room = rooms[s.roomId]; if (!room || !room.joined || !room.alarm.on || s.status === 'ended') return;
        if (location.hash.indexOf('#/session/' + s.id) === 0) return;
        var start = U.ms(s.startAt), before = room.alarm.beforeMin, k1 = s.id + '@' + s.startAt + '#before', k2 = s.id + '@' + s.startAt + '#start';
        var what = Views.whatLine(s);
        if (now >= start && now < start + 10 * 60000) { if (!f[k2]) { mark(k2); mark(k1); pick = [s.status === 'live' ? room.name + ' 기도가 시작됐습니다' : '지금 ' + room.name + ' 기도 시간입니다', what, '/session/' + s.id, '들어가기']; } }
        else if (before > 0 && now >= start - before * 60000 && now < start && !f[k1]) { mark(k1); if (!pick) pick = [Math.max(1, Math.ceil((start - now) / 60000)) + '분 뒤에 ' + room.name + ' 기도가 시작됩니다', what, '/session/' + s.id, '들어가기']; }
      });
      var today = new Date(), dow = today.getDay();
      r[2].gatherings.forEach(function (g) {
        if (!g.on || g.type === 'daily' || g.days.indexOf(dow) < 0 || !/^\d\d:\d\d$/.test(g.time)) return;
        var t = new Date(today); t.setHours(Number(g.time.slice(0, 2)), Number(g.time.slice(3)), 0, 0);
        var k = g.id + '@' + U.ymd(today) + g.time, left = t.getTime() - now;
        if (left <= g.alarmBeforeMin * 60000 && left > -10 * 60000 && !f[k]) { mark(k); if (!pick) pick = [left > 60000 ? Math.ceil(left / 60000) + '분 뒤에 ' + g.name + '입니다' : '지금 ' + g.name + ' 시간입니다', '교회 모임 · ' + U.clockHM(g.time), '/sermon', '말씀 보기']; }
      });
      if (pick) show(pick[0], pick[1], pick[2], pick[3]);
    }).catch(function () {});
  }
  window.Alarms = { check: check };

  // 뒤에서 새로 받은 자료가 지금 보이는 것과 다르면, 읽기만 하는 화면에 한해 조용히 고쳐 그린다.
  // 글을 쓰는 중이거나 창이 떠 있거나 소리가 나는 중이면 건드리지 않는다 (다음에 화면을 옮길 때 새 자료가 보인다)
  var freshT = 0;
  window.addEventListener('store:fresh', function () {
    clearTimeout(freshT);
    freshT = setTimeout(function () {
      if (document.hidden) return;
      var p = (location.hash.replace(/^#/, '') || '/today').split('?')[0];
      if (!/^\/(today|mine|alerts|rooms|alarm|room\/[^/]+)$/.test(p)) return;
      var el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (document.querySelector('.chat, .sheet')) return;
      if ((window.Voice && Voice.st && Voice.st.speaking) || (U.soundBusy && U.soundBusy())) return;
      A.render();
    }, 300);
  });
  // 다른 기기에서 이름이나 목사님 권한이 바뀌었으면 받아들인다
  window.addEventListener('store:user', function (ev) { if (ev.detail && ev.detail.id) { A.setMe(ev.detail); A.render(); } });

  // 구글에 연결했을 때: 자주 여는 화면의 자료를 미리 받아 둔다. 그 화면을 처음 열 때 기다리지 않게
  function warm() {
    if (window.STORE_KIND !== 'remote' || !A.me() || !A.me().name) return;
    ['listMyRequests', 'listAlerts', 'getChurch', 'listRooms'].forEach(function (n) { try { Store[n]().then(null, function () {}); } catch (e) {} });
  }

  A.boot().then(function () {
    setTimeout(warm, 1500);
    setTimeout(check, 4000);
    setInterval(check, 60000);   // 알람은 분 단위라 1분에 한 번이면 된다 (구글 쪽을 덜 부른다)
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
  });
})();
