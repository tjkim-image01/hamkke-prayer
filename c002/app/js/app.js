/* 시작과 알람.
   알람: 앱이 열려 있는 동안 다가오는 기도 시간·교회 모임을 살펴, 화면 위 알림 띠를 띄우고
   브라우저 알림 권한이 있으면 Notification 도 보낸다. 앱을 닫았을 때 오는 알람은 아직 없다. */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var KEY = 'hamkke.c002.ui.fired', memFired = {}, hideT = 0;
  function fired() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return memFired; } }
  function mark(k) { var f = fired(), now = Date.now(); f[k] = now; Object.keys(f).forEach(function (x) { if (now - f[x] > 3 * 86400000) delete f[x]; }); memFired = f; try { localStorage.setItem(KEY, JSON.stringify(f)); } catch (e) {} }
  function dot(on) { var a = U.$('dockAlerts'), d = a.querySelector('.dot'); if (on && !d) a.appendChild(h('i', { class: 'dot' })); if (!on && d) d.remove(); }
  function show(title, body, path) {
    var box = U.$('banners'); U.clear(box); clearTimeout(hideT);
    function close() { U.clear(box); }
    box.appendChild(h('div', { class: 'banner', role: 'alert' },
      h('div', { class: 'grow' }, h('b', null, title), body ? h('small', null, body) : null),
      h('button', { type: 'button', class: 'btn', onclick: function () { close(); A.go(path); } }, '들어가기'),
      h('button', { type: 'button', class: 'x', 'aria-label': '알림 닫기', onclick: close }, '×')));
    hideT = setTimeout(close, 30000);
    dot(location.hash.indexOf('#/alerts') !== 0);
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
        var what = Views.topicLine(s) + (s.topics.length > 1 ? ' 외 ' + (s.topics.length - 1) + '개' : '');
        if (now >= start && now < start + 10 * 60000) { if (!f[k2]) { mark(k2); mark(k1); pick = [s.status === 'live' ? room.name + ' 기도가 시작됐습니다' : '지금 ' + room.name + ' 기도 시간입니다', what, '/session/' + s.id]; } }
        else if (before > 0 && now >= start - before * 60000 && now < start && !f[k1]) { mark(k1); if (!pick) pick = [Math.max(1, Math.ceil((start - now) / 60000)) + '분 뒤 ' + room.name + ' 기도가 시작됩니다', what, '/session/' + s.id]; }
      });
      var today = new Date(), dow = today.getDay();
      r[2].gatherings.forEach(function (g) {
        if (!g.on || g.type === 'daily' || g.days.indexOf(dow) < 0 || !/^\d\d:\d\d$/.test(g.time)) return;
        var t = new Date(today); t.setHours(Number(g.time.slice(0, 2)), Number(g.time.slice(3)), 0, 0);
        var k = g.id + '@' + U.ymd(today) + g.time, left = t.getTime() - now;
        if (left <= g.alarmBeforeMin * 60000 && left > -10 * 60000 && !f[k]) { mark(k); if (!pick) pick = [left > 60000 ? Math.ceil(left / 60000) + '분 뒤 ' + g.name + '입니다' : '지금 ' + g.name + ' 시간입니다', '교회 모임 · ' + g.time, '/sermon']; }
      });
      if (pick) show(pick[0], pick[1], pick[2]);
    }).catch(function () {});
  }
  window.Alarms = { check: check, dot: dot };

  A.boot().then(function () {
    setTimeout(check, 6500);
    setInterval(check, 20000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
  });
})();
