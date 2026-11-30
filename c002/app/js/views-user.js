/* 사용자 화면: 첫 인사, 오늘, 기도방 목록, 방 첫 화면, 기도 부탁하기, 내 기도, 알림, 설정 */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var introSeen = false;
  function link(u) { return U.safeUrl(u); }
  function gName(church, type) { var g = (church.gatherings || []).filter(function (x) { return x.type === type; })[0]; return g ? g.name : type; }
  function topicLine(s) { return s.topics.length ? s.topics[0].title : (s.themes.length ? s.themes[0].title : '기도 제목 준비 중'); }
  function splitLines(t, n) { // 카드 제목을 두세 줄로 고르게 나눈다
    var w = String(t).split(/\s+/), lines = [], cur = '';
    var per = Math.max(4, Math.ceil(String(t).length / (n || 3)));
    w.forEach(function (x) { if (cur && (cur + ' ' + x).length > per + 1) { lines.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x; });
    if (cur) lines.push(cur); return lines.join('\n');
  }
  function sessionTag(s) { return s.status === 'live' ? '진행 중' : s.status === 'ended' ? '마침' : (U.ms(s.startAt) < Date.now() ? '곧 시작' : (U.dayDiff(s.startAt) === 0 ? U.rel(s.startAt) : U.dayWord(s.startAt))); }
  window.Views = { topicLine: topicLine, sessionTag: sessionTag, gName: gName, splitLines: splitLines };

  // ---------- 첫 인사 ----------
  A.route(/^\/hello$/, function (ctx) {
    ctx.hud({ sec: 1, name: '처음' });
    var input = h('input', { class: 'inp big', type: 'text', maxlength: '20', autocomplete: 'name', placeholder: '예: 박은혜', enterkeyhint: 'done' });
    function submit(ev) {
      ev.preventDefault();
      Store.setName(input.value).then(function (u) { A.setMe(u); A.go('/today'); }, U.oops);
    }
    ctx.show(h('form', { class: 'hello', onsubmit: submit },
      h('p', { class: 'eyebrow rise' }, (window.APP_CONFIG && APP_CONFIG.churchName) || '', ' ■ 처음 오셨습니다'),
      h('h1', { class: 'big' }, h('span', { class: 'rise d1' }, '함께'), h('em', { class: 'rise d2' }, '기도해요.')),
      h('p', { class: 'sub rise d3' }, '기도방에서 부를 이름을 적어 주세요. 가입은 따로 없고, 이름은 설정에서 바꿀 수 있습니다.'),
      h('div', { class: 'rise d4', style: 'display:flex;flex-direction:column;gap:14px' }, U.field('이름', input), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn glow' }, '시작하기')))));
    ctx.later(function () { input.focus(); }, 900);
  });

  // ---------- 오늘 ----------
  A.route(/^\/today$/, function (ctx) {
    ctx.hud({ sec: 1, name: '오늘' });
    var from = U.day0(), to = new Date(from.getTime() + 2 * 86400000 - 1);
    return Promise.all([Store.getChurch(), Store.listSessions({ from: U.iso(from), to: U.iso(to) }), Store.listRooms()]).then(function (r) {
      var church = r[0], sessions = r[1], rooms = r[2].filter(function (x) { return x.joined; });
      var posts = typeof Store._listRoomPosts === 'function' ? Promise.all(rooms.map(function (rm) { return Store._listRoomPosts(rm.id).catch(function () { return []; }); })) : Promise.resolve([]);
      return posts.then(function (pp) { build(church, sessions, rooms, pp); });
    });
    function build(church, sessions, rooms, pp) {
      if (!ctx.alive()) return;
      var cards = [], now = Date.now(), nPray = 0;
      var sermon = church.sermons[0];
      if (window.Guide && !Guide.seen()) cards.push({ c: 'coal', k: '처음이신가요', tag: '사용 안내', h: '무엇을 어디서\n하는지', f: '안내 보기 →', go: '/guide' });   // 안내를 한 번 열면 사라진다
      if (sermon) cards.push({ c: 'blush', k: U.dayDiff(sermon.date) === 0 ? Views.gName(church, sermon.type) : Views.gName(church, sermon.type) + ' ' + U.md(sermon.date), tag: sermon.scripture || '', h: Views.splitLines(sermon.title, 2), f: (sermon.audioId ? '설교 듣기' : sermon.youtubeUrl ? '설교 보기' : '설교 읽기') + ' →', serif: true, go: '/sermon/' + sermon.id });
      var order = { live: 0, scheduled: 1, ended: 2 }, palette = ['acc', 'cream', 'lav', 'sky', 'butter', 'coral'];
      sessions = sessions.filter(function (s) { return s.status !== 'ended' || U.dayDiff(s.startAt) === 0; })
        .sort(function (a, b) { return order[a.status] - order[b.status] || U.ms(a.startAt) - U.ms(b.startAt); }).slice(0, 6);
      sessions.forEach(function (s, i) {
        if (s.status !== 'ended') nPray++;
        cards.push({ c: palette[i % palette.length], k: s.roomName, tag: Views.sessionTag(s), h: Views.splitLines(Views.topicLine(s), 3), f: U.hm(s.startAt) + ' · ' + (s.status === 'live' ? s.people + '명 기도 중' : '제목 ' + s.topics.length + '개'), go: '/session/' + s.id });
      });
      var next = sessions.filter(function (s) { return s.status === 'scheduled'; })[0];
      if (next) cards.push({ c: 'butter', k: next.roomName, tag: Views.sessionTag(next), h: U.hm(next.startAt), f: next.people + '명 대기 중', num: true, go: '/session/' + next.id });
      var seen = {};
      pp.forEach(function (list, i) { list.forEach(function (q) {
        if (seen[q.id] || now - U.ms(q.createdAt) > 2 * 86400000) return; seen[q.id] = 1;
        cards.push({ c: 'coral', k: rooms[i].name + ' · 영상', tag: U.rel(q.createdAt), h: Views.splitLines(q.text || '유튜브 영상 기도', 3), f: '유튜브 열기 →', href: link(q.youtubeUrl) });
      }); });
      var tc = { year: 'coal', month: 'lav', week: 'sky' };
      church.themes.filter(function (t) { return t.state === 'now'; }).forEach(function (t) {
        cards.push({ c: tc[t.unit], k: '교회 · ' + U.UNIT_NAME[t.unit], tag: U.periodLabel(t.unit, t.periodKey), h: Views.splitLines(t.title, 3), f: t.reading ? '낭독 ' + U.mmss(t.reading.durationSec) : '기도 순서 맨 앞', go: next ? '/session/' + next.id : null, tip: t.body });
      });
      var dow = new Date().getDay();
      church.gatherings.filter(function (g) { return g.on && g.type !== 'daily' && g.days.indexOf(dow) >= 0; }).forEach(function (g) {
        cards.push({ c: 'cream', k: '교회 모임', tag: '오늘', h: g.name, f: g.time, go: '/sermon' });
      });
      if (!rooms.length) cards.push({ c: 'coal', k: '기도방', tag: '아직 없음', h: '함께할 방\n고르기', f: '기도방 찾기 →', go: '/rooms' });
      cards = cards.slice(0, 12);

      var typed = h('p', { class: 'typed', 'aria-hidden': 'true' }), wall = h('div', { class: 'wall' });
      cards.forEach(function (c, i) {
        var kids = [h('span', { class: 'pc-top' }, h('span', null, c.k), h('span', null, c.tag)), h('h3', { class: c.serif ? 'serif' : (c.num ? 'num' : '') }, c.h), h('span', { class: 'pc-foot' }, c.f)];
        var attrs = { class: 'pc c-' + c.c, vars: { '--i': i } };
        if (c.href) { attrs.href = c.href; attrs.target = '_blank'; attrs.rel = 'noopener'; wall.appendChild(h('a', attrs, kids)); }
        else if (c.go) { attrs.href = '#' + c.go; wall.appendChild(h('a', attrs, kids)); }
        else { attrs.type = 'button'; attrs.onclick = function () { U.toast(c.tip || c.h.replace(/\n/g, ' ')); }; wall.appendChild(h('button', attrs, kids)); }
      });
      var cnt = h('span', null, '00'), lead = h('div', { class: 'lead' },
        h('h2', null, nPray ? '오늘 함께할 기도 ' : '오늘은 기도 시간이 ', h('em', null, nPray ? U.countWord(nPray) + '.' : '없습니다.')),
        h('p', { class: 'count' }, U.longDay(), h('b', null, cnt, h('small', null, '/' + U.two(cards.length)))));
      var sec = ctx.scene; sec.classList.add('fixed');
      ctx.show(typed, h('div', { class: 'wall-wrap' }, wall), lead);
      function flat() { typed.hidden = true; wall.classList.add('go', 'flat'); sec.classList.add('s-flat'); lead.classList.add('on'); cnt.textContent = U.two(cards.length); }
      if (U.still || introSeen) { flat(); return; }
      introSeen = true;
      var parts = [{ t: '오늘 무엇을 위해 ', cls: '' }, { t: '기도할까요', cls: 'em' }], chars = [], i = 0, caret = h('i', { class: 'caret' });
      parts.forEach(function (p) { p.t.split('').forEach(function (ch) { chars.push({ ch: ch === ' ' ? ' ' : ch, cls: p.cls }); }); });
      typed.appendChild(caret);
      (function nextCh() {
        if (i >= chars.length) { ctx.later(fly, 520); return; }
        typed.insertBefore(h('span', { class: chars[i].cls }, chars[i].ch), caret); i++; ctx.later(nextCh, 64);
      })();
      function fly() {
        typed.classList.add('out');
        ctx.later(function () {
          typed.hidden = true; wall.classList.add('go'); lead.classList.add('on');
          cards.forEach(function (c, k) { ctx.later(function () { cnt.textContent = U.two(k + 1); }, 420 + k * 85); });
          ctx.later(function () { wall.classList.add('flat'); sec.classList.add('s-flat'); }, 3400);
        }, 380);
      }
    }
  });

  // ---------- 기도방 목록 ----------
  A.route(/^\/rooms$/, function (ctx) {
    ctx.hud({ sec: 2, name: '기도방' });
    return Store.listRooms().then(function (rooms) {
      var input = h('input', { class: 'inp', type: 'search', name: 'q', 'aria-label': '방 이름 또는 초대 코드', placeholder: '방 이름 또는 초대 코드', autocomplete: 'off', oninput: function () { draw(); } });
      var wall = h('div', { class: 'wall grid go' }), wrap = h('div');
      function findByCode(ev) {
        ev.preventDefault(); var key = input.value.trim(); if (!key) { input.focus(); return; }
        var byName = rooms.filter(function (r) { return r.name.indexOf(key) >= 0; });
        if (byName.length) { if (byName.length === 1) A.go('/room/' + byName[0].id); return; }
        Store.joinRoom(key).then(function (r) { U.toast(r.name + '에 등록했습니다'); A.go('/room/' + r.id); }, U.oops);
      }
      function draw() {
        var key = input.value.trim(), list = rooms.filter(function (r) { return !key || r.name.indexOf(key) >= 0; });
        U.clear(wall);
        list.forEach(function (r, i) {
          wall.appendChild(h('a', { class: 'pc c-' + U.COLORS[rooms.indexOf(r) % U.COLORS.length], href: '#/room/' + r.id, vars: { '--i': i } },
            h('span', { class: 'pc-top' }, h('span', null, r.schedule), h('span', null, r.memberCount + '명')),
            h('h3', null, Views.splitLines(r.name, 2)),
            h('span', { class: 'pc-foot' }, r.isOwner ? '내가 방장' : r.joined ? '등록됨' : (r.joinMode === 'code' ? '초대 코드로 등록' : '등록하기 →'))));
        });
        wrap.hidden = list.length > 0;
      }
      wrap.appendChild(h('p', { class: 'empty' }, '그 이름의 방은 없습니다. 초대 코드라면 "찾기"를 눌러 주세요.'));
      draw();
      var mine = rooms.filter(function (r) { return r.joined; }).length;
      ctx.show(h('div', { class: 'page' },
        h('div', { class: 'page-head' },
          h('p', { class: 'eyebrow rise' }, '등록한 방 ', U.two(mine), ' ■ 모든 방 ', U.two(rooms.length)),
          h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, '함께할 방'), h('em', { class: 'rise d2', style: 'display:block' }, '고르기.')),
          h('p', { class: 'sub rise d3' }, '등록한 방의 기도만 오늘 목록과 알람에 나옵니다.'),
          h('form', { class: 'rise d3', style: 'display:flex;gap:8px', onsubmit: findByCode }, h('div', { style: 'flex:1;min-width:0' }, input), h('button', { type: 'submit', class: 'btn line' }, '찾기')),
          h('div', { class: 'acts rise d4' }, h('a', { class: 'ghost', href: '#/room/new' }, '기도방 만들기'))),
        h('div', { class: 'page-body' }, wall, wrap)));
    });
  });

  // ---------- 방 첫 화면 ----------
  A.route(/^\/room\/([^/]+)$/, function (ctx, id) {
    if (id === 'new') return Views.roomForm(ctx, null);
    return Promise.all([Store.getRoom(id), Store.listNotices(id).catch(function () { return []; }), Store.listSessions({ roomId: id }).catch(function () { return []; })]).then(function (r) {
      var room = r[0], notices = r[1], sessions = r[2];
      var extra = [typeof Store._listRoomPosts === 'function' ? Store._listRoomPosts(id).catch(function () { return []; }) : [], room.isOwner ? Store.listInbox(id).catch(function () { return []; }) : []];
      return Promise.all(extra).then(function (x) { build(room, notices, sessions, x[0], x[1]); });
    });
    function build(room, notices, sessions, posts, inbox) {
      ctx.hud({ sec: 2, name: room.name, room: room.name });
      var canSee = room.joined || room.isOwner, body = [], discord = link(room.discordUrl);
      var upcoming = sessions.filter(function (s) { return s.status !== 'ended'; }), past = sessions.filter(function (s) { return s.status === 'ended'; }).reverse();
      var pinned = notices.filter(function (n) { return n.pinned; })[0], rest = notices.filter(function (n) { return !n.pinned; });
      function reload() { A.render(); }

      if (!canSee) {
        var code = h('input', { class: 'inp', type: 'text', placeholder: '초대 코드', autocomplete: 'off', autocapitalize: 'characters' });
        body.push(h('form', { class: 'panel', onsubmit: function (ev) { ev.preventDefault(); Store.joinRoom(room.joinMode === 'code' ? code.value : room.id).then(function () { U.toast(room.name + '에 등록했습니다'); reload(); }, U.oops); } },
          h('h3', { style: 'font-weight:900;font-size:20px' }, '이 방을 등록할까요'),
          h('p', { class: 'note' }, room.joinMode === 'code' ? '이 방은 초대 코드를 넣어야 등록할 수 있습니다. 방장에게 코드를 받아 주세요.' : '누구나 등록할 수 있는 방입니다. 등록하면 공지와 기도 시간이 보입니다.'),
          room.joinMode === 'code' ? U.field('초대 코드', code) : null,
          h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn' }, '등록하기'))));
      } else {
        if (pinned) body.push(h('article', { class: 'tile c-acc' }, h('div', { class: 'tile-top' }, h('span', null, '공지 · 맨 위 고정'), h('span', null, pinned.authorName + ' · ' + U.md(pinned.createdAt))), h('h3', null, pinned.title), h('p', null, pinned.body)));
        var nx = upcoming[0];
        if (nx) body.push(h('a', { class: 'tile c-cream', href: '#/session/' + nx.id },
          h('div', { class: 'tile-top' }, h('span', null, '다음 기도 · ' + U.when(nx.startAt)), h('span', null, Views.sessionTag(nx))),
          h('h3', { class: 'serif' }, Views.topicLine(nx)),
          h('p', null, '교회 기도 주제 ' + nx.themes.length + '개 · 기도 제목 ' + nx.topics.length + '개 · 낭독 ' + U.durText(U.readSec(nx.themes.concat(nx.topics)))),
          h('span', { class: 'pc-foot', style: 'font-size:12px' }, nx.status === 'live' ? '지금 들어가기 →' : '기도 순서 보기 →')));
        else body.push(h('p', { class: 'empty' }, '아직 올라온 기도 시간이 없습니다.'));
        if (upcoming.length > 1) body.push(h('div', { class: 'rows' }, upcoming.slice(1, 4).map(function (s) {
          return h('a', { class: 'row', href: '#/session/' + s.id }, h('span', { class: 'grow' }, h('b', null, Views.topicLine(s)), h('small', null, U.when(s.startAt) + ' · 기도 제목 ' + s.topics.length + '개' + (s.repeatDays.length ? ' · ' + U.daysText(s.repeatDays) + ' 반복' : ''))), h('span', { class: 'tag' }, Views.sessionTag(s)));
        })));
        if (posts.length) {
          body.push(h('p', { class: 'h-sec' }, '올라온 영상 ', U.two(posts.length)));
          body.push(h('div', { class: 'rows' }, posts.map(function (q) {
            return h('div', { class: 'row' }, h('span', { class: 'sq c-coral' }, '영'),
              h('span', { class: 'grow' }, h('b', null, q.text || '유튜브 영상 기도'), h('small', null, (q.authorName || '이름 가림') + ' · ' + U.rel(q.createdAt) + ' · 방에 바로 올라옴')),
              h('a', { class: 'ghost', href: link(q.youtubeUrl), target: '_blank', rel: 'noopener' }, '유튜브 열기'),
              room.isOwner && typeof Store._removePost === 'function' ? h('button', { type: 'button', class: 'ghost', onclick: function () { U.ask('이 영상을 방에서 내릴까요?', '내리기', true).then(function (ok) { if (ok) Store._removePost(room.id, q.id).then(reload, U.oops); }); } }, '내리기') : null);
          })));
        }
        // 알람
        var alarm = { on: room.alarm.on, beforeMin: room.alarm.beforeMin };
        function saveAlarm() { Store.setRoomAlarm(room.id, alarm).then(function () { U.toast(alarm.on ? '알람을 ' + (alarm.beforeMin ? alarm.beforeMin + '분 전에' : '시작할 때') + ' 받습니다' : '이 방 알람을 껐습니다'); if (window.Alarms) Alarms.check(); }, U.oops); }
        var perm = ('Notification' in window) ? Notification.permission : 'none';
        body.push(h('section', { class: 'panel' },
          U.sw('이 방 알람 받기', alarm.on, function (v) { alarm.on = v; saveAlarm(); }, '기도 시간이 다가오면 알려 드립니다'),
          U.field('몇 분 전에 받을까요', U.select(U.ALARM_OPTS, alarm.beforeMin, function (v) { alarm.beforeMin = Number(v); saveAlarm(); })),
          h('p', { class: 'note' }, '지금은 앱이 열려 있는 동안에만 알려 드립니다. 앱을 닫았을 때 오는 휴대폰 알람은 아직 없습니다.'),
          perm === 'default' ? h('div', { class: 'acts' }, h('button', { type: 'button', class: 'ghost', onclick: function () { Notification.requestPermission().then(function (p) { U.toast(p === 'granted' ? '브라우저 알림을 켰습니다' : '브라우저 알림이 꺼져 있습니다'); reload(); }); } }, '브라우저 알림도 켜기')) : null));
        if (rest.length) body.push(h('details', { class: 'fold' }, h('summary', null, '지난 공지 ' + U.two(rest.length)), h('div', { class: 'rows' }, rest.map(function (n) {
          return h('div', { class: 'row', style: 'align-items:flex-start' }, h('span', { class: 'grow' }, h('b', null, n.title), h('small', null, n.authorName + ' · ' + U.md(n.createdAt)), h('small', { style: 'color:var(--ink);font-size:14px;margin-top:4px' }, n.body)));
        }))));
        if (past.length) body.push(h('details', { class: 'fold' }, h('summary', null, '지난 기도 ' + U.two(past.length)), h('div', { class: 'rows' }, past.slice(0, 8).map(function (s) {
          return h('a', { class: 'row', href: '#/session/' + s.id }, h('span', { class: 'grow' }, h('b', null, Views.topicLine(s)), h('small', null, U.when(s.startAt) + ' · ' + s.people + '명이 함께 기도 · 아멘 ' + s.amen)), h('span', { class: 'tag' }, '다시 듣기'));
        }))));
        // 방장 메뉴
        if (room.isOwner) {
          var waiting = inbox.filter(function (q) { return q.targets.some(function (t) { return t.roomId === room.id && t.status === 'received'; }); }).length;
          body.push(h('section', { class: 'tile c-coal', style: 'gap:12px' },
            h('div', { class: 'tile-top' }, h('span', null, '방장 메뉴'), h('span', null, '초대 코드 ' + room.inviteCode)),
            h('div', { class: 'acts' },
              h('a', { class: 'btn sm', href: '#/room/' + room.id + '/inbox' }, '기도 신청함 ' + waiting),
              h('a', { class: 'btn sm line', href: '#/room/' + room.id + '/plan/new' }, '기도 시간 만들기'),
              h('a', { class: 'btn sm line', href: '#/room/' + room.id + '/notice' }, '공지 쓰기'),
              h('a', { class: 'btn sm line', href: '#/room/' + room.id + '/edit' }, '방 고치기'),
              h('a', { class: 'ghost', href: '#/guide?who=host' }, '방장 안내')),
            upcoming.length ? h('div', { class: 'rows' }, upcoming.map(function (s) {
              return h('div', { class: 'row', style: 'flex-wrap:wrap;color:var(--ink)' }, h('span', { class: 'grow', style: 'min-width:150px' }, h('b', null, U.when(s.startAt) + (s.status === 'live' ? ' · 진행 중' : '')), h('small', null, '기도 제목 ' + s.topics.length + '개' + (s.repeatDays.length ? ' · ' + U.daysText(s.repeatDays) + ' 반복' : ''))),
                h('a', { class: 'ghost', href: '#/room/' + room.id + '/plan/' + s.id }, '고치기'), h('a', { class: 'ghost on', href: '#/session/' + s.id + '/host' }, '진행'),
                h('button', { type: 'button', class: 'ghost', onclick: function () { U.ask(U.when(s.startAt) + ' 기도 시간을 지울까요? 담아 둔 신청은 신청함으로 돌아갑니다.', '지우기', true).then(function (ok) { if (ok) Store.deleteSession(s.id).then(reload, U.oops); }); } }, '지우기'));
            })) : null));
        }
      }
      var acts = [];
      if (canSee && room.acceptRequests) acts.push(h('a', { class: 'btn glow', href: '#/ask?room=' + room.id }, '이 방에 기도 부탁하기'));
      if (canSee && discord) acts.push(h('a', { class: 'btn line', href: discord, target: '_blank', rel: 'noopener' }, '디스코드 열기'));
      if (room.joined && !room.isOwner) acts.push(h('button', { type: 'button', class: 'ghost', onclick: function () { U.ask(room.name + ' 등록을 해제할까요? 이 방의 기도와 알람이 더는 나오지 않습니다.', '해제하기', true).then(function (ok) { if (ok) Store.leaveRoom(room.id).then(function () { U.toast('등록을 해제했습니다'); A.go('/rooms'); }, U.oops); }); } }, '등록 해제'));
      ctx.show(h('div', { class: 'page' },
        h('div', { class: 'page-head' },
          h('a', { class: 'back', href: '#/rooms' }, '‹ 기도방'),
          h('p', { class: 'eyebrow rise' }, room.schedule + ' ■ ' + room.memberCount + '명 ■ 방장 ' + room.ownerName),
          U.kin(room.name),
          room.intro ? h('p', { class: 'sub rise d2' }, room.intro) : null,
          h('div', { class: 'acts rise d3' }, acts)),
        U.stag('page-body', body)));
    }
  });

  // ---------- 기도 부탁하기 ----------
  A.route(/^\/ask$/, function (ctx) {
    ctx.hud({ sec: 3, name: '기도 부탁하기' });
    return Store.listRooms().then(function (all) {
      var rooms = all.filter(function (r) { return r.joined || r.isOwner; });
      var st = { kind: 'text', anonymous: false, roomIds: [] };
      if (ctx.q.room && rooms.some(function (r) { return r.id === ctx.q.room && r.acceptRequests; })) st.roomIds.push(ctx.q.room);
      var text = h('textarea', { class: 'inp', rows: '6', placeholder: '예: 어머니가 금요일에 무릎 수술을 받으세요. 수술과 회복을 위해 기도 부탁드립니다.' });
      var url = h('input', { class: 'inp', type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://youtu.be/…' });
      var memo = h('input', { class: 'inp', type: 'text', maxlength: '60', placeholder: '예: 필리핀 선교지에서 온 기도 편지' });
      var fText = U.field('기도 부탁할 내용', text), fUrl = h('div', { style: 'display:flex;flex-direction:column;gap:14px', hidden: true }, U.field('유튜브 주소', url), U.field('한 줄 소개 (없어도 됩니다)', memo),
        h('p', { class: 'note box' }, '유튜브 영상은 운영자가 정리하지 않고, 고른 방에 바로 올라갑니다.'));
      var send = h('button', { type: 'submit', class: 'btn glow wide' }, '방을 골라 주세요');
      function label() { var n = st.roomIds.length; send.textContent = n ? '방 ' + n + '곳에 기도 부탁하기' : '함께 기도해 줄 방을 골라 주세요'; }
      var chips = h('div', { class: 'seg', role: 'group', 'aria-label': '함께 기도해 줄 방' }, rooms.map(function (r) {
        var b = h('button', { type: 'button', class: 'chip' + (r.acceptRequests ? '' : ' off'), 'aria-pressed': st.roomIds.indexOf(r.id) >= 0 ? 'true' : 'false', disabled: !r.acceptRequests, title: r.acceptRequests ? null : '지금은 기도 신청을 받지 않는 방입니다', onclick: function () {
          var i = st.roomIds.indexOf(r.id); if (i >= 0) st.roomIds.splice(i, 1); else st.roomIds.push(r.id); b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true'); label();
        } }, r.name);
        return b;
      }));
      label();
      function submit(ev) {
        ev.preventDefault(); send.disabled = true;
        Store.createRequest({ kind: st.kind, text: st.kind === 'text' ? text.value : memo.value, youtubeUrl: st.kind === 'youtube' ? url.value : '', anonymous: st.anonymous, roomIds: st.roomIds.slice() }).then(function (q) {
          U.burstFrom(send, 0.7); U.toast(st.kind === 'youtube' ? '방 ' + q.targets.length + '곳에 영상이 바로 올라갔습니다' : '방 ' + q.targets.length + '곳에 기도를 부탁했습니다'); A.go('/mine');
        }, function (e) { send.disabled = false; U.oops(e); });
      }
      ctx.show(h('div', { class: 'page' },
        h('div', { class: 'page-head' },
          h('a', { class: 'back', href: '#/mine' }, '‹ 내 기도'),
          h('p', { class: 'eyebrow rise' }, '내 기도 ■ 새로 쓰기'),
          h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, '기도'), h('em', { class: 'rise d2', style: 'display:block' }, '부탁하기.')),
          h('p', { class: 'sub rise d3' }, '글로 쓰거나 유튜브 영상을 골라, 함께 기도해 줄 방에 보냅니다.')),
        rooms.length ? h('form', { class: 'page-body stag', onsubmit: submit },
          U.seg([{ value: 'text', label: '글로 쓰기' }, { value: 'youtube', label: '유튜브 영상' }], 'text', function (v) { st.kind = v; fText.hidden = v !== 'text'; fUrl.hidden = v !== 'youtube'; }, '올리는 방법'),
          fText, fUrl,
          h('div', { class: 'panel' }, U.sw('이름을 가리고 올리기', false, function (v) { st.anonymous = v; }, '가린 이름은 운영자에게도 보이지 않습니다')),
          h('div', { class: 'f' }, h('span', { class: 'lbl' }, '함께 기도해 줄 방'), chips),
          send)
          : h('div', { class: 'page-body' }, h('p', { class: 'empty' }, '먼저 기도방을 등록해 주세요. 등록한 방에만 기도를 부탁할 수 있습니다.'), h('div', { class: 'acts' }, h('a', { class: 'btn', href: '#/rooms' }, '기도방 찾기')))));
    });
  });

  // ---------- 내 기도 ----------
  A.route(/^\/mine$/, function (ctx) {
    ctx.hud({ sec: 3, name: '내 기도' });
    return Store.listMyRequests().then(function (list) {
      var ids = {}; list.forEach(function (q) { q.targets.forEach(function (t) { if (t.sessionId) ids[t.sessionId] = 1; }); });
      return Promise.all(Object.keys(ids).map(function (id) { return Store.getSession(id).catch(function () { return null; }); })).then(function (ss) {
        var by = {}; ss.forEach(function (s) { if (s) by[s.id] = s; });
        var palette = ['cream', 'lav', 'sky', 'butter', 'blush'];
        var cards = list.map(function (q, i) {
          return h('article', { class: 'panel' },
            h('div', { class: 'tile c-' + palette[i % palette.length], style: 'margin:-4px -4px 0' },
              h('div', { class: 'tile-top' }, h('span', null, U.md(q.createdAt) + ' 접수됨 · 방 ' + q.targets.length + '곳'), h('span', null, q.kind === 'youtube' ? '유튜브' : (q.anonymous ? '이름 가림' : ''))),
              h('h3', { class: 'serif', style: 'font-size:clamp(18px,2vw,22px);line-height:1.45' }, q.kind === 'youtube' ? (q.text || '유튜브 영상 기도') : q.text),
              q.kind === 'youtube' && link(q.youtubeUrl) ? h('a', { class: 'pc-foot', style: 'font-size:12px;text-decoration:none', href: link(q.youtubeUrl), target: '_blank', rel: 'noopener' }, '유튜브 열기 →') : null),
            q.targets.map(function (t) {
              var s = t.sessionId ? by[t.sessionId] : null, step = t.status === 'prayed' ? 3 : t.status === 'included' ? 2 : 1, line;
              if (t.status === 'posted') line = '방에 바로 올라갔습니다';
              else if (t.status === 'prayed') line = (t.prayedAt ? U.when(t.prayedAt) + ' · ' : '') + t.people + '명이 함께 기도했습니다';
              else if (t.status === 'included') line = '기도 제목에 담겼습니다' + (s ? ' · ' + U.when(s.startAt) + (s.status === 'live' ? ' 진행 중' : ' 예정') : '');
              else line = '운영자가 확인하는 중입니다';
              return h('div', { class: 'tgt' },
                h('div', { class: 'tgt-h' }, h('b', null, t.roomName), h('span', { class: 'small', style: t.status === 'prayed' ? 'color:var(--acc);font-weight:700' : null }, line)),
                t.status === 'posted' ? null : h('div', { class: 'steps' }, h('span', { class: 'on' }, '접수'), h('span', { class: step >= 2 ? 'on' : '' }, '기도 제목에 담김'), h('span', { class: step >= 3 ? 'on' : '' }, step >= 3 ? t.people + '명이 함께 기도' : '함께 기도')),
                s ? h('div', { class: 'acts' }, h('a', { class: 'ghost', href: '#/session/' + s.id }, s.status === 'ended' ? '낭독 다시 듣기' : s.status === 'live' ? '지금 들어가기' : '기도 순서 보기')) : null);
            }));
        });
        ctx.show(h('div', { class: 'page' },
          h('div', { class: 'page-head' },
            h('p', { class: 'eyebrow rise' }, '부탁한 기도 ', U.two(list.length)),
            h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, '내 기도는'), h('em', { class: 'rise d2', style: 'display:block' }, '어디까지.')),
            h('p', { class: 'sub rise d3' }, '부탁한 기도가 방마다 접수되고, 기도 제목에 담기고, 몇 명이 함께 기도했는지 보여 줍니다.'),
            h('div', { class: 'acts rise d4' }, h('a', { class: 'btn glow', href: '#/ask' }, '기도 부탁하기'))),
          cards.length ? U.stag('page-body', cards) : h('div', { class: 'page-body' }, h('p', { class: 'empty' }, '아직 부탁한 기도가 없습니다.'))));
      });
    });
  });

  // ---------- 알림 ----------
  A.route(/^\/alerts$/, function (ctx) {
    ctx.hud({ sec: 4, name: '알림' });
    return Store.listAlerts().then(function (list) {
      var KIND = { session: ['기도', 'c-acc'], topic: ['제목', 'c-lav'], notice: ['공지', 'c-cream'], sermon: ['설교', 'c-blush'] };
      try { localStorage.setItem('hamkke.c002.ui.seenAlerts', String(Date.now())); } catch (e) {}
      if (window.Alarms) Alarms.dot(false);
      var rows = list.slice(0, 40).map(function (a) {
        var k = KIND[a.kind] || ['알림', 'c-coal'], to = a.kind === 'sermon' ? '/sermon/' + a.sermonId : a.sessionId ? '/session/' + a.sessionId : a.roomId ? '/room/' + a.roomId : '/today';
        var future = U.ms(a.at) > Date.now();
        return h('a', { class: 'row', href: '#' + to }, h('span', { class: 'sq ' + k[1], style: 'font-size:13px' }, k[0]),
          h('span', { class: 'grow' }, h('b', null, a.title), a.body ? h('small', { style: 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden' }, a.body) : null),
          h('span', { class: 'tagc' + (future ? ' now' : '') }, future ? U.rel(a.at) + ' 울림' : U.rel(a.at)));
      });
      ctx.show(h('div', { class: 'page' },
        h('div', { class: 'page-head' },
          h('p', { class: 'eyebrow rise' }, '알림 ', U.two(list.length)),
          h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, '놓치지'), h('em', { class: 'rise d2', style: 'display:block' }, '않도록.')),
          h('p', { class: 'sub rise d3' }, '내 방의 기도 시간과 공지, 교회 설교가 모입니다.'),
          h('p', { class: 'note rise d4' }, '지금은 앱이 열려 있는 동안에만 알려 드립니다. 앱을 닫았을 때 오는 휴대폰 알람은 아직 없습니다.')),
        rows.length ? U.stag('page-body rows', rows) : h('div', { class: 'page-body' }, h('p', { class: 'empty' }, '아직 알림이 없습니다.'))));
    });
  });

  // ---------- 설정 ----------
  A.route(/^\/settings$/, function (ctx) {
    ctx.hud({ sec: 5, name: '설정' });
    var me = A.me(), local = window.STORE_KIND !== 'remote';
    var name = h('input', { class: 'inp', type: 'text', maxlength: '20', value: me.name, autocomplete: 'name' });
    var code = h('input', { class: 'inp', type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: '교회 코드' });
    var perm = ('Notification' in window) ? Notification.permission : 'none';
    var permText = { granted: '브라우저 알림이 켜져 있습니다.', denied: '브라우저 알림이 막혀 있습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.', default: '브라우저 알림을 켜면 다른 창을 보고 있어도 알려 드립니다.', none: '이 브라우저는 알림을 지원하지 않습니다. 화면 안 알림 띠만 나옵니다.' }[perm];
    var pastor = me.isPastor
      ? h('section', { class: 'tile c-acc', style: 'gap:12px' }, h('div', { class: 'tile-top' }, h('span', null, '목사님 · 교회 전체'), h('span', null, '모든 교인에게 보임')),
          h('h3', null, '교회에 내려 주기'),
          h('div', { class: 'acts' }, h('a', { class: 'btn sm dark', href: '#/church/sermon' }, '짧은 설교 올리기'), h('a', { class: 'btn sm dark', href: '#/church/themes' }, '교회 기도 주제'), h('a', { class: 'btn sm dark', href: '#/church/meet' }, '교회 모임 설정')),
          typeof Store._clearPastor === 'function' ? h('button', { type: 'button', class: 'pc-foot', style: 'font-size:12px;min-height:44px', onclick: function () { Store._clearPastor().then(function (u) { A.setMe(u); A.render(); }, U.oops); } }, '목사님 기능 끄기') : null)
      : h('form', { class: 'panel', onsubmit: function (ev) { ev.preventDefault(); Store.setPastor(code.value).then(function (u) { A.setMe(u); U.toast('목사님 기능을 켰습니다'); A.render(); }, U.oops); } },
          h('h3', { style: 'font-weight:900;font-size:20px' }, '목사님이신가요'),
          h('p', { class: 'note' }, '교회 코드를 넣으면 짧은 설교, 교회 기도 주제, 교회 모임을 올릴 수 있습니다.' + (local ? ' 예시에서는 코드가 ' + ((window.APP_CONFIG && APP_CONFIG.pastorCode) || '0000') + ' 입니다.' : '')),
          U.field('교회 코드', code), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn line' }, '목사님 기능 켜기')));
    ctx.show(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('p', { class: 'eyebrow rise' }, (window.APP_CONFIG && APP_CONFIG.churchName) || '', ' ■ ', me.isPastor ? '목사님' : '교인'),
        h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, me.name + ' 님의'), h('em', { class: 'rise d2', style: 'display:block' }, '설정.')),
        h('p', { class: 'sub rise d3' }, local ? '지금은 이 기기 안에만 저장합니다. 다른 기기와는 이어지지 않습니다.' : '교회 구글 시트에 저장하고 있습니다.')),
      U.stag('page-body', [
        h('form', { class: 'panel', onsubmit: function (ev) { ev.preventDefault(); Store.setName(name.value).then(function (u) { A.setMe(u); U.toast('이름을 바꿨습니다'); A.render(); }, U.oops); } },
          U.field('이름', name), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn line' }, '이름 바꾸기'))),
        pastor,
        h('section', { class: 'panel' }, h('h3', { style: 'font-weight:900;font-size:20px' }, '사용 안내'),
          h('p', { class: 'note' }, '무엇을 어디서 하는지 걸음으로 보여 드립니다. 걸음마다 그 화면으로 바로 갈 수 있습니다.'),
          h('div', { class: 'acts' }, h('a', { class: 'btn line', href: '#/guide' }, '교인 안내'), h('a', { class: 'btn line', href: '#/guide?who=host' }, '방장 안내'), h('a', { class: 'btn line', href: '#/guide?who=pastor' }, '목사님 안내'))),
        h('section', { class: 'panel' }, h('h3', { style: 'font-weight:900;font-size:20px' }, '알람'),
          h('p', { class: 'note' }, '몇 분 전에 받을지는 방마다 방 첫 화면에서 정합니다. ' + permText),
          h('p', { class: 'note' }, '지금은 앱이 열려 있는 동안에만 알려 드립니다. 앱을 닫았을 때 오는 휴대폰 알람은 아직 없습니다.'),
          perm === 'default' ? h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn line', onclick: function () { Notification.requestPermission().then(function () { A.render(); }); } }, '브라우저 알림 켜기')) : null),
        h('section', { class: 'panel' }, h('h3', { style: 'font-weight:900;font-size:20px' }, '기도방'),
          h('div', { class: 'acts' }, h('a', { class: 'btn line', href: '#/room/new' }, '기도방 만들기'), h('a', { class: 'btn line', href: '#/sermon' }, '설교 모아 보기'))),
        typeof Store._reset === 'function' ? h('section', { class: 'panel' }, h('h3', { style: 'font-weight:900;font-size:20px' }, '예시 데이터'),
          h('p', { class: 'note' }, '이 기기에 저장한 방, 기도, 녹음을 모두 지우고 처음의 예시로 되돌립니다. 이름은 그대로 둡니다.'),
          h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn warn', onclick: function () {
            U.ask('이 기기에 저장한 내용을 모두 지우고 예시 데이터로 되돌릴까요?', '되돌리기', true).then(function (ok) {
              if (!ok) return; Store._reset().then(function () { return Store.init(); }).then(function (u) { A.setMe(u); U.toast('예시 데이터로 되돌렸습니다'); A.go('/today'); }, U.oops);
            });
          } }, '예시 데이터로 되돌리기'))) : null
      ])));
  });
})();
