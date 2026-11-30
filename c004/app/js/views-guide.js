/* 사용 안내: 교인, 방장, 목사님마다 "무엇을 어디서 하는지"를 걸음으로 보여 준다.
   걸음마다 실제 화면으로 가는 단추가 있고, 이미 해 본 걸음은 저장된 내용을 보고 표시한다.
   주소: #/guide            교인
         #/guide?who=host    방장
         #/guide?who=pastor  목사님 */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var WHO = [{ value: 'user', label: '교인' }, { value: 'host', label: '방장' }, { value: 'pastor', label: '목사님' }];
  var HEAD = {
    user: ['교인은 이렇게 씁니다.', '기도방을 등록하고, 기도를 부탁하고, 시간이 되면 들어가 함께 기도합니다.'],
    host: ['방장은 이렇게 씁니다.', '방을 만들고, 들어온 신청을 기도 제목으로 묶어 시간을 올린 뒤, 기도 시간을 진행합니다.'],
    pastor: ['목사님은 이렇게 씁니다.', '교회 전체에 보이는 기도 주제와 짧은 설교, 교회 모임을 올립니다.']
  };
  function quiet(p, v) { return p.then(function (x) { return x; }, function () { return v; }); }

  function userSteps(d) {
    var joined = d.rooms.filter(function (r) { return r.joined; });
    var alarms = joined.filter(function (r) { return r.alarm && r.alarm.on; }).length;
    var next = d.sessions.filter(function (s) { return s.status !== 'ended'; })[0];
    return [
      { w: '설정 · 기도방 등록', t: '기도방 등록하기',
        b: '함께 기도할 방을 고릅니다. 초대 코드가 필요한 방은 방장에게 코드를 받아 넣습니다. 등록한 방의 기도만 홈 화면과 알람에 나옵니다.',
        go: '/rooms', label: '기도방 등록하러 가기', done: joined.length ? '등록한 방 ' + joined.length + '곳' : '' },
      { w: '아래 메뉴 · 홈', t: '오늘 기도 보기',
        b: '홈에는 오늘 기도만 나옵니다. 곧 시작하는 기도에는 초록색 "기도하러 들어가기" 단추가, 아직 먼 기도에는 "기도 제목 미리 보기"가 나옵니다. 마친 기도는 아래 "오늘 마친 기도"로 내려갑니다.',
        go: '/today', label: '홈으로 가기' },
      { w: '홈 · 기도하러 들어가기', t: '기도 시간에 함께하기',
        b: '교회가 함께 드리는 기도가 먼저 나오고 방의 기도 제목이 이어집니다. "이전 · 멈춤 · 다음"은 내 화면에서만 움직이고, "이어서"를 누르면 함께 읽는 곳으로 돌아갑니다. "채팅하기"로 글을 나누고, 방장이 목소리나 영상을 보내면 저절로 받기 시작하고, "음성만 듣기"와 "영상으로 보기" 가운데서 고를 수 있습니다.',
        go: next ? '/session/' + next.id : '/today', label: next ? U.when(next.startAt) + ' 기도 제목 미리 보기' : '홈으로 가기' },
      { w: '아래 메뉴 · 내 기도', t: '기도 부탁하기',
        b: '글로 쓰거나 유튜브 영상을 골라, 함께 기도해 줄 방에 보냅니다. 글은 방장이 기도 제목으로 묶고, 유튜브 영상은 고른 방에 바로 올라갑니다. 이름을 가리고 올릴 수도 있습니다. 부탁한 기도가 접수되고, 기도 제목에 담기고, 몇 명이 함께 기도했는지도 "내 기도"에서 봅니다.',
        go: '/ask', label: '기도 부탁하기', done: d.reqs.length ? '부탁한 기도 ' + d.reqs.length + '건' : '' },
      { w: '아래 메뉴 · 말씀', t: '말씀 듣기',
        b: '목사님이 올린 매일 묵상과 예배 준비 말씀입니다. 가장 새 말씀이 위에, 지난 말씀이 아래에 있습니다. 음성으로 올린 말씀은 캐릭터가 목소리에 맞춰 입을 움직이고, 글만 있는 말씀은 "읽어 주기"로 기기가 읽어 드립니다.',
        go: '/sermon', label: '말씀 듣기' },
      { w: '설정 · 보기와 듣기', t: '글씨 키우고 음성 안내 켜기',
        b: '글씨 크기를 보통, 크게, 아주 크게 가운데서 고르고, 글씨 모양도 바꿀 수 있습니다. 음성 안내를 켜면 화면이 바뀔 때마다 무엇을 하면 되는지 읽어 드립니다. 어느 화면에서든 오른쪽 위 "안내 듣기"를 누르면 그 화면을 설명합니다.',
        go: '/settings', label: '설정으로 가기', done: Voice.st.auto ? '음성 안내 켜짐' : '' },
      { w: '설정 · 알람', t: '알람 정하기',
        b: '등록한 방마다 알람을 켜고 끄고, 몇 분 전에 받을지 고릅니다. 지금은 앱이 열려 있는 동안에만 알려 드립니다. 지나간 알림은 설정의 "알림 목록"에 모입니다.',
        go: '/alarm', label: '알람 정하러 가기', done: alarms ? '알람 켠 방 ' + alarms + '곳' : '' }
    ];
  }
  function hostSteps(d) {
    var own = d.rooms.filter(function (r) { return r.isOwner; }), first = own[0], lock = '방을 만든 뒤에 열립니다';
    var ids = {}; own.forEach(function (r) { ids[r.id] = 1; });
    var mine = d.sessions.filter(function (s) { return ids[s.roomId] && s.status !== 'ended'; }), next = mine[0];
    var base = first ? '/room/' + first.id : null;
    return [
      { w: '설정 · 방장이 쓰는 기능', t: '기도방 만들기',
        b: '만든 사람이 방장이 됩니다. 들어오는 방법(초대 코드 또는 누구나), 기도 신청을 받을지, 통화에 쓸 디스코드 주소를 정합니다. 만들면 초대 코드가 나오니 함께할 분들에게 알려 주세요.',
        go: '/room/new', label: '기도방 만들기', done: own.length ? '내가 방장인 방 ' + own.length + '곳 · 초대 코드 ' + first.inviteCode : '' },
      { w: '설정 · 기도 신청함', t: '신청함에서 기도 제목 만들기',
        b: '이 방으로 들어온 신청이 기도 신청함에 모입니다. 여러 건을 골라 기도 제목 하나로 묶고, 읽을 내용으로 다듬습니다. 신청 없이 직접 쓸 수도 있습니다.',
        go: base && base + '/inbox', label: '기도 신청함 열기', lock: lock },
      { w: '설정 · 기도 시간 만들기 · 2 낭독', t: '낭독 올리기',
        b: '기도 제목마다 읽을 내용을 보면서 녹음하거나 음성 파일을 올립니다. 올리기 전에 들어 볼 수 있습니다. 낭독이 없는 제목은 글을 읽을 만큼 보여 주고 넘어가며, 음성 안내를 켠 분에게는 기기가 읽어 드립니다.',
        go: base && base + '/plan/new', label: '기도 시간 만들기', lock: lock },
      { w: '설정 · 기도 시간 만들기 · 3 시간', t: '기도 시간 올리기',
        b: '함께 기도할 날과 시간, 되풀이할 요일, 알람 보내는 때를 정해 올립니다. 등록한 모든 사람의 홈 화면에 올라가고 알람이 맞춰집니다. 앞 걸음과 같은 화면에서 이어집니다.',
        done: mine.length ? '올려 둔 기도 시간 ' + mine.length + '개' : '', lock: first ? '' : lock },
      { w: '홈 · 기도하러 들어가기', t: '기도 시작하고 진행하기',
        b: '시간이 되면 들어가서 "기도 시작"을 누릅니다. 방장이 "이전 · 멈춤 · 다음"을 누르면 모두의 화면이 같이 움직입니다. 다 마치면 "기도 마치기"를 누릅니다. 부탁한 분들에게 몇 명이 함께 기도했는지 전해집니다.' + (window.Rtc ? ' "음성 보내기"를 누르면 방장의 목소리를 모두에게 바로 들려주고, "영상과 함께 보내기"를 고르면 방장의 모습도 함께 보냅니다.' : ''),
        go: next ? '/session/' + next.id : base, label: next ? U.when(next.startAt) + ' 기도 시간 열기' : '방 첫 화면으로', lock: lock },
      { w: '설정 · 공지 쓰기', t: '공지 쓰기',
        b: '방에 알릴 글을 올립니다. 방 맨 위에 고정하거나, 등록한 사람들의 알림 목록에 올릴 수 있습니다.',
        go: base && base + '/notice', label: '공지 쓰기', lock: lock }
    ];
  }
  function pastorSteps(d) {
    var on = !!(d.me && d.me.isPastor), lock = '목사님 기능을 켠 뒤에 열립니다', local = window.STORE_KIND !== 'remote' && window.STORE_KIND !== 'firebase';
    return [
      { w: '설정 · 목사님이 쓰는 기능', t: '목사님 기능 켜기',
        b: '설정의 "교회 코드로 켜기"를 눌러 교회 코드를 넣으면 켜집니다. 켠 뒤에는 그 자리에 목사님 기능이 나옵니다.' + (local ? ' 예시에서는 코드가 ' + ((window.APP_CONFIG && APP_CONFIG.pastorCode) || '0000') + ' 입니다.' : ''),
        go: '/settings', label: '설정으로 가기', done: on ? '켜져 있음' : '' },
      { w: '설정 · 교회 기도 주제', t: '교회 기도 주제 넣기',
        b: '올해와 내년, 달마다, 주마다 주제를 따로 넣어 둘 수 있습니다. 그 기간이 되면 모든 방의 기도 순서 맨 앞에 연간, 월간, 주간 순으로 저절로 들어갑니다. 낭독도 함께 올릴 수 있습니다.',
        go: on && '/church/themes', label: '교회 기도 주제', lock: lock, done: on && d.church.themes.length ? '넣어 둔 주제 ' + d.church.themes.length + '개' : '' },
      { w: '설정 · 짧은 설교 올리기', t: '짧은 설교 올리기',
        b: '종류(매일 묵상, 수요예배, 금요기도회, 주일예배 준비)를 고르고 글, 음성 녹음, 유튜브 가운데 하나로 올립니다. 음성으로 올리면 말씀 화면의 캐릭터가 목소리에 맞춰 입을 움직이고, 글만 올리면 "읽어 주기"로 기기가 읽어 드립니다. 올린 설교는 아래 메뉴 "말씀"에 나옵니다.',
        go: on && '/church/sermon', label: '짧은 설교 올리기', lock: lock, done: on && d.church.sermons.length ? '올린 설교 ' + d.church.sermons.length + '편' : '' },
      { w: '설정 · 교회 모임 설정', t: '교회 모임 정하기',
        b: '매일 묵상, 수요예배, 금요기도회, 주일예배 준비의 요일과 시간, 알림을 정합니다. 모임 종류를 더할 수도 있습니다.',
        go: on && '/church/meet', label: '교회 모임 설정', lock: lock }
    ];
  }

  function stepCard(s, i) {
    return h('section', { class: 'card gstep' },
      h('div', { class: 'head' }, h('span', { class: 'num soft', 'aria-hidden': 'true' }, i + 1),
        h('div', null, h('p', { class: 'where' }, s.w), h('h2', null, s.t))),
      h('p', null, s.b),
      s.done ? h('p', { class: 'state' }, '해 봄 · ' + s.done) : null,
      s.go ? h('a', { class: 'btn line sm', href: '#' + s.go }, s.label) : (s.lock ? h('p', { class: 'lock' }, s.lock) : null));
  }

  A.route(/^\/guide$/, function (ctx) {
    var who = /^(user|host|pastor)$/.test(ctx.q.who || '') ? ctx.q.who : 'user', now = Date.now();
    return Promise.all([
      quiet(Store.listRooms(), []), quiet(Store.listMyRequests(), []),
      quiet(Store.listSessions({ from: U.iso(now - 3600000), to: U.iso(now + 14 * 86400000) }), []),
      quiet(Store.getChurch(), { gatherings: [], themes: [], sermons: [] })
    ]).then(function (r) {
      if (!ctx.alive()) return;
      var d = { rooms: r[0], reqs: r[1], sessions: r[2], church: r[3], me: A.me() };
      var steps = who === 'host' ? hostSteps(d) : who === 'pastor' ? pastorSteps(d) : userSteps(d);
      var head = HEAD[who], local = window.STORE_KIND !== 'remote' && window.STORE_KIND !== 'firebase';
      var seg = U.seg(WHO, who, function (v) { A.go(v === 'user' ? '/guide' : '/guide?who=' + v); }, '누구의 안내를 볼까요');
      ctx.page({ back: { href: '#/settings', label: '설정으로' }, title: '사용 안내',
        guide: '사용 안내 화면입니다. ' + head[0] + ' ' + head[1] + ' 걸음은 ' + steps.length + '개입니다. ' + steps.map(function (s, i) { return (i + 1) + '번, ' + s.t + '. ' + s.b; }).join(' ') + ' 걸음마다 그 화면으로 가는 단추가 있습니다. 맨 위에서 교인, 방장, 목사님 안내를 골라 볼 수 있습니다.',
        body: [h('p', { class: 'lead' }, head[0], h('small', null, head[1])),
          h('div', { style: 'margin-bottom:14px' }, seg),
          h('div', { class: 'stack' }, steps.map(stepCard)),
          U.sec('알아 둘 것'),
          h('section', { class: 'card' }, h('ul', { class: 'bullets' },
            h('li', null, local ? '지금은 이 기기 안에만 저장합니다. 다른 사람과 같이 쓰려면 설정 맨 아래 "파이어베이스 연결"에서 교회 파이어베이스에 연결해야 합니다.' : window.STORE_KIND === 'firebase' ? '교회 파이어베이스에 저장하고 있어, 같은 주소로 들어온 사람들과 이어집니다. 기도 시간 진행과 채팅은 서로에게 바로 전해집니다.' : '교회 구글 시트에 저장하고 있어, 같은 주소로 들어온 사람들과 이어집니다.'),
            h('li', null, '알람은 앱이 열려 있는 동안에만 옵니다. 앱을 닫았을 때 오는 휴대폰 알람은 아직 없습니다.'),
            h('li', null, '채팅은 앱 안에서, 통화는 디스코드에서 합니다. 방장이 방에 디스코드 주소를 넣어야 "통화하기" 단추가 나옵니다.'),
            h('li', null, '낭독은 녹음하거나 음성 파일로 올립니다. 낭독이 없는 기도 제목과 글만 있는 말씀은, 음성 안내를 켜 두면 기기가 읽어 드립니다.')))] });
    });
  });
})();
