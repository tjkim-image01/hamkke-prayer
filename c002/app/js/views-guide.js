/* 사용 안내: 교인, 방장, 목사님마다 "무엇을 어디서 하는지"를 걸음으로 보여 준다.
   걸음마다 실제 화면으로 가는 단추가 있고, 이미 해 본 걸음은 저장된 내용을 보고 ✓ 로 표시한다.
   주소: #/guide            교인
         #/guide?who=host    방장
         #/guide?who=pastor  목사님 */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var KEY = 'hamkke.c002.ui.guide';
  // 저장소를 못 쓰는 브라우저에서는 "봤다"로 쳐서 오늘 화면에 안내 카드가 계속 뜨지 않게 한다
  function seen() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return true; } }
  function markSeen() { try { localStorage.setItem(KEY, '1'); } catch (e) {} }
  window.Guide = { seen: seen };

  var WHO = [{ value: 'user', label: '교인' }, { value: 'host', label: '방장' }, { value: 'pastor', label: '목사님' }];
  var HEAD = {
    user: { a: '교인은', b: '이렇게.', sub: '기도방을 등록하고, 기도를 부탁하고, 시간이 되면 들어가 함께 기도합니다.' },
    host: { a: '방장은', b: '이렇게.', sub: '방을 만들고, 들어온 신청을 기도 제목으로 묶어 낭독과 시간을 올린 뒤, 기도 시간을 진행합니다.' },
    pastor: { a: '목사님은', b: '이렇게.', sub: '교회 전체에 보이는 기도 주제와 짧은 설교, 교회 모임을 올립니다.' }
  };
  function quiet(p, v) { return p.then(function (x) { return x; }, function () { return v; }); }

  function userSteps(d) {
    var joined = d.rooms.filter(function (r) { return r.joined; });
    var alarms = joined.filter(function (r) { return r.alarm && r.alarm.on; }).length;
    var next = d.sessions.filter(function (s) { return s.status !== 'ended'; })[0];
    return [
      { c: 'acc', w: '아래 메뉴 · 기도방', t: '기도방 등록하기',
        b: '함께 기도할 방을 고릅니다. 초대 코드가 필요한 방은 방장에게 코드를 받아 넣습니다. 등록한 방의 기도만 오늘 목록과 알람에 나옵니다.',
        go: '/rooms', label: '기도방 고르기', done: joined.length ? '등록한 방 ' + joined.length + '곳' : '' },
      { c: 'cream', w: '아래 메뉴 · 내 기도', t: '기도 부탁하기',
        b: '글로 쓰거나 유튜브 영상을 골라, 함께 기도해 줄 방에 보냅니다. 글은 방장이 기도 제목으로 묶고, 유튜브 영상은 고른 방에 바로 올라갑니다. 이름을 가리고 올릴 수도 있습니다.',
        go: '/ask', label: '기도 부탁하기', done: d.reqs.length ? '부탁한 기도 ' + d.reqs.length + '건' : '' },
      { c: 'lav', w: '방 첫 화면', t: '알람 정하기',
        b: '방 첫 화면에서 "이 방 알람 받기"를 켜고 몇 분 전에 받을지 고릅니다. 지금은 앱이 열려 있는 동안에만 알려 드립니다.',
        go: joined.length ? '/room/' + joined[0].id : '/rooms', label: joined.length ? joined[0].name + '에서 정하기' : '먼저 방 고르기', done: alarms ? '알람 켠 방 ' + alarms + '곳' : '' },
      { c: 'sky', w: '아래 메뉴 · 오늘', t: '기도 시간에 들어가기',
        b: '시간이 되면 오늘 화면의 카드나 알림 띠를 눌러 들어갑니다. 교회 기도 주제가 먼저 나오고 방의 기도 제목이 이어집니다. 낭독을 들으며 "아멘"을 누르면 모두의 화면에 빛이 터집니다. 통화와 채팅은 "디스코드 통화" 단추로 엽니다.',
        go: next ? '/session/' + next.id : '/today', label: next ? U.when(next.startAt) + ' 기도 순서 보기' : '오늘 화면으로' },
      { c: 'coral', w: '아래 메뉴 · 내 기도', t: '내 기도가 어디까지 갔는지 보기',
        b: '부탁한 기도가 접수되고, 기도 제목에 담기고, 몇 명이 함께 기도했는지 방마다 보여 줍니다.',
        go: '/mine', label: '내 기도 보기' },
      { c: 'blush', w: '오늘 화면의 설교 카드', t: '짧은 설교 듣기',
        b: '목사님이 올린 매일 묵상과 예배 준비 말씀입니다. 음성으로 올린 설교는 캐릭터가 목소리에 맞춰 입을 움직입니다.',
        go: '/sermon', label: '설교 듣기' }
    ];
  }
  function hostSteps(d) {
    var own = d.rooms.filter(function (r) { return r.isOwner; }), first = own[0], lock = '방을 만든 뒤에 열립니다';
    var ids = {}; own.forEach(function (r) { ids[r.id] = 1; });
    var mine = d.sessions.filter(function (s) { return ids[s.roomId] && s.status !== 'ended'; }), next = mine[0];
    var base = first ? '/room/' + first.id : null;
    return [
      { c: 'acc', w: '설정 · 기도방 만들기', t: '기도방 만들기',
        b: '만든 사람이 방장이 됩니다. 들어오는 방법(초대 코드 또는 누구나), 기도 신청을 받을지, 디스코드 초대 주소를 정합니다. 만들면 초대 코드가 나오니 함께할 분들에게 알려 주세요.',
        go: '/room/new', label: '기도방 만들기', done: own.length ? '내가 방장인 방 ' + own.length + '곳 · 초대 코드 ' + first.inviteCode : '' },
      { c: 'cream', w: '방 첫 화면 · 방장 메뉴', t: '신청함에서 기도 제목 만들기',
        b: '이 방으로 들어온 신청이 기도 신청함에 모입니다. 여러 건을 골라 기도 제목 하나로 묶고, 읽을 내용으로 다듬습니다. 신청 없이 직접 쓸 수도 있습니다.',
        go: base && base + '/inbox', label: '기도 신청함 열기', lock: lock },
      { c: 'lav', w: '기도 시간 만들기 · 2 낭독', t: '낭독 등록하기',
        b: '기도 제목마다 읽을 내용을 보면서 녹음하거나 음성 파일을 올립니다. 올리기 전에 미리 들어 볼 수 있습니다. 낭독이 없는 제목은 글만 8초 동안 보여 주고 넘어갑니다.',
        go: base && base + '/plan/new', label: '기도 시간 만들기', lock: lock },
      { c: 'sky', w: '기도 시간 만들기 · 3 시간', t: '기도 시간 올리기',
        b: '함께 기도할 날과 시간, 반복 요일, 알람 보내는 때를 정해 올립니다. 등록한 모든 사람의 오늘 목록에 올라가고 알람이 맞춰집니다. 앞 걸음과 같은 화면에서 이어집니다.',
        done: mine.length ? '올려 둔 기도 시간 ' + mine.length + '개' : '', lock: first ? '' : lock },
      { c: 'coral', w: '기도 시간 화면', t: '기도 시작하고 진행하기',
        b: '시간이 되면 "기도 시작"을 누릅니다. 모두의 화면에서 낭독이 시작됩니다. "진행 단추 열기"로 이전·다음 제목, 잠시 멈춤, 기도 마치기를 합니다. 마치면 부탁한 분들에게 몇 명이 함께 기도했는지 전해집니다.',
        go: next ? '/session/' + next.id : base, label: next ? U.when(next.startAt) + ' 기도 시간 열기' : '방 첫 화면으로', lock: lock },
      { c: 'blush', w: '방 첫 화면 · 방장 메뉴', t: '공지 쓰기',
        b: '방에 알릴 글을 올립니다. 방 맨 위에 고정하거나, 등록한 사람들의 알림 목록에 올릴 수 있습니다.',
        go: base && base + '/notice', label: '공지 쓰기', lock: lock }
    ];
  }
  function pastorSteps(d) {
    var on = !!(d.me && d.me.isPastor), lock = '목사님 기능을 켠 뒤에 열립니다', local = window.STORE_KIND !== 'remote';
    return [
      { c: 'acc', w: '아래 메뉴 · 설정', t: '목사님 기능 켜기',
        b: '설정에서 교회 코드를 넣으면 켜집니다. 켠 뒤에는 설정에 목사님 메뉴가 생깁니다.' + (local ? ' 예시에서는 코드가 ' + ((window.APP_CONFIG && APP_CONFIG.pastorCode) || '0000') + ' 입니다.' : ''),
        go: '/settings', label: '설정으로', done: on ? '켜져 있음' : '' },
      { c: 'lav', w: '설정 · 교회 기도 주제', t: '교회 기도 주제 넣기',
        b: '올해와 내년, 달마다, 주마다 주제를 따로 넣어 둘 수 있습니다. 그 기간이 되면 모든 방의 기도 순서 맨 앞에 연간, 월간, 주간 순으로 저절로 들어갑니다. 낭독도 함께 올릴 수 있습니다.',
        go: on && '/church/themes', label: '교회 기도 주제', lock: lock, done: on && d.church.themes.length ? '넣어 둔 주제 ' + d.church.themes.length + '개' : '' },
      { c: 'blush', w: '설정 · 짧은 설교 올리기', t: '짧은 설교 올리기',
        b: '종류(매일 묵상, 수요예배, 금요기도회, 주일예배 준비)를 고르고 글, 음성 녹음, 유튜브 가운데 하나로 올립니다. 음성으로 올리면 설교 화면의 캐릭터가 목소리에 맞춰 입을 움직입니다. 유튜브 설교에는 캐릭터가 나오지 않습니다.',
        go: on && '/church/sermon', label: '짧은 설교 올리기', lock: lock, done: on && d.church.sermons.length ? '올린 설교 ' + d.church.sermons.length + '편' : '' },
      { c: 'sky', w: '설정 · 교회 모임 설정', t: '교회 모임 정하기',
        b: '매일 묵상, 수요예배, 금요기도회, 주일예배 준비의 요일과 시간, 알림을 정합니다. 모임 종류를 더할 수도 있습니다.',
        go: on && '/church/meet', label: '교회 모임 설정', lock: lock }
    ];
  }

  function stepTile(s, i) {
    return h('section', { class: 'tile g-step c-' + s.c + (s.done ? ' is-done' : '') },
      h('div', { class: 'tile-top' }, h('span', null, s.w), s.done ? h('span', { class: 'g-done' }, '✓ ' + s.done) : null),
      h('div', { class: 'g-row' }, h('b', { class: 'g-num', 'aria-hidden': 'true' }, U.two(i + 1)),
        h('div', { class: 'g-txt' }, h('h3', null, s.t), h('p', null, s.b))),
      s.go ? h('a', { class: 'btn sm dark', href: '#' + s.go }, s.label + ' →') : (s.lock ? h('p', { class: 'g-lock' }, s.lock) : null));
  }

  A.route(/^\/guide$/, function (ctx) {
    var who = /^(user|host|pastor)$/.test(ctx.q.who || '') ? ctx.q.who : 'user', now = Date.now();
    ctx.hud({ sec: 5, name: '사용 안내' });
    markSeen();
    return Promise.all([
      quiet(Store.listRooms(), []), quiet(Store.listMyRequests(), []),
      quiet(Store.listSessions({ from: U.iso(now - 3600000), to: U.iso(now + 14 * 86400000) }), []),
      quiet(Store.getChurch(), { gatherings: [], themes: [], sermons: [] })
    ]).then(function (r) {
      if (!ctx.alive()) return;
      var d = { rooms: r[0], reqs: r[1], sessions: r[2], church: r[3], me: A.me() };
      var steps = who === 'host' ? hostSteps(d) : who === 'pastor' ? pastorSteps(d) : userSteps(d);
      var head = HEAD[who], local = window.STORE_KIND !== 'remote';
      var seg = U.seg(WHO, who, function (v) { A.go(v === 'user' ? '/guide' : '/guide?who=' + v); }, '누구의 안내를 볼까요');
      ctx.show(h('div', { class: 'page guide' },
        h('div', { class: 'page-head' },
          h('a', { class: 'ghost rise', href: '#/settings', style: 'align-self:flex-start' }, '‹ 설정'),
          h('p', { class: 'eyebrow rise' }, '사용 안내 ■ 걸음 ' + U.two(steps.length) + '개'),
          h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, head.a), h('em', { class: 'rise d2', style: 'display:block' }, head.b)),
          h('p', { class: 'sub rise d3' }, head.sub),
          h('div', { class: 'rise d4' }, seg)),
        U.stag('page-body', steps.map(stepTile).concat([
          h('section', { class: 'panel' }, h('h3', { style: 'font-weight:900;font-size:20px' }, '알아 둘 것'),
            h('ul', { class: 'g-notes' },
              h('li', null, local ? '지금은 이 기기 안에만 저장합니다. 다른 사람과 같이 쓰려면 교회 구글 시트에 연결해야 합니다.' : '교회 구글 시트에 저장하고 있어, 같은 주소로 들어온 사람들과 이어집니다.'),
              h('li', null, '알람은 앱이 열려 있는 동안에만 옵니다. 앱을 닫았을 때 오는 휴대폰 알람은 아직 없습니다.'),
              h('li', null, '통화와 채팅은 앱 안이 아니라 디스코드에서 합니다. 방장이 방에 디스코드 주소를 넣어야 단추가 나옵니다.'),
              h('li', null, '낭독은 녹음하거나 음성 파일로 올립니다. 글을 대신 읽어 주는 기능은 아직 없습니다.')),
            h('div', { class: 'acts' }, h('a', { class: 'btn line', href: '#/today' }, '오늘로 가기')))
        ]))));
    });
  });
})();
