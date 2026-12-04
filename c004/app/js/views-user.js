/* 사용자 화면: 첫 인사, 홈(오늘 기도), 기도방 목록, 방 첫 화면, 기도 부탁하기, 내 기도, 알림, 알람, 설정(파이어베이스 연결, 예전 방식인 구글 시트 연결 포함) */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var ORD = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째'];
  function link(u) { return U.safeUrl(u); }
  function gName(church, type) { var g = (church.gatherings || []).filter(function (x) { return x.type === type; })[0]; return g ? g.name : type; }
  function topicLine(s) { return s.topics.length ? s.topics[0].title : (s.themes.length ? s.themes[0].title : '기도 제목 준비 중'); }
  function whatLine(s) { return topicLine(s) + (s.topics.length > 1 ? ' 외 ' + (s.topics.length - 1) + '가지' : ''); }
  function sessionTag(s) { return s.status === 'live' ? '진행 중' : s.status === 'ended' ? '마침' : (U.ms(s.startAt) < Date.now() ? '곧 시작' : (U.dayDiff(s.startAt) === 0 ? U.rel(s.startAt) : U.dayWord(s.startAt))); }
  function sched(room) { return U.sayTime(room.schedule); }
  function local() { return window.STORE_KIND !== 'remote' && window.STORE_KIND !== 'firebase'; }
  window.Views = { topicLine: topicLine, whatLine: whatLine, sessionTag: sessionTag, gName: gName };

  // ---------- 첫 인사 ----------
  A.route(/^\/hello$/, function (ctx) {
    var err = A.bootError();
    if (err) {   // 저장소를 열지 못했다 (파이어베이스나 구글 시트에 닿지 못한 경우가 대부분이다)
      var fbOn = window.STORE_KIND === 'firebase';
      ctx.page({ title: '함께 기도해요', auto: false, guide: '저장소를 열지 못했습니다. 다시 해 보기 단추를 눌러 주세요. 계속 안 되면 ' + (fbOn ? '파이어베이스' : '구글 시트') + ' 연결을 살펴봐 주세요.',
        body: [h('p', { class: 'lead' }, '저장소를 열지 못했습니다.', h('small', null, err.message || '')),
          h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn', onclick: function () { location.reload(); } }, '다시 해 보기'),
            fbOn ? h('button', { type: 'button', class: 'btn line', onclick: function () { openFirebaseSetup(); } }, '파이어베이스 연결 살펴보기')
              : window.StoreConfig && StoreConfig.url ? h('button', { type: 'button', class: 'btn line', onclick: function () { openSheetSetup(); } }, '구글 시트 연결 살펴보기') : null)] });
      return;
    }
    var input = h('input', { class: 'inp big', type: 'text', maxlength: '20', autocomplete: 'name', placeholder: '이름을 적어 주세요', enterkeyhint: 'done' });
    function submit(ev) {
      ev.preventDefault();
      Store.setName(input.value).then(function (u) { A.setMe(u); A.go('/today'); }, U.oops);
    }
    ctx.page({ title: '함께 기도해요', auto: false,
      guide: '함께 기도해요에 오신 것을 환영합니다. 기도방에서 부를 이름을 가운데 칸에 적고, 시작하기 단추를 누르세요. 가입은 따로 없습니다.',
      body: h('form', { class: 'fields', onsubmit: submit },
        h('p', { class: 'lead' }, '처음 오셨습니다. 기도방에서 부를 이름을 적어 주세요.',
          h('small', null, ((window.APP_CONFIG && APP_CONFIG.churchName) ? APP_CONFIG.churchName + ' · ' : '') + '가입은 따로 없고, 이름은 설정에서 바꿀 수 있습니다.')),
        U.field('이름', input),
        h('button', { type: 'submit', class: 'btn' }, '시작하기')) });
  });

  // ---------- 홈: 오늘 기도만 ----------
  A.route(/^\/today$/, function (ctx) {
    var basic = Prefs.mode() === 'basic', box = h('div'), sig = '', model = null, intro = !ctx.same;
    function load() {
      var d0 = U.day0().getTime();
      return Promise.all([Store.listSessions({ from: U.iso(d0 - 6 * 3600000), to: U.iso(d0 + 8 * 86400000) }), Store.listRooms()]).then(function (r) {
        var now = Date.now(), rooms = {}, joined = r[1].filter(function (x) { return x.joined; });
        r[1].forEach(function (x) { rooms[x.id] = x; });
        var today = r[0].filter(function (s) { return rooms[s.roomId] && (s.status === 'live' || U.dayDiff(s.startAt) === 0); });
        var act = today.filter(function (s) { return s.status !== 'ended'; }).sort(function (a, b) { return (a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1) || U.ms(a.startAt) - U.ms(b.startAt); })
          .map(function (s) {
            var start = U.ms(s.startAt), room = rooms[s.roomId], soon = s.status === 'live' || start - now <= 30 * 60000, min = Math.max(1, Math.ceil((start - now) / 60000)), state;
            if (s.status === 'live') state = '지금 기도하고 있습니다 · ' + s.people + '명이 함께하고 있습니다';
            else if (start <= now) state = room.isOwner ? '시작할 시간입니다. 들어가서 "기도 시작"을 눌러 주세요.' : '곧 시작합니다. 방장이 시작하면 열립니다.';
            else if (soon) state = min + '분 뒤에 시작합니다 · ' + s.people + '명이 기다리고 있습니다';
            else state = room.alarm && room.alarm.on ? '아직 시간이 안 됐습니다. 시간이 되면 알려 드립니다.' : '아직 시간이 안 됐습니다. 이 방은 알람이 꺼져 있습니다.';
            return { s: s, room: room, soon: soon, min: min, late: start <= now, state: state };
          });
        var fin = today.filter(function (s) { return s.status === 'ended' && U.dayDiff(s.startAt) === 0; });
        var next = r[0].filter(function (s) { return rooms[s.roomId] && s.status === 'scheduled' && U.dayDiff(s.startAt) > 0; })[0] || null;
        return { act: act, fin: fin, next: next, joined: joined };
      });
    }
    function guide() {
      var m = model, s = '홈 화면입니다. ';
      if (!m.joined.length) return s + '아직 등록한 기도방이 없습니다. 기도방 등록하러 가기 단추를 눌러 함께 기도할 방을 고르세요.';
      if (m.act.length) s += '오늘 기도입니다. ';
      else if (m.fin.length) s += '오늘 기도를 모두 마쳤습니다. ';
      else s += '오늘은 기도 시간이 없습니다. ' + (m.next ? '다음 기도는 ' + U.when(m.next.startAt) + ', ' + m.next.roomName + '입니다. 시간이 되면 알려 드립니다. ' : '');
      m.act.forEach(function (t, i) {
        s += (ORD[i] || (i + 1) + '번째') + ', ' + U.clock(t.s.startAt) + '에 ' + t.s.roomName + ' 기도가 있습니다. ';
        if (t.s.status === 'live') s += '지금 기도하고 있습니다. 기도하러 들어가기 단추를 누르세요. ';
        else if (t.late) s += '곧 시작합니다. 기도하러 들어가기 단추를 누르세요. ';
        else if (t.soon) s += t.min + '분 뒤에 시작합니다. 기도하러 들어가기 단추를 누르세요. ';
        else s += '시간이 되면 알려 드립니다. ';
      });
      m.fin.forEach(function (x) { s += x.roomName + ' 기도는 마쳤습니다. '; });
      return s + '기도를 부탁하고 싶으면 아래의 기도 부탁하기 단추를 누르세요.';
    }
    function hero(m) {
      var t = m.act[0], s = t ? t.s : m.joined.length && !m.fin.length ? m.next : null;
      var current = s && (s.themes[0] || s.topics[0]);
      var title = s ? (current ? current.title : '함께 기도해요') : !m.joined.length ? '함께 기도해요' : m.fin.length ? '오늘 기도를 마쳤습니다' : '오늘은 기도 시간이 없어요';
      var words = /^(\S{1,9})\s+(.{2,13})$/.exec(title);
      var href = s ? '#/session/' + s.id : !m.joined.length ? '#/rooms' : null;
      var btn = s ? (t && t.soon ? '기도하러 들어가기' : '기도 제목 미리 보기') : '기도방 등록하러 가기';
      var note = s ? t ? (s.status === 'live' ? '지금 함께 기도하고 있습니다.' :
        t.soon && !t.late ? (s.people ? s.people + '명이 기다리고 있습니다.' : '') : t.state) : '시간이 되면 알려 드립니다.' :
        !m.joined.length ? '함께 기도할 방을 등록하면 오늘의 기도가 여기에 나옵니다.' :
        m.fin.length ? '오늘 함께 나눈 기도 제목을 아래에서 다시 볼 수 있어요.' :
          '방장이 기도 시간을 올리면 여기에 나옵니다. 먼저 기도를 부탁해 둘 수 있어요.';
      var shortState = t && (s.status === 'live' ? '기도 중' : t.soon ? (t.late ? '곧 시작' : t.min + '분 뒤 시작') : '예정');
      var scene = U.storyScene('dawn', intro); intro = false;
      return h('section', { class: 'story-hero', 'aria-labelledby': 'today-story-title' },
        h('div', { class: 'story-hero-copy' },
          h('div', { class: 'story-hero-meta' },
            h('span', { class: 'story-badge' }, s ? s.roomName : '함께 기도해요'),
            t && s.status === 'live' ? h('span', { class: 'story-people' }, U.icon('people'), s.people + '명과 함께') : null),
          h('h2', { id: 'today-story-title' }, words ? [words[1], h('br'), h('span', { class: 'story-mark' }, words[2])] : title),
          s ? h('p', { class: 'story-when' }, h('time', { datetime: s.startAt }, U.hm(s.startAt)), shortState || U.dayWord(s.startAt)) : null,
          note ? h('p', { class: 'story-note' }, note) : null,
          href ? h('a', { class: 'btn story-join', href: href }, btn, U.icon('arrow')) : null),
        scene);
    }
    function draw(m) {
      model = m; U.clear(box);
      var lead = !m.joined.length ? '아직 등록한 기도방이 없습니다.' : m.act.length ? '오늘 기도입니다.' : m.fin.length ? '오늘 기도를 모두 마쳤습니다.' : '오늘은 기도 시간이 없습니다.';
      if (basic) U.add(box, hero(m));
      else U.add(box, h('p', { class: 'lead' }, lead, h('small', null, U.longDay())));
      if (!m.joined.length) {
        if (!basic) U.add(box, h('section', { class: 'card empty' },
          h('h2', null, '먼저 기도방을 등록해 주세요'),
          h('p', null, '함께 기도할 방을 등록하면, 그 방의 오늘 기도가 이 화면에 나옵니다.'),
          h('a', { class: 'btn', href: '#/rooms' }, '기도방 등록하러 가기')));
        return;
      }
      if (basic) U.add(box, h('a', { class: 'btn line story-ask', href: '#/ask' }, U.icon('mine'), '기도 부탁하기', U.icon('chev')));
      U.add(box, h('div', { class: 'stack' }, m.act.slice(basic ? 1 : 0).map(function (t, i) {
        var s = t.s;
        return h('section', { class: 'card task ' + (t.soon ? 'now' : 'later') },
          h('div', { class: 'head' }, h('span', { class: 'num', 'aria-hidden': 'true' }, i + (basic ? 2 : 1)),
            h('div', null, h('h2', null, U.clock(s.startAt) + ' 기도'), h('p', { class: 'what' }, s.roomName + ' · ' + whatLine(s)))),
          h('p', { class: 'state' }, t.state),
          t.soon ? h('a', { class: 'btn', href: '#/session/' + s.id }, '기도하러 들어가기') : h('a', { class: 'btn line', href: '#/session/' + s.id }, '기도 제목 미리 보기'));
      })));
      if (!basic && !m.act.length && !m.fin.length) {
        U.add(box, h('section', { class: 'card empty' },
          m.next ? [h('h2', null, '다음 기도는 ' + U.when(m.next.startAt) + '입니다'),
            h('p', null, m.next.roomName + ' · ' + whatLine(m.next) + '. 시간이 되면 알려 드립니다.'),
            h('a', { class: 'btn line', href: '#/session/' + m.next.id }, '기도 제목 미리 보기')]
            : [h('h2', null, '올라온 기도 시간이 아직 없습니다'),
              h('p', null, '등록한 방의 방장이 기도 시간을 올리면 여기에 나옵니다. 그동안 기도를 부탁해 둘 수 있습니다.')]));
      }
      if (m.fin.length) {
        U.add(box, [U.sec('오늘 마친 기도'), h('div', { class: 'stack' }, m.fin.map(function (s) {
          return h('a', { class: 'card task fin', href: '#/session/' + s.id }, h('div', { class: 'head' }, h('span', { class: 'num', 'aria-hidden': 'true' }, U.icon('check')),
            h('div', null, h('h2', null, s.roomName + ' 기도'), h('p', { class: 'what' }, s.people + '명이 함께 기도했습니다.'))));
        }))]);
      }
      if (!basic) U.add(box, [U.sec('기도를 부탁하고 싶을 때'), h('a', { class: 'btn tonal', href: '#/ask' }, '기도 부탁하기')]);
    }
    function sign(m) { return JSON.stringify([m.joined.length, m.act.map(function (t) { return [t.s.id, t.s.startAt, t.s.roomName, t.s.status, t.soon, t.soon ? t.min : 0, t.late, t.s.people, whatLine(t.s), t.s.themes[0] && t.s.themes[0].title]; }), m.fin.map(function (s) { return s.id; }), m.next && [m.next.id, m.next.startAt, whatLine(m.next), m.next.themes[0] && m.next.themes[0].title]]); }
    return load().then(function (m) {
      draw(m); sig = sign(m);
      ctx.page({ tab: 'today', title: '오늘 기도', body: box, guide: guide, eyebrow: basic ? U.longDay() : null, screenClass: basic ? 'story-today' : null });
      // 시간이 흐르면 "몇 분 뒤"와 단추가 바뀐다. 달라졌을 때만 다시 그린다
      ctx.every(function () { load().then(function (m2) { if (!ctx.alive()) return; var s2 = sign(m2); if (s2 !== sig) { sig = s2; draw(m2); } }, function () {}); }, 20000);
    });
  });

  // ---------- 기도방 목록 ----------
  A.route(/^\/rooms$/, function (ctx) {
    return Store.listRooms().then(function (rooms) {
      var input = h('input', { class: 'inp', type: 'search', name: 'q', placeholder: '방 이름 또는 초대 코드', autocomplete: 'off', oninput: function () { draw(); } });
      var listBox = h('div');
      function findByCode(ev) {
        ev.preventDefault(); var key = input.value.trim(); if (!key) { input.focus(); return; }
        var byName = rooms.filter(function (r) { return r.name.indexOf(key) >= 0; });
        if (byName.length) { if (byName.length === 1) A.go('/room/' + byName[0].id); return; }
        Store.joinRoom(key).then(function (r) { U.toast(r.name + '에 등록했습니다'); A.go('/room/' + r.id); }, U.oops);
      }
      function rowOf(r) {
        return U.row({ href: '#/room/' + r.id, title: r.name, sub: sched(r) + ' · ' + r.memberCount + '명',
          val: r.isOwner ? '내가 방장' : r.joined ? '등록됨' : (r.joinMode === 'code' ? '초대 코드 필요' : '등록하기'), dim: !r.joined && !r.isOwner });
      }
      function draw() {
        var key = input.value.trim(), list = rooms.filter(function (r) { return !key || r.name.indexOf(key) >= 0; });
        var mine = list.filter(function (r) { return r.joined || r.isOwner; }), rest = list.filter(function (r) { return !r.joined && !r.isOwner; });
        U.clear(listBox);
        if (mine.length) U.add(listBox, [U.sec('등록한 방 ' + mine.length + '곳'), U.group(mine.map(rowOf))]);
        if (rest.length) U.add(listBox, [U.sec('등록할 수 있는 방 ' + rest.length + '곳'), U.group(rest.map(rowOf))]);
        if (!list.length) U.add(listBox, h('p', { class: 'empty' }, '그 이름의 방은 없습니다. 초대 코드라면 "찾기"를 눌러 주세요.'));
      }
      draw();
      var nMine = rooms.filter(function (r) { return r.joined; }).length;
      ctx.page({ back: { href: '#/settings', label: '설정으로' }, title: '기도방 등록',
        guide: '기도방 등록 화면입니다. 지금 등록한 방은 ' + nMine + '곳입니다. 함께 기도할 방을 눌러 들어간 뒤 등록하기를 누르세요. 초대 코드를 받았다면 맨 위 칸에 코드를 적고 찾기를 누르세요. 등록한 방의 기도만 홈 화면과 알람에 나옵니다.',
        body: [h('p', { class: 'lead' }, '함께 기도할 방을 골라 주세요.', h('small', null, '등록한 방의 기도만 홈 화면과 알람에 나옵니다.')),
          h('form', { class: 'send', style: 'padding:0', onsubmit: findByCode }, U.h('label', { style: 'flex:1;min-width:0;display:flex' }, input), h('button', { type: 'submit', class: 'btn tonal' }, '찾기')),
          listBox,
          U.sec('방을 새로 열고 싶을 때'), h('a', { class: 'btn line', href: '#/room/new' }, '기도방 만들기')] });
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
      var canSee = room.joined || room.isOwner, body = [], discord = link(room.discordUrl);
      var upcoming = sessions.filter(function (s) { return s.status !== 'ended'; }), past = sessions.filter(function (s) { return s.status === 'ended'; }).reverse();
      var pinned = notices.filter(function (n) { return n.pinned; })[0], rest = notices.filter(function (n) { return !n.pinned; });
      var nx = upcoming[0], live = nx && nx.status === 'live', g = room.name + ' 방입니다. ';
      function reload() { A.render(); }
      body.push(h('p', { class: 'lead' }, room.intro || '함께 기도하는 방입니다.', h('small', null, sched(room) + ' · ' + room.memberCount + '명 · 방장 ' + room.ownerName)));

      if (!canSee) {
        var code = h('input', { class: 'inp', type: 'text', placeholder: '초대 코드', autocomplete: 'off', autocapitalize: 'characters' });
        body.push(h('form', { class: 'card stack', onsubmit: function (ev) { ev.preventDefault(); Store.joinRoom(room.joinMode === 'code' ? code.value : room.id).then(function () { U.toast(room.name + '에 등록했습니다'); reload(); }, U.oops); } },
          h('h2', null, '이 방을 등록할까요?'),
          h('p', { class: 'note' }, room.joinMode === 'code' ? '이 방은 초대 코드를 넣어야 등록할 수 있습니다. 방장에게 코드를 받아 주세요.' : '누구나 등록할 수 있는 방입니다. 등록하면 공지와 기도 시간이 보입니다.'),
          room.joinMode === 'code' ? U.field('초대 코드', code) : null,
          h('button', { type: 'submit', class: 'btn' }, '등록하기')));
        g += room.joinMode === 'code' ? '아직 등록하지 않은 방입니다. 방장에게 받은 초대 코드를 적고 등록하기 단추를 누르세요.' : '아직 등록하지 않은 방입니다. 등록하기 단추를 누르면 이 방의 기도 시간과 공지가 보입니다.';
      } else {
        if (pinned) body.push(h('article', { class: 'card stack acc' }, h('p', { class: 'kind' }, '공지 · ' + pinned.authorName + ' · ' + U.md(pinned.createdAt)), h('h2', null, pinned.title), h('p', { class: 'read' }, pinned.body)));
        if (nx) {
          body.push(U.sec('다음 기도'));
          body.push(h('section', { class: 'card task ' + (live ? 'now' : 'later') },
            h('div', { class: 'head' }, h('div', null, h('h2', null, U.when(nx.startAt) + ' 기도'), h('p', { class: 'what' }, whatLine(nx)))),
            h('p', { class: 'state' }, (live ? '지금 기도하고 있습니다 · ' : '') + '교회 기도 주제 ' + nx.themes.length + '개 · 기도 제목 ' + nx.topics.length + '개 · ' + U.durText(U.readSec(nx.themes.concat(nx.topics))) + (nx.repeatDays.length ? ' · ' + U.daysText(nx.repeatDays) + ' 반복' : '')),
            h('a', { class: live ? 'btn' : 'btn line', href: '#/session/' + nx.id }, live ? '기도하러 들어가기' : '기도 제목 미리 보기')));
          g += live ? '지금 기도하고 있습니다. 기도하러 들어가기 단추를 누르세요. ' : '다음 기도는 ' + U.when(nx.startAt) + '입니다. ';
        } else { body.push(h('p', { class: 'empty' }, '아직 올라온 기도 시간이 없습니다.')); g += '아직 올라온 기도 시간이 없습니다. '; }
        if (upcoming.length > 1) body.push(U.group(upcoming.slice(1, 4).map(function (s) {
          return U.row({ href: '#/session/' + s.id, title: U.when(s.startAt) + ' 기도', sub: whatLine(s) + (s.repeatDays.length ? ' · ' + U.daysText(s.repeatDays) + ' 반복' : '') });
        })));
        var acts = [];
        if (room.acceptRequests) acts.push(h('a', { class: live ? 'btn tonal' : 'btn', href: '#/ask?room=' + room.id }, '이 방에 기도 부탁하기'));
        var talk = [];
        if (typeof Store.listChat === 'function') talk.push(h('button', { type: 'button', class: 'btn tonal sm', onclick: function () { Views.openChat(room); } }, '채팅하기'));
        if (discord) talk.push(h('a', { class: 'btn line sm', href: discord, target: '_blank', rel: 'noopener' }, '통화하기'));
        if (talk.length) acts.push(talk.length === 2 ? h('div', { class: 'two' }, talk) : talk);
        if (acts.length) body.push(h('div', { class: 'acts', style: 'margin-top:14px' }, acts));
        if (room.acceptRequests) g += '이 방에 기도를 부탁하려면 이 방에 기도 부탁하기 단추를 누르세요. ';
        if (posts.length) {
          body.push(U.sec('올라온 영상 ' + posts.length + '개'));
          body.push(U.group(posts.map(function (q) {
            return h('div', { class: 'item' }, h('div', null, h('b', null, q.text || '유튜브 영상 기도'), h('small', null, (q.authorName || '이름 가림') + ' · ' + U.rel(q.createdAt))),
              h('div', { class: 'minis' }, link(q.youtubeUrl) ? h('a', { class: 'mini on', href: link(q.youtubeUrl), target: '_blank', rel: 'noopener' }, '유튜브에서 보기') : null,
                room.isOwner && typeof Store._removePost === 'function' ? h('button', { type: 'button', class: 'mini warn', onclick: function () { U.ask('이 영상을 방에서 내릴까요?', '내리기', true).then(function (ok) { if (ok) Store._removePost(room.id, q.id).then(reload, U.oops); }); } }, '내리기') : null));
          })));
        }
        // 알람
        var alarm = { on: room.alarm.on, beforeMin: room.alarm.beforeMin };
        var saveAlarm = function () { Store.setRoomAlarm(room.id, alarm).then(function () { U.toast(alarm.on ? '알람을 ' + (alarm.beforeMin ? alarm.beforeMin + '분 전에' : '시작할 때') + ' 받습니다' : '이 방 알람을 껐습니다'); if (window.Alarms) Alarms.check(); }, U.oops); };
        body.push(U.sec('알람'));
        body.push(U.group(
          U.sw('이 방 알람 받기', alarm.on, function (v) { alarm.on = v; saveAlarm(); }, '기도 시간이 다가오면 알려 드립니다'),
          h('div', { class: 'item' }, U.field('몇 분 전에 받을까요', U.select(U.ALARM_OPTS, alarm.beforeMin, function (v) { alarm.beforeMin = Number(v); saveAlarm(); })),
            h('p', { class: 'note' }, '지금은 앱이 열려 있는 동안에만 알려 드립니다.'))));
        g += '아래에서 이 방의 알람을 켜고 끌 수 있습니다. ';
        if (rest.length) { body.push(U.sec('지난 공지')); body.push(h('details', { class: 'fold' }, h('summary', null, '지난 공지 ' + rest.length + '개'), rest.map(function (n) {
          return h('div', { class: 'item' }, h('div', null, h('b', null, n.title), h('small', null, n.authorName + ' · ' + U.md(n.createdAt))), h('p', null, n.body));
        }))); }
        if (past.length) { body.push(U.sec('지난 기도')); body.push(h('details', { class: 'fold' }, h('summary', null, '지난 기도 ' + past.length + '번'), past.slice(0, 8).map(function (s) {
          return U.row({ href: '#/session/' + s.id, title: U.when(s.startAt) + ' 기도', sub: whatLine(s) + ' · ' + s.people + '명이 함께 기도' });
        }))); }
        // 방장이 쓰는 기능
        if (room.isOwner) {
          var waiting = inbox.filter(function (q) { return q.kind === 'text' && q.targets.some(function (t) { return t.roomId === room.id && t.status === 'received'; }); }).length;
          body.push(U.sec('방장이 쓰는 기능 · 초대 코드 ' + room.inviteCode));
          body.push(U.group(
            U.row({ href: '#/room/' + room.id + '/inbox', title: '기도 신청함', sub: waiting ? '기다리는 신청 ' + waiting + '건' : '기다리는 신청이 없습니다' }),
            U.row({ href: '#/room/' + room.id + '/plan/new', title: '기도 시간 만들기', sub: '제목, 낭독, 시간을 차례로 정합니다' }),
            U.row({ href: '#/room/' + room.id + '/notice', title: '공지 쓰기' }),
            U.row({ href: '#/room/' + room.id + '/edit', title: '방 고치기', sub: '이름, 소개, 들어오는 방법, 통화 주소' }),
            U.row({ href: '#/guide?who=host', title: '방장 안내' })));
          if (upcoming.length) {
            body.push(U.sec('올려 둔 기도 시간 ' + upcoming.length + '개'));
            body.push(U.group(upcoming.map(function (s) {
              return h('div', { class: 'item' }, h('div', null, h('b', null, U.when(s.startAt) + (s.status === 'live' ? ' · 진행 중' : '')), h('small', null, '기도 제목 ' + s.topics.length + '개' + (s.repeatDays.length ? ' · ' + U.daysText(s.repeatDays) + ' 반복' : ''))),
                h('div', { class: 'minis' }, h('a', { class: 'mini on', href: '#/session/' + s.id }, '진행하기'), h('a', { class: 'mini', href: '#/room/' + room.id + '/plan/' + s.id }, '고치기'),
                  h('button', { type: 'button', class: 'mini warn', onclick: function () { U.ask(U.when(s.startAt) + ' 기도 시간을 지울까요?', '지우기', true, '담아 둔 신청은 신청함으로 돌아갑니다.').then(function (ok) { if (ok) Store.deleteSession(s.id).then(reload, U.oops); }); } }, '지우기')));
            })));
          }
          g += '방장이 쓰는 기능은 아래쪽에 있습니다. 기도 신청함, 기도 시간 만들기, 공지 쓰기, 방 고치기를 여기서 엽니다. ' + (waiting ? '기다리는 신청이 ' + waiting + '건 있습니다. ' : '');
        }
        if (room.joined && !room.isOwner) body.push(h('div', { class: 'acts', style: 'margin-top:1.5rem' }, h('button', { type: 'button', class: 'btn warn sm', onclick: function () { U.ask(room.name + ' 등록을 해제할까요?', '해제하기', true, '이 방의 기도와 알람이 더는 나오지 않습니다.').then(function (ok) { if (ok) Store.leaveRoom(room.id).then(function () { U.toast('등록을 해제했습니다'); A.go('/rooms'); }, U.oops); }); } }, '이 방 등록 해제')));
      }
      ctx.page({ back: { href: '#/rooms', label: '기도방 목록' }, title: room.name, body: body, guide: g });
    }
  });

  // ---------- 기도 부탁하기 ----------
  A.route(/^\/ask$/, function (ctx) {
    return Store.listRooms().then(function (all) {
      var rooms = all.filter(function (r) { return r.joined || r.isOwner; });
      var st = { kind: 'text', anonymous: false, roomIds: [] };
      if (ctx.q.room && rooms.some(function (r) { return r.id === ctx.q.room && r.acceptRequests; })) st.roomIds.push(ctx.q.room);
      else if (rooms.filter(function (r) { return r.acceptRequests; }).length === 1) st.roomIds.push(rooms.filter(function (r) { return r.acceptRequests; })[0].id);
      var back = { href: '#/mine', label: '내 기도' };
      if (!rooms.length) {
        ctx.page({ back: back, title: '기도 부탁하기', guide: '기도 부탁하기 화면입니다. 기도를 부탁하려면 먼저 기도방을 등록해야 합니다. 기도방 등록하러 가기 단추를 누르세요.',
          body: h('section', { class: 'card empty' }, h('h2', null, '먼저 기도방을 등록해 주세요'), h('p', null, '등록한 방에만 기도를 부탁할 수 있습니다.'), h('a', { class: 'btn', href: '#/rooms' }, '기도방 등록하러 가기')) });
        return;
      }
      var text = h('textarea', { class: 'inp', rows: '6', placeholder: '예: 어머니가 금요일에 무릎 수술을 받으세요. 수술과 회복을 위해 기도 부탁드립니다.' });
      var url = h('input', { class: 'inp', type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://youtu.be/…' });
      var memo = h('input', { class: 'inp', type: 'text', maxlength: '60', placeholder: '예: 선교지에서 온 기도 편지' });
      var fText = U.field('기도 부탁할 내용', text), fUrl = h('div', { class: 'fields', hidden: true }, U.field('유튜브 주소', url), U.field('한 줄 소개 (없어도 됩니다)', memo),
        h('p', { class: 'note box' }, '유튜브 영상은 방장이 정리하지 않고, 고른 방에 바로 올라갑니다.'));
      var send = h('button', { type: 'submit', class: 'btn' }, '');
      function label() { var n = st.roomIds.length; send.textContent = n ? '방 ' + n + '곳에 기도 부탁하기' : '함께 기도해 줄 방을 골라 주세요'; }
      var picks = U.group(rooms.map(function (r) {
        var b = h('button', { type: 'button', class: 'row', 'aria-pressed': st.roomIds.indexOf(r.id) >= 0 ? 'true' : 'false', disabled: !r.acceptRequests, onclick: function () {
          var i = st.roomIds.indexOf(r.id); if (i >= 0) st.roomIds.splice(i, 1); else st.roomIds.push(r.id); b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true'); label();
        } }, h('span', { class: 'ck', 'aria-hidden': 'true' }, U.icon('check')), h('span', { class: 'main' }, h('b', null, r.name), h('small', null, r.acceptRequests ? sched(r) : '지금은 기도 신청을 받지 않습니다')));
        return b;
      }));
      label();
      function submit(ev) {
        ev.preventDefault(); send.disabled = true;
        Store.createRequest({ kind: st.kind, text: st.kind === 'text' ? text.value : memo.value, youtubeUrl: st.kind === 'youtube' ? url.value : '', anonymous: st.anonymous, roomIds: st.roomIds.slice() }).then(function (q) {
          U.toast(st.kind === 'youtube' ? '방 ' + q.targets.length + '곳에 영상이 바로 올라갔습니다' : '방 ' + q.targets.length + '곳에 기도를 부탁했습니다'); A.go('/mine');
        }, function (e) { send.disabled = false; U.oops(e); });
      }
      ctx.page({ back: back, title: '기도 부탁하기',
        guide: '기도 부탁하기 화면입니다. 큰 칸에 기도를 부탁할 내용을 적으세요. 이름을 가리고 올릴 수도 있습니다. 그 아래에서 함께 기도해 줄 방을 눌러 고른 뒤, 맨 아래 단추를 누르면 방장에게 전해집니다. 유튜브 영상으로 부탁하려면 맨 위에서 유튜브 영상을 누르세요.',
        body: h('form', { class: 'fields', onsubmit: submit },
          h('p', { class: 'lead' }, '기도를 부탁할 내용을 적어 주세요.', h('small', null, '방장이 기도 제목으로 묶어, 기도 시간에 함께 기도합니다.')),
          U.seg([{ value: 'text', label: '글로 쓰기' }, { value: 'youtube', label: '유튜브 영상' }], 'text', function (v) { st.kind = v; fText.hidden = v !== 'text'; fUrl.hidden = v !== 'youtube'; }, '올리는 방법'),
          fText, fUrl,
          U.group(U.sw('이름을 가리고 올리기', false, function (v) { st.anonymous = v; }, '가린 이름은 방장에게도 보이지 않습니다')),
          h('div', null, U.sec('함께 기도해 줄 방'), picks),
          send) });
    });
  });

  // ---------- 내 기도 ----------
  A.route(/^\/mine$/, function (ctx) {
    return Store.listMyRequests().then(function (list) {
      var ids = {}; list.forEach(function (q) { q.targets.forEach(function (t) { if (t.sessionId) ids[t.sessionId] = 1; }); });
      return Promise.all(Object.keys(ids).map(function (id) { return Store.getSession(id).catch(function () { return null; }); })).then(function (ss) {
        var by = {}; ss.forEach(function (s) { if (s) by[s.id] = s; });
        var said = [];
        function lineOf(t) {
          var s = t.sessionId ? by[t.sessionId] : null;
          if (t.status === 'posted') return '방에 바로 올라갔습니다.';
          if (t.status === 'prayed') return t.people + '명이 함께 기도했습니다.' + (t.prayedAt ? ' (' + U.when(t.prayedAt) + ')' : '');
          if (t.status === 'included') return '기도 제목에 담겼습니다.' + (s ? ' ' + U.when(s.startAt) + (s.status === 'live' ? ', 지금 함께 기도하고 있습니다.' : '에 함께 기도합니다.') : '');
          return '방장이 확인하는 중입니다.';
        }
        var cards = list.map(function (q) {
          var title = q.kind === 'youtube' ? (q.text || '유튜브 영상 기도') : q.text;
          if (said.length < 3 && q.targets[0]) said.push(q.targets[0].roomName + '에 부탁한 기도는, ' + lineOf(q.targets[0]));
          return h('article', { class: 'card req' }, h('p', null, title),
            h('p', { class: 'where', style: 'margin-top:6px' }, U.dayWord(q.createdAt) + ' 부탁함' + (q.kind === 'youtube' ? ' · 유튜브 영상' : '') + (q.anonymous ? ' · 이름 가림' : '')),
            q.kind === 'youtube' && link(q.youtubeUrl) ? h('div', { class: 'minis', style: 'margin-top:8px' }, h('a', { class: 'mini on', href: link(q.youtubeUrl), target: '_blank', rel: 'noopener' }, '유튜브에서 보기')) : null,
            q.targets.map(function (t) {
              var s = t.sessionId ? by[t.sessionId] : null, step = t.status === 'prayed' ? 3 : t.status === 'included' ? 2 : 1;
              return h('div', { class: 'tgt' },
                h('p', { class: 'where' }, t.roomName),
                t.status === 'posted' ? null : h('div', { class: 'steps' }, ['접수', '기도 제목에 담김', '함께 기도'].map(function (n, i) { return h('span', { class: i < step ? 'on' : '' }, n); })),
                h('p', { class: 'state' }, lineOf(t)),
                s ? h('div', { class: 'minis' }, h('a', { class: 'mini on', href: '#/session/' + s.id }, s.status === 'ended' ? '기도한 제목 다시 보기' : s.status === 'live' ? '기도하러 들어가기' : '기도 제목 미리 보기')) : null);
            }));
        });
        ctx.page({ tab: 'mine', title: '내 기도',
          guide: '내 기도 화면입니다. ' + (list.length ? '부탁한 기도가 ' + list.length + '건 있습니다. ' + said.join(' ') + ' ' : '아직 부탁한 기도가 없습니다. ') + '새로 부탁하려면 맨 위의 기도 부탁하기 단추를 누르세요.',
          body: [h('a', { class: 'btn', href: '#/ask' }, '기도 부탁하기'),
            U.sec(list.length ? '부탁한 기도 ' + list.length + '건' : '부탁한 기도'),
            cards.length ? h('div', { class: 'stack' }, cards) : h('p', { class: 'empty' }, '아직 부탁한 기도가 없습니다. 위의 단추를 눌러 기도를 부탁해 보세요.')] });
      });
    });
  });

  // ---------- 알림 목록 ----------
  A.route(/^\/alerts$/, function (ctx) {
    return Store.listAlerts().then(function (list) {
      var KIND = { session: '기도', topic: '기도 제목', notice: '공지', sermon: '말씀' };
      try { localStorage.setItem('hamkke.c004.ui.seenAlerts', String(Date.now())); } catch (e) {}
      A.setNewAlert(false);
      var rows = list.slice(0, 40).map(function (a) {
        var to = a.kind === 'sermon' ? '/sermon/' + a.sermonId : a.sessionId ? '/session/' + a.sessionId : a.roomId ? '/room/' + a.roomId : '/today';
        var future = U.ms(a.at) > Date.now();
        return h('a', { class: 'row top', href: '#' + to }, h('span', { class: 'main' },
          h('small', null, (KIND[a.kind] || '알림') + ' · ' + (future ? U.rel(a.at) + '에 울립니다' : U.rel(a.at))),
          h('b', null, a.kind === 'session' ? U.sayTime(a.title) : a.title),
          a.body ? h('small', null, a.kind === 'topic' ? U.sayTime(a.body) : a.body) : null), U.chev());
      });
      ctx.page({ back: { href: '#/settings', label: '설정으로' }, title: '알림 목록',
        guide: '알림 목록 화면입니다. 내 방의 기도 시간과 공지, 교회에서 올린 말씀이 새것부터 모여 있습니다. ' + (list.length ? '알림이 ' + list.length + '건 있습니다. 눌러서 그 화면으로 갈 수 있습니다.' : '아직 알림이 없습니다.'),
        body: [h('p', { class: 'lead' }, '내 방의 기도 시간과 공지, 교회 말씀이 모입니다.', h('small', null, '지금은 앱이 열려 있는 동안에만 알려 드립니다.')),
          rows.length ? U.group(rows) : h('p', { class: 'empty' }, '아직 알림이 없습니다.')] });
    });
  });

  // ---------- 알람: 방마다 켜고 끄기 ----------
  A.route(/^\/alarm$/, function (ctx) {
    return Store.listRooms().then(function (all) {
      var rooms = all.filter(function (r) { return r.joined; });
      var perm = ('Notification' in window) ? Notification.permission : 'none';
      var permText = { granted: '브라우저 알림이 켜져 있습니다. 다른 창을 보고 있어도 알려 드립니다.', denied: '브라우저 알림이 막혀 있습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.', default: '브라우저 알림을 켜면 다른 창을 보고 있어도 알려 드립니다.', none: '이 브라우저는 알림을 지원하지 않습니다. 화면 위에 내려오는 알람 띠만 나옵니다.' }[perm];
      var body = [h('p', { class: 'lead' }, '기도 시간이 다가오면 알려 드립니다.', h('small', null, '지금은 앱이 열려 있는 동안에만 알려 드립니다. 앱을 닫았을 때 오는 휴대폰 알람은 아직 없습니다.'))];
      rooms.forEach(function (room) {
        var alarm = { on: room.alarm.on, beforeMin: room.alarm.beforeMin };
        function save() { Store.setRoomAlarm(room.id, alarm).then(function () { U.toast(alarm.on ? room.name + ' 알람을 ' + (alarm.beforeMin ? alarm.beforeMin + '분 전에' : '시작할 때') + ' 받습니다' : room.name + ' 알람을 껐습니다'); if (window.Alarms) Alarms.check(); }, U.oops); }
        body.push(U.sec(room.name));
        body.push(U.group(U.sw('알람 받기', alarm.on, function (v) { alarm.on = v; save(); }, U.sayTime(room.schedule)),
          h('div', { class: 'item' }, U.field('몇 분 전에 받을까요', U.select(U.ALARM_OPTS, alarm.beforeMin, function (v) { alarm.beforeMin = Number(v); save(); })))));
      });
      if (!rooms.length) body.push(h('section', { class: 'card empty' }, h('h2', null, '등록한 기도방이 없습니다'), h('p', null, '기도방을 등록하면 그 방의 알람을 여기서 정할 수 있습니다.'), h('a', { class: 'btn', href: '#/rooms' }, '기도방 등록하러 가기')));
      body.push(U.sec('브라우저 알림'));
      body.push(h('div', { class: 'card stack' }, h('p', { class: 'note' }, permText),
        perm === 'default' ? h('button', { type: 'button', class: 'btn line sm', onclick: function () { Notification.requestPermission().then(function (p) { U.toast(p === 'granted' ? '브라우저 알림을 켰습니다' : '브라우저 알림이 꺼져 있습니다'); A.render(); }); } }, '브라우저 알림 켜기') : null));
      ctx.page({ back: { href: '#/settings', label: '설정으로' }, title: '알람', body: body,
        guide: '알람 화면입니다. 등록한 방마다 알람을 켜고 끌 수 있고, 기도 시간 몇 분 전에 받을지 고를 수 있습니다. ' + (rooms.length ? '지금 등록한 방은 ' + rooms.length + '곳입니다. ' : '아직 등록한 방이 없습니다. ') + '알람은 앱이 열려 있는 동안에만 옵니다.' });
    });
  });

  // ---------- 파이어베이스 연결: 콘솔에서 복사한 설정값을 붙여 넣고, 되는지 확인한 뒤 이 기기에 저장하는 창 ----------
  function openFirebaseSetup() {
    var F = window.FirebaseConfig;
    if (!F) { U.toast('이 판에서는 파이어베이스 연결을 쓸 수 없습니다'); return; }
    var cur = F.value, mine = !!F.fromDevice, built = F.builtIn, on = window.STORE_KIND === 'firebase', checked = null, checkedText = '';
    var stateText = !cur ? '연결 안 됨 · ' + (window.STORE_KIND === 'remote' ? '지금은 구글 시트(예전 방식)에 저장합니다' : '이 기기 안에만 저장합니다')
      : !on ? '설정은 있지만 연결하는 코드를 불러오지 못했습니다' : mine ? '연결됨 · 이 기기에서 넣은 설정을 씁니다' : '연결됨 · 앱에 들어 있는 교회 설정을 씁니다';
    var msg = h('p', { class: 'note warn', role: 'alert' }), okMsg = h('p', { class: 'note ok', role: 'status' });
    var input = h('textarea', { class: 'inp code', rows: '8', placeholder: 'const firebaseConfig = {\n  apiKey: "…",\n  authDomain: "…",\n  projectId: "…",\n  storageBucket: "…",\n  messagingSenderId: "…",\n  appId: "…"\n};', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    var btn = h('button', { type: 'submit', class: 'btn' }, '연결 확인하기');
    function reset() { checked = null; checkedText = ''; btn.textContent = '연결 확인하기'; okMsg.textContent = ''; msg.textContent = ''; }
    input.addEventListener('input', reset);
    function submit(ev) {
      ev.preventDefault();
      var text = input.value, c = null;
      if (checked && checkedText === text) { try { F.set(checked); } catch (e) { msg.textContent = (e && e.message) || '설정을 저장하지 못했습니다'; } return; }   // 확인을 마친 설정만 저장한다. 저장하면 화면을 새로 연다
      try { c = F.parse(text); } catch (e) { reset(); msg.textContent = (e && e.message) || '설정값을 읽지 못했습니다'; input.focus(); return; }
      msg.textContent = ''; okMsg.textContent = ''; btn.disabled = true; btn.textContent = '확인하는 중입니다';
      F.test(c).then(function (r) {
        if (!s.open()) return; btn.disabled = false;
        if (!r || !r.ok) { btn.textContent = '다시 확인하기'; msg.textContent = '연결하지 못했습니다. ' + ((r && r.note) || '설정값을 다시 확인해 주세요'); return; }
        checked = c; checkedText = text; okMsg.textContent = '연결됐습니다. ' + (r.note ? r.note + '. ' : '') + '아래 단추를 누르면 이 설정으로 저장하고 화면을 새로 엽니다.'; btn.textContent = '이 설정으로 저장하기';
      }, function (e) { if (!s.open()) return; btn.disabled = false; btn.textContent = '다시 확인하기'; msg.textContent = '연결하지 못했습니다. ' + ((e && e.message) || '설정값을 다시 확인해 주세요'); });
    }
    var s = U.sheet({ title: '파이어베이스 연결', sub: stateText }, h('form', { class: 'form', novalidate: true, onsubmit: submit },
      h('p', { class: 'note' }, '기도방, 기도 제목, 채팅, 녹음을 교회의 파이어베이스에 쌓아, 여러 사람이 같이 쓰게 합니다. 기도 시간 진행과 채팅이 서로에게 바로 전해집니다. 교회에서 한 분만 해 두면 됩니다.'),
      h('ol', { class: 'howto' },
        h('li', null, '교회 구글 계정으로 파이어베이스 프로젝트를 만듭니다.'),
        h('li', null, '익명 로그인을 켜고, 데이터베이스를 만들고, 규칙을 붙여 넣습니다.'),
        h('li', null, '콘솔이 보여 주는 설정값을 아래 칸에 통째로 붙여 넣고 연결을 확인합니다.')),
      // 처음 하는 사람은 위 세 줄만으로는 할 수 없다. 걸음마다 풀어 쓴 안내와 붙여 넣을 규칙이 설치 안내 화면에 있다
      h('a', { class: 'btn tonal', href: '#/setup', onclick: function () { s.close(); } }, '처음이라면: 설치 안내 자세히 보기'),
      built ? h('p', { class: 'note box' }, mine ? '이 기기에서 넣은 설정을 쓰고 있습니다. 앱에는 교회 설정이 따로 들어 있어, 연결을 끊으면 그 설정으로 돌아갑니다.' : '앱에 교회 설정이 들어 있어 따로 넣지 않아도 됩니다. 아래 칸에 다른 설정을 넣으면 이 기기에서만 그 설정을 씁니다.') : null,
      cur ? h('p', { class: 'note', style: 'overflow-wrap:anywhere' }, '지금 쓰는 프로젝트: ' + cur.projectId) : null,
      U.field(cur ? '바꿔 넣을 설정값' : '설정값 (firebaseConfig)', input, 'const firebaseConfig = { … }; 를 통째로 붙여 넣으면 됩니다. 필요한 값만 골라 읽습니다.'), msg, okMsg,
      btn,
      mine ? h('button', { type: 'button', class: 'btn line', onclick: function () {
        U.ask('파이어베이스 연결을 끊을까요?', '연결 끊기', true, (built ? '끊으면 앱에 들어 있는 교회 설정으로 돌아갑니다.' : window.StoreConfig && StoreConfig.url ? '끊으면 구글 시트(예전 방식)로 돌아갑니다.' : '끊으면 이 기기 안에만 저장합니다.') + ' 파이어베이스에 쌓인 자료는 그대로 남습니다. 화면을 새로 엽니다.').then(function (ok) { if (ok) F.clear(); });
      } }, '연결 끊기') : null));
    return s;
  }
  window.Views.openFirebaseSetup = openFirebaseSetup;

  // ---------- 구글 시트 연결(예전 방식): 자료를 교회 구글 스프레드시트에 쌓도록 주소를 넣는 창. 주소가 들어 있을 때에만 설정에 보인다 ----------
  function openSheetSetup() {
    var C = window.StoreConfig;
    if (!C) { U.toast('이 판에서는 구글 시트 연결을 쓸 수 없습니다'); return; }
    var cur = C.url || '', mine = !!C.fromDevice, built = C.builtIn || '', checked = '';
    var stateText = !cur ? '연결 안 됨 · 이 기기 안에만 저장합니다' : window.STORE_KIND === 'firebase' ? '쉬는 중 · 파이어베이스에 연결되어 있어 지금은 쓰지 않습니다' : window.STORE_KIND !== 'remote' ? '주소는 있지만 연결하는 코드를 불러오지 못했습니다' : mine ? '연결됨 · 이 기기에서 넣은 주소를 씁니다' : '연결됨 · 앱에 들어 있는 교회 주소를 씁니다';
    var msg = h('p', { class: 'note warn', role: 'alert' }), okMsg = h('p', { class: 'note ok', role: 'status' }), serverNote = h('p', { class: 'note', hidden: true });
    var input = h('input', { class: 'inp', type: 'url', inputmode: 'url', value: mine ? cur : '', placeholder: 'https://script.google.com/macros/s/…/exec', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    var btn = h('button', { type: 'submit', class: 'btn' }, '연결 확인하기');
    function reset() { checked = ''; btn.textContent = '연결 확인하기'; okMsg.textContent = ''; msg.textContent = ''; serverNote.hidden = true; }
    input.addEventListener('input', reset);
    function submit(ev) {
      ev.preventDefault();
      var u = input.value.trim();
      if (!C.valid(u)) { reset(); msg.textContent = '주소 모양이 맞지 않습니다. https://script.google.com/macros/s/ 로 시작하고 /exec 로 끝나야 합니다.'; input.focus(); return; }
      if (checked === u) { try { C.set(u); } catch (e) { msg.textContent = (e && e.message) || '주소를 저장하지 못했습니다'; } return; }   // 확인을 마친 주소만 저장한다. 저장하면 화면을 새로 연다
      msg.textContent = ''; okMsg.textContent = ''; serverNote.hidden = true; btn.disabled = true; btn.textContent = '확인하는 중입니다';
      C.test(u).then(function (r) {
        if (!s.open()) return; btn.disabled = false;
        if (r && r.note) { serverNote.textContent = '시트가 보낸 답: ' + r.note; serverNote.hidden = false; }
        if (!r || r.ready === false) { btn.textContent = '다시 확인하기'; msg.textContent = '주소는 맞지만 시트 준비(setup)가 아직 끝나지 않았습니다. 설치 안내의 4번대로 setup 을 한 번 실행한 뒤 다시 확인해 주세요.'; return; }
        checked = u; okMsg.textContent = '연결됐습니다. 함께 기도해요 창구가 맞습니다. 아래 단추를 누르면 이 주소로 저장하고 화면을 새로 엽니다.'; btn.textContent = '이 주소로 저장하기';
      }, function (e) { if (!s.open()) return; btn.disabled = false; btn.textContent = '연결 확인하기'; msg.textContent = '연결하지 못했습니다. ' + ((e && e.message) || '주소를 다시 확인해 주세요'); });
    }
    var s = U.sheet({ title: '구글 시트 연결 (예전 방식)', sub: stateText }, h('form', { class: 'form', novalidate: true, onsubmit: submit },
      h('p', { class: 'note' }, '기도방, 기도 제목, 녹음을 교회의 구글 스프레드시트에 쌓는 예전 방식입니다. 요청 하나에 2초쯤 걸립니다. 새로 연결한다면 "파이어베이스 연결"을 써 주세요. 파이어베이스 설정이 들어 있는 동안에는 이 주소를 쓰지 않습니다.'),
      built ? h('p', { class: 'note box' }, mine ? '이 기기에서 넣은 주소를 쓰고 있습니다. 앱에는 교회 주소가 따로 들어 있어, 연결을 끊으면 그 주소로 돌아갑니다.' : '앱에 교회 주소가 들어 있어 따로 넣지 않아도 됩니다. 아래 칸에 다른 주소를 넣으면 이 기기에서만 그 주소를 씁니다.') : null,
      built && !mine ? h('p', { class: 'note', style: 'overflow-wrap:anywhere' }, '앱에 들어 있는 주소: ' + built) : null,
      U.field(built && !mine ? '이 기기에서만 쓸 다른 주소' : '연결 주소', input), msg, okMsg, serverNote,
      btn,
      mine ? h('button', { type: 'button', class: 'btn line', onclick: function () {
        U.ask('구글 시트 연결을 끊을까요?', '연결 끊기', true, built ? '끊으면 앱에 들어 있는 교회 주소로 돌아갑니다. 화면을 새로 엽니다.' : '끊으면 이 기기 안에만 저장합니다. 시트에 쌓인 자료는 그대로 남습니다. 화면을 새로 엽니다.').then(function (ok) { if (ok) C.clear(); });
      } }, '연결 끊기') : null));
    return s;
  }
  window.Views.openSheetSetup = openSheetSetup;

  // ---------- 설정: 보기와 듣기, 내 정보, 방장·목사님 기능, 자료 저장 ----------
  A.route(/^\/settings$/, function (ctx) {
    var me = A.me();
    return Store.listRooms().then(function (rooms) {
      var own = rooms.filter(function (r) { return r.isOwner; });
      return Promise.all(own.map(function (r) { return Store.listInbox(r.id).then(function (l) { return l.filter(function (q) { return q.kind === 'text' && q.targets.some(function (t) { return t.roomId === r.id && t.status === 'received'; }); }).length; }, function () { return 0; }); })).then(function (w) { build(rooms, own, w.reduce(function (a, b) { return a + b; }, 0)); });
    });
    function build(rooms, own, waiting) {
      var joined = rooms.filter(function (r) { return r.joined; });
      function markPick(box, list, current) {
        Array.prototype.forEach.call(box.children, function (c, i) { c.setAttribute('aria-pressed', list[i][1] === current ? 'true' : 'false'); });
      }
      function pickFrom(list, cur, label, onPick) {
        var box = h('div', { class: 'pick', role: 'group', 'aria-label': label }, list.map(function (s) {
          return h('button', { type: 'button', 'aria-pressed': s[1] === cur ? 'true' : 'false', onclick: function () {
            onPick(s[1]); Prefs.apply();
            markPick(box, list, s[1]);
          } }, s[0]);
        }));
        return box;
      }
      var fontPick = pickFrom(Prefs.FONTS, Prefs.font(), '글씨 모양', function (v) { Prefs.save('font', v); });
      var modePick = pickFrom(Prefs.MODES, Prefs.mode(), '화면 모드', function (v) {
        Prefs.setMode(v);
        markPick(fontPick, Prefs.FONTS, Prefs.font());
      });
      modePick.classList.add('mode-pick');
      function toggle(name, sub, key) {
        return U.sw(name, !!Voice.st[key], function (v) {
          Voice.set(key, v);
          if (key === 'auto' && !v) Voice.stop();
          if (key === 'slow' || v) Voice.say(key === 'slow' ? (v ? '천천히 읽어 드립니다.' : '보통 빠르기로 읽어 드립니다.') : '음성 안내를 켰습니다.');
        }, sub);
      }
      // 방장 기능: 내가 방장인 방이 하나면 바로, 여럿이면 어느 방인지 먼저 묻는다
      function ownGo(name, suffix) {
        return function () {
          if (!own.length) { U.toast('먼저 "기도방 만들기"로 방을 만들어 주세요'); return; }
          if (own.length === 1) { A.go('/room/' + own[0].id + suffix); return; }
          var s = U.sheet({ title: name, sub: '어느 방에서 할까요?', fit: true }, h('div', { class: 'form' }, U.group(own.map(function (r) { return U.row({ title: r.name, sub: sched(r), onclick: function () { s.close(); A.go('/room/' + r.id + suffix); } }); }))));
        };
      }
      function changeName() {
        var input = h('input', { class: 'inp big', type: 'text', maxlength: '20', value: me.name, autocomplete: 'name' });
        var s = U.sheet({ title: '이름 바꾸기', sub: '기도방에서 부를 이름입니다', fit: true }, h('form', { class: 'form', onsubmit: function (ev) { ev.preventDefault(); Store.setName(input.value).then(function (u) { A.setMe(u); s.close(); U.toast('이름을 바꿨습니다'); A.render(); }, U.oops); } },
          U.field('이름', input), h('button', { type: 'submit', class: 'btn' }, '이 이름으로 바꾸기')));
        setTimeout(function () { try { input.focus(); } catch (e) {} }, 50);
      }
      function pastorOn() {
        var code = h('input', { class: 'inp big', type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: '교회 코드' });
        var s = U.sheet({ title: '목사님 기능 켜기', sub: '교회 코드를 넣어 주세요', fit: true }, h('form', { class: 'form', onsubmit: function (ev) { ev.preventDefault(); Store.setPastor(code.value).then(function (u) { A.setMe(u); s.close(); U.toast('목사님 기능을 켰습니다'); A.render(); }, U.oops); } },
          h('p', { class: 'note' }, '켜면 짧은 설교, 교회 기도 주제, 교회 모임을 올릴 수 있습니다.' + (local() ? ' 예시에서는 코드가 ' + ((window.APP_CONFIG && APP_CONFIG.pastorCode) || '0000') + ' 입니다.' : '')),
          U.field('교회 코드', code), h('button', { type: 'submit', class: 'btn' }, '목사님 기능 켜기')));
        setTimeout(function () { try { code.focus(); } catch (e) {} }, 50);
      }
      var C = window.StoreConfig || { url: '' }, F = window.FirebaseConfig || { value: null }, kind = window.STORE_KIND, fbOn = kind === 'firebase', sheetOn = kind === 'remote';
      var hostRows = [U.row({ href: '#/room/new', title: '기도방 만들기', sub: '만든 사람이 방장이 됩니다' })];
      own.forEach(function (r) { hostRows.push(U.row({ href: '#/room/' + r.id, title: r.name, sub: '내가 방장인 방 · 초대 코드 ' + r.inviteCode })); });
      hostRows.push(U.row({ onclick: ownGo('기도 신청함', '/inbox'), title: '기도 신청함', sub: own.length ? (waiting ? '기다리는 신청 ' + waiting + '건' : '기다리는 신청이 없습니다') : '방을 만든 뒤에 쓸 수 있습니다' }),
        U.row({ onclick: ownGo('기도 시간 만들기', '/plan/new'), title: '기도 시간 만들기', sub: own.length ? '제목, 낭독, 시간을 차례로 정합니다' : '방을 만든 뒤에 쓸 수 있습니다' }),
        U.row({ onclick: ownGo('공지 쓰기', '/notice'), title: '공지 쓰기', sub: own.length ? '' : '방을 만든 뒤에 쓸 수 있습니다' }));
      var pastorRows = me.isPastor
        ? [U.row({ href: '#/church/sermon', title: '짧은 설교 올리기' }), U.row({ href: '#/church/themes', title: '교회 기도 주제', sub: '연간 · 월간 · 주간' }), U.row({ href: '#/church/meet', title: '교회 모임 설정' }),
          typeof Store._clearPastor === 'function' ? U.row({ title: '목사님 기능 끄기', onclick: function () { Store._clearPastor().then(function (u) { A.setMe(u); U.toast('목사님 기능을 껐습니다'); A.render(); }, U.oops); } }) : null]
        : [U.row({ onclick: pastorOn, title: '교회 코드로 켜기', sub: '켜면 설교, 교회 기도 주제, 교회 모임을 올릴 수 있습니다' })];
      ctx.page({ tab: 'settings', title: '설정',
        guide: '설정 화면입니다. 화면 모드에서 기본 모드와 어르신 모드를 고를 수 있습니다. 어르신 모드는 기존의 큰 글씨와 큰 단추를 보여 드립니다. 글씨 크기를 보통, 크게, 아주 크게 가운데서 고를 수 있습니다. 글씨 모양도 세 가지 가운데서 고를 수 있습니다. 음성 안내를 켜 두면 화면이 바뀔 때마다 읽어 드립니다. 이름 바꾸기, 기도방 등록, 알람, 알림 목록, 사용 안내도 여기에 있습니다. 방장과 목사님이 쓰는 기능은 아래쪽에 모아 두었습니다. 맨 아래에는 자료를 어디에 저장할지 정하는 파이어베이스 연결이 있습니다. ' + (fbOn ? '지금은 교회 파이어베이스에 저장하고 있습니다.' : sheetOn ? '지금은 교회 구글 시트에 저장하고 있습니다.' : '지금은 이 기기 안에만 저장하고 있습니다.'),
        body: [
          U.sec('보기와 듣기'),
          U.group(
            h('div', { class: 'row pickhead' }, h('span', { class: 'main' }, h('b', null, '화면 모드'),
              h('small', null, '기본은 움직이는 그림책, 어르신 모드는 기존의 큰 글씨 화면입니다.'))), modePick,
            h('div', { class: 'row pickhead' }, h('span', { class: 'main' }, h('b', null, '글씨 크기'))), pickFrom(Prefs.SIZES, Prefs.size(), '글씨 크기', function (v) { Prefs.save('size', v); }),
            h('div', { class: 'row pickhead' }, h('span', { class: 'main' }, h('b', null, '글씨 모양'))), fontPick,
            toggle('음성 안내', Voice.has() ? '화면이 바뀔 때마다 읽어 드립니다' : '이 기기에서는 쓸 수 없습니다', 'auto'),
            toggle('천천히 읽기', '말의 빠르기를 늦춥니다', 'slow')),
          U.sec('내 정보'),
          U.group(
            U.row({ onclick: changeName, title: '이름', val: me.name + (me.isPastor ? ' · 목사님' : '') }),
            U.row({ href: '#/rooms', title: '기도방 등록', sub: joined.length ? '등록한 방 ' + joined.length + '곳' : '아직 등록한 방이 없습니다' }),
            U.row({ href: '#/alarm', title: '알람', sub: '기도 시간이 다가오면 알려 드립니다' }),
            U.row({ href: '#/alerts', title: '알림 목록', sub: '기도 시간, 공지, 말씀 소식', val: A.hasNewAlert() ? '새 알림' : '' }),
            U.row({ href: '#/guide', title: '사용 안내', sub: '무엇을 어디서 하는지' })),
          U.sec('방장이 쓰는 기능'),
          U.group(hostRows),
          U.sec('목사님이 쓰는 기능'),
          U.group(pastorRows),
          U.sec('자료 저장'),
          U.group(
            U.row({ href: '#/setup', title: '파이어베이스 설치 안내', sub: '처음부터 끝까지 걸음마다 · 붙여 넣을 규칙 복사' }),
            U.row({ onclick: function () { openFirebaseSetup(); }, title: '파이어베이스 연결',
              sub: fbOn ? (F.fromDevice ? '이 기기에서 넣은 설정으로 교회 파이어베이스에 저장합니다' : '앱에 들어 있는 설정으로 교회 파이어베이스에 저장합니다') : F.value ? '설정은 있지만 연결하는 코드를 불러오지 못했습니다' : sheetOn ? '아직 연결하지 않았습니다. 지금은 구글 시트에 저장합니다' : '아직 연결하지 않았습니다. 지금은 이 기기 안에만 저장합니다',
              val: fbOn ? '연결됨' : '연결 안 됨', dim: !fbOn }),
            // 구글 시트 연결은 주소가 들어 있을 때에만 예전 방식으로 남겨 둔다
            C.url ? U.row({ onclick: function () { openSheetSetup(); }, title: '구글 시트 연결 (예전 방식)',
              sub: sheetOn ? (C.fromDevice ? '이 기기에서 넣은 주소로 교회 구글 시트에 저장합니다' : '앱에 들어 있는 주소로 교회 구글 시트에 저장합니다') : fbOn ? '파이어베이스에 연결되어 있어 지금은 쓰지 않습니다' : '주소는 있지만 연결하는 코드를 불러오지 못했습니다',
              val: sheetOn ? '연결됨' : '쉬는 중', dim: !sheetOn }) : null,
            typeof Store._reset === 'function' ? U.row({ title: '예시 데이터로 되돌리기', sub: '이 기기에 저장한 것을 지우고 처음 예시로 돌아갑니다', onclick: function () {
              U.ask('예시 데이터로 되돌릴까요?', '되돌리기', true, '이 기기에 저장한 방, 기도, 녹음을 모두 지우고 처음의 예시로 되돌립니다. 이름은 그대로 둡니다.').then(function (ok) {
                if (!ok) return; Store._reset().then(function () { return Store.init(); }).then(function (u) { A.setMe(u); U.toast('예시 데이터로 되돌렸습니다'); A.go('/today'); }, U.oops);
              });
            } }) : null)
        ] });
    }
  });
})();
