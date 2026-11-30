/* 방장 화면: 방 만들기·고치기, 공지, 기도 신청함, 기도 시간 만들기(제목 → 낭독 → 시간) */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var drafts = {};
  function ownerOnly(room) { if (!room.isOwner) throw new Error('방장만 볼 수 있는 화면입니다'); return room; }
  function backTo(room) { return { href: '#/room/' + room.id, label: room.name }; }
  function who(q) { return (q.anonymous ? '이름 가림' : (q.authorName || '이름 가림')) + ' · ' + U.dayWord(q.createdAt); }

  // ---------- 방 만들기 / 고치기 ----------
  function roomForm(ctx, room) {
    var isNew = !room, st = { joinMode: room ? room.joinMode : 'code', acceptRequests: room ? room.acceptRequests : true };
    var name = h('input', { class: 'inp', type: 'text', maxlength: '24', value: room ? room.name : '', placeholder: '예: 새벽기도방', required: true });
    var intro = h('textarea', { class: 'inp', rows: '3', style: 'min-height:6rem', placeholder: '예: 매일 새벽 5시 30분, 교회와 성도를 위해 함께 기도합니다.' }); intro.value = room ? room.intro : '';
    var discord = h('input', { class: 'inp', type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: room ? room.discordUrl : '', placeholder: 'https://discord.gg/…' });
    var btn = h('button', { type: 'submit', class: 'btn' }, isNew ? '방 만들기' : '고친 내용 저장');
    function submit(ev) {
      ev.preventDefault(); btn.disabled = true;
      var data = { name: name.value, intro: intro.value, joinMode: st.joinMode, discordUrl: discord.value, acceptRequests: st.acceptRequests };
      (isNew ? Store.createRoom(data) : Store.updateRoom(room.id, data)).then(function (r) {
        U.toast(isNew ? r.name + ' 방을 만들었습니다. 초대 코드는 ' + r.inviteCode + ' 입니다' : '저장했습니다'); A.go('/room/' + r.id);
      }, function (e) { btn.disabled = false; U.oops(e); });
    }
    ctx.page({ back: room ? backTo(room) : { href: '#/settings', label: '설정으로' }, title: isNew ? '기도방 만들기' : '방 고치기',
      guide: (isNew ? '기도방 만들기 화면입니다. 만든 사람이 방장이 됩니다. ' : '방 고치기 화면입니다. ') + '방 이름과 소개를 적고, 들어오는 방법을 초대 코드와 누구나 가운데서 고르세요. 기도 신청을 받을지도 정할 수 있습니다. 통화 주소를 넣으면 기도 시간 화면에 통화하기 단추가 생깁니다. 다 적었으면 맨 아래 초록색 단추를 누르세요.' + (isNew ? ' 만들면 초대 코드가 나옵니다.' : ''),
      body: h('form', { class: 'fields', onsubmit: submit },
        h('p', { class: 'lead' }, isNew ? '만든 사람이 방장이 됩니다.' : '방의 내용을 고칩니다.', h('small', null, isNew ? '만들면 초대 코드가 나옵니다. 함께할 분들에게 알려 주세요.' : '초대 코드 ' + room.inviteCode)),
        U.field('방 이름', name), U.field('소개', intro),
        h('div', null, U.sec('들어오는 방법'), U.seg([{ value: 'code', label: '초대 코드' }, { value: 'open', label: '누구나' }], st.joinMode, function (v) { st.joinMode = v; }, '들어오는 방법')),
        U.group(U.sw('기도 신청 받기', st.acceptRequests, function (v) { st.acceptRequests = v; }, '끄면 이 방으로는 기도를 부탁할 수 없습니다')),
        U.field('통화 주소 (디스코드 초대 주소)', discord, '통화는 디스코드에서 합니다. 비워 두면 "통화하기" 단추가 나오지 않습니다. 채팅은 앱 안에서 합니다.'),
        btn) });
  }
  window.Views.roomForm = roomForm;
  A.route(/^\/room\/([^/]+)\/edit$/, function (ctx, id) { return Store.getRoom(id).then(function (r) { roomForm(ctx, ownerOnly(r)); }); });

  // ---------- 공지 ----------
  A.route(/^\/room\/([^/]+)\/notice$/, function (ctx, id) {
    return Promise.all([Store.getRoom(id), Store.listNotices(id)]).then(function (r) {
      var room = ownerOnly(r[0]), notices = r[1], edit = notices.filter(function (n) { return n.id === ctx.q.id; })[0] || null;
      var st = { pinned: edit ? edit.pinned : true, notify: true };
      var title = h('input', { class: 'inp', type: 'text', maxlength: '60', value: edit ? edit.title : '', placeholder: '예: 12월 첫 주 특별 새벽기도 안내' });
      var body = h('textarea', { class: 'inp', rows: '5', placeholder: '방에 알릴 내용을 적어 주세요.' }); body.value = edit ? edit.body : '';
      var btn = h('button', { type: 'submit', class: 'btn' }, edit ? '고친 공지 올리기' : '공지 올리기');
      function submit(ev) {
        ev.preventDefault(); btn.disabled = true;
        Store.saveNotice(room.id, { id: edit ? edit.id : undefined, title: title.value, body: body.value, pinned: st.pinned, notify: st.notify }).then(function () { U.toast('공지를 올렸습니다'); A.go('/room/' + room.id); }, function (e) { btn.disabled = false; U.oops(e); });
      }
      ctx.page({ back: backTo(room), title: edit ? '공지 고치기' : '공지 쓰기',
        guide: room.name + ' 방의 공지 쓰기 화면입니다. 제목과 내용을 적고 초록색 공지 올리기 단추를 누르세요. 방 맨 위에 고정하거나, 등록한 사람들의 알림 목록에 올릴 수 있습니다. 아래에는 지금까지 올린 공지 ' + notices.length + '개가 있고, 고치거나 지울 수 있습니다.',
        body: [h('form', { class: 'fields', onsubmit: submit },
          h('p', { class: 'lead' }, '방에 알릴 글을 올립니다.', h('small', null, '이 방을 등록한 사람에게만 보입니다.')),
          U.field('제목', title), U.field('내용', body),
          U.group(U.sw('방 맨 위에 고정', st.pinned, function (v) { st.pinned = v; }, '고정한 공지는 방마다 하나만 보입니다'), U.sw('등록한 사람에게 알리기', st.notify, function (v) { st.notify = v; }, '알림 목록에 올라갑니다')),
          btn, edit ? h('a', { class: 'btn line sm', href: '#/room/' + room.id + '/notice' }, '새 공지 쓰기') : null),
          U.sec('올린 공지 ' + notices.length + '개'),
          notices.length ? U.group(notices.map(function (n) {
            return h('div', { class: 'item' }, h('div', null, h('b', null, n.title), h('small', null, U.md(n.createdAt) + ' · ' + n.authorName + (n.pinned ? ' · 맨 위 고정' : ''))),
              h('div', { class: 'minis' }, h('a', { class: 'mini', href: '#/room/' + room.id + '/notice?id=' + n.id }, '고치기'),
                h('button', { type: 'button', class: 'mini warn', onclick: function () { U.ask('"' + n.title + '" 공지를 지울까요?', '지우기', true).then(function (ok) { if (ok) Store.deleteNotice(n.id).then(function () { U.toast('공지를 지웠습니다'); A.render(); }, U.oops); }); } }, '지우기')));
          })) : h('p', { class: 'empty' }, '아직 올린 공지가 없습니다.')] });
    });
  });

  // ---------- 기도 신청함 ----------
  A.route(/^\/room\/([^/]+)\/inbox$/, function (ctx, id) {
    return Promise.all([Store.getRoom(id), Store.listInbox(id), Store.listSessions({ roomId: id })]).then(function (r) {
      var room = ownerOnly(r[0]), inbox = r[1], sessions = r[2].filter(function (s) { return s.status === 'scheduled'; });
      var picked = [], target = sessions.length ? sessions[0].id : 'new';
      var btn = h('button', { type: 'button', class: 'btn', onclick: function () { if (picked.length) A.go('/room/' + room.id + '/plan/' + target + '?req=' + picked.join(',')); } });
      function label() { btn.textContent = picked.length ? '고른 ' + picked.length + '건으로 기도 제목 만들기' : '신청을 골라 주세요'; btn.disabled = !picked.length; }
      label();
      var waiting = [], done = [];
      inbox.forEach(function (q) {
        var t = q.targets.filter(function (x) { return x.roomId === room.id; })[0] || {}, can = q.kind === 'text' && t.status === 'received';
        if (q.kind === 'youtube') { done.push(h('div', { class: 'item' }, h('div', null, h('b', null, q.text || '유튜브 영상 기도'), h('small', null, who(q) + ' · 유튜브 영상 · 방에 바로 올라감')),
          U.safeUrl(q.youtubeUrl) ? h('div', { class: 'minis' }, h('a', { class: 'mini on', href: U.safeUrl(q.youtubeUrl), target: '_blank', rel: 'noopener' }, '유튜브에서 보기')) : null)); return; }
        if (!can) { done.push(h('div', { class: 'item' }, h('p', null, q.text), h('small', null, who(q) + ' · ' + (t.status === 'prayed' ? t.people + '명이 함께 기도함' : '기도 제목에 담김')))); return; }
        var b = h('button', { type: 'button', class: 'row top', 'aria-pressed': 'false', onclick: function () {
          var i = picked.indexOf(q.id); if (i >= 0) picked.splice(i, 1); else picked.push(q.id);
          b.setAttribute('aria-pressed', i < 0 ? 'true' : 'false'); label();
        } }, h('span', { class: 'ck', 'aria-hidden': 'true' }, U.icon('check')), h('span', { class: 'main' }, h('p', { style: 'margin:0' }, q.text), h('small', null, who(q))));
        waiting.push(b);
      });
      ctx.page({ back: backTo(room), title: '기도 신청함',
        guide: room.name + ' 방의 기도 신청함입니다. 기다리는 신청이 ' + waiting.length + '건 있습니다. 함께 묶을 신청을 눌러 고른 뒤, 어느 기도 시간에 담을지 고르고, 초록색 기도 제목 만들기 단추를 누르세요. 신청 없이 직접 쓰려면 맨 아래 단추를 누르세요.',
        body: [h('p', { class: 'lead' }, '이 방으로 들어온 기도 신청입니다.', h('small', null, '여러 건을 골라 기도 제목 하나로 묶을 수 있습니다.')),
          U.sec('기다리는 신청 ' + waiting.length + '건'),
          waiting.length ? U.group(waiting) : h('p', { class: 'empty' }, '기다리는 신청이 없습니다.'),
          h('div', { class: 'fields', style: 'margin-top:14px' },
            U.field('어느 기도 시간에 담을까요', U.select(sessions.map(function (s) { return { value: s.id, label: U.when(s.startAt) + ' · 기도 제목 ' + s.topics.length + '개' }; }).concat([{ value: 'new', label: '새 기도 시간 만들기' }]), target, function (v) { target = v; })),
            btn,
            h('button', { type: 'button', class: 'btn line', onclick: function () { A.go('/room/' + room.id + '/plan/' + target + '?write=1'); } }, '신청 없이 직접 쓰기')),
          done.length ? [U.sec('이미 담았거나 올라간 것 ' + done.length + '건'), h('details', { class: 'fold' }, h('summary', null, '지난 신청 보기'), done)] : null] });
    });
  });

  // ---------- 기도 시간 만들기: 제목 → 낭독 → 시간 ----------
  A.route(/^\/room\/([^/]+)\/plan\/([^/]+)$/, function (ctx, roomId, sid) {
    var key = roomId + '/' + sid, room, church, inbox, draft, step = Number(ctx.q.step) || 1, editing = null, recs = [], pg = null;
    var body = h('div', { class: 'fields' }), headBox = h('div');
    var STEP = [['1. 기도 제목을 씁니다.', '신청 글을 다듬어 읽을 내용으로 만듭니다. 여러 제목의 순서도 여기서 정합니다.'],
      ['2. 낭독을 올립니다.', '기도 제목마다 읽을 내용을 보면서 녹음합니다. 없어도 됩니다.'],
      ['3. 기도할 시간을 정합니다.', '올리면 등록한 사람 모두의 홈 화면에 나오고 알람이 맞춰집니다.']];
    ctx.onLeave(function () { recs.forEach(function (r) { r.destroy(); }); });
    return Promise.all([Store.getRoom(roomId), Store.getChurch(), Store.listInbox(roomId), sid === 'new' ? null : Store.getSession(sid)]).then(function (r) {
      room = ownerOnly(r[0]); church = r[1]; inbox = r[2];
      var s = r[3];
      if (s && s.status === 'ended') throw new Error('이미 마친 기도 시간은 고칠 수 없습니다');
      draft = sid === 'new' ? drafts[key] : null;   // 새로 만드는 중인 것만 기억해 둔다. 있던 것은 고칠 때마다 바로 저장한다
      if (!draft) {
        if (s) draft = { id: s.id, startAt: s.startAt, repeatDays: s.repeatDays.slice(), alarmBeforeMin: s.alarmBeforeMin, topics: s.topics.map(function (t) { return { id: t.id, title: t.title, body: t.body, requestIds: t.requestIds.slice(), reading: t.reading }; }) };
        else { var d = new Date(Date.now() + 86400000); d.setHours(5, 30, 0, 0); draft = { startAt: U.iso(d), repeatDays: [], alarmBeforeMin: 10, topics: [] }; }
        if (sid === 'new') drafts[key] = draft;
      }
      if (ctx.q.req) {
        var ids = ctx.q.req.split(',').filter(function (x) { return inbox.some(function (q) { return q.id === x; }) && !draft.topics.some(function (t) { return t.requestIds.indexOf(x) >= 0; }); });
        if (ids.length) editing = { idx: -1, title: '', body: ids.map(function (x) { return inbox.filter(function (q) { return q.id === x; })[0].text; }).join('\n\n'), requestIds: ids };
        step = 1;
      } else if (ctx.q.write) { editing = { idx: -1, title: '', body: '', requestIds: [] }; step = 1; }
      draw();
      pg = ctx.page({ back: backTo(room), title: draft.id ? '기도 시간 고치기' : '기도 시간 만들기', body: [headBox, body], guide: function () {
        var s0 = '기도 시간 만들기 화면입니다. 세 걸음 가운데 ' + step + '번째입니다. ';
        if (step === 1) return s0 + '기도 제목을 씁니다. 지금 담긴 제목은 ' + draft.topics.length + '개입니다. 기도 제목 직접 쓰기를 누르거나 신청함에서 골라 오세요. 제목마다 위로, 아래로 단추로 순서를 바꿀 수 있습니다. 다 담았으면 초록색 단추를 눌러 다음 걸음으로 가세요.';
        if (step === 2) return s0 + '기도 제목마다 낭독을 녹음하거나 음성 파일을 올립니다. 낭독은 없어도 됩니다. 없으면 글을 보여 주고, 음성 안내를 켠 분에게는 기기가 읽어 드립니다. 다 했으면 초록색 단추를 눌러 다음 걸음으로 가세요.';
        return s0 + '함께 기도할 날과 시간을 정합니다. 되풀이할 요일과 알람 보내는 때도 고를 수 있습니다. 초록색 단추를 누르면 등록한 사람 모두의 홈 화면에 올라갑니다.';
      } });
    });

    function themesFor() { var k = U.periodKeys(draft.startAt); return ['year', 'month', 'week'].map(function (u) { return church.themes.filter(function (t) { return t.unit === u && t.periodKey === k[u]; })[0]; }).filter(Boolean); }
    function persist(quiet) {
      if (!draft.id) return Promise.resolve();
      return Store.saveSession(room.id, draft).then(function (s) { draft.topics.forEach(function (t, i) { t.id = s.topics[i].id; }); if (!quiet) U.toast('저장했습니다'); }, function (e) { U.oops(e); throw e; });
    }
    function goStep(n) { if (n > 1 && !draft.topics.length) { U.toast('기도 제목을 하나 이상 담아 주세요'); return false; } editing = null; step = n; draw(); if (pg && pg.scroll) pg.scroll.scrollTop = 0; return true; }
    function draw() {
      recs.forEach(function (r) { r.destroy(); }); recs = [];
      U.clear(headBox);
      var seg = U.seg([{ value: 1, label: '1 제목' }, { value: 2, label: '2 낭독' }, { value: 3, label: '3 시간' }], step, function (v) { if (!goStep(v)) seg.set(step); }, '걸음');
      U.add(headBox, [h('p', { class: 'lead' }, STEP[step - 1][0], h('small', null, STEP[step - 1][1])), h('div', { style: 'margin-bottom:14px' }, seg)]);
      U.clear(body);
      if (step === 1) stepTopics(); else if (step === 2) stepRead(); else stepTime();
    }

    // 1. 제목
    function stepTopics() {
      var th = themesFor();
      var rows = [h('div', { class: 'item' }, h('div', null, h('small', null, '맨 앞 고정 · 교회가 함께 드리는 기도'), h('b', null, th.length ? th.map(function (t) { return t.title; }).join(' / ') : '이 날짜에 해당하는 교회 기도 주제가 없습니다')))];
      draft.topics.forEach(function (t, i) {
        function move(d) { var j = i + d; if (j < 0 || j >= draft.topics.length) return; draft.topics.splice(j, 0, draft.topics.splice(i, 1)[0]); persist(true).catch(function () {}); draw(); }
        rows.push(h('div', { class: 'item' }, h('div', null, h('small', null, (i + 1) + '번째 기도 제목' + (t.requestIds.length ? ' · 신청 ' + t.requestIds.length + '건 연결됨' : '') + (t.reading ? ' · 낭독 있음' : '')), h('b', null, t.title)),
          h('div', { class: 'minis' },
            h('button', { type: 'button', class: 'mini', disabled: i === 0, onclick: function () { move(-1); } }, '위로'),
            h('button', { type: 'button', class: 'mini', disabled: i === draft.topics.length - 1, onclick: function () { move(1); } }, '아래로'),
            h('button', { type: 'button', class: 'mini on', onclick: function () { editing = { idx: i, title: t.title, body: t.body, requestIds: t.requestIds.slice() }; draw(); } }, '고치기'),
            h('button', { type: 'button', class: 'mini warn', onclick: function () { U.ask('"' + t.title + '" 제목을 순서에서 뺄까요?', '빼기', true, t.requestIds.length ? '연결된 신청은 신청함으로 돌아갑니다.' : '').then(function (ok) { if (!ok) return; draft.topics.splice(i, 1); persist(true).catch(function () {}); draw(); }); } }, '빼기'))));
      });
      U.add(body, h('div', null, U.sec('기도 순서 · 기도 제목 ' + draft.topics.length + '개'), U.group(rows)));
      if (editing) {
        var title = h('input', { class: 'inp', type: 'text', maxlength: '40', value: editing.title, placeholder: '예: 김○○ 집사님의 수술과 회복을 위해' });
        var text = h('textarea', { class: 'inp', rows: '6', placeholder: '함께 읽을 내용을 적어 주세요.' }); text.value = editing.body;
        var linked = editing.requestIds.map(function (id) { return inbox.filter(function (q) { return q.id === id; })[0]; }).filter(Boolean);
        var form = h('form', { class: 'card fields acc', onsubmit: function (ev) {
          ev.preventDefault();
          if (!title.value.trim()) { U.toast('제목을 적어 주세요'); title.focus(); return; }
          var old = editing.idx >= 0 ? draft.topics[editing.idx] : null;
          var t = { id: old ? old.id : undefined, title: title.value.trim(), body: text.value.trim(), requestIds: editing.requestIds, reading: old ? old.reading : null };
          if (old) draft.topics[editing.idx] = t; else draft.topics.push(t);
          editing = null; persist(true).catch(function () {}); draw();
        } },
          h('h2', null, editing.idx >= 0 ? '기도 제목 고치기' : '새 기도 제목'),
          U.field('제목', title), U.field('읽을 내용', text),
          linked.length ? h('div', null, U.sec('연결된 신청 ' + linked.length + '건'), U.group(linked.map(function (q) { return h('div', { class: 'item' }, h('p', null, q.text), h('small', null, who(q))); })),
            h('p', { class: 'note', style: 'margin-top:8px' }, '읽을 내용에 실명을 넣을지는 글을 다듬으며 정해 주세요. 이름을 가린 신청은 누구의 것인지 알 수 없습니다.')) : null,
          h('button', { type: 'submit', class: 'btn' }, editing.idx >= 0 ? '고친 내용 담기' : '순서에 담기'),
          h('button', { type: 'button', class: 'btn line sm', onclick: function () { editing = null; draw(); } }, '그만두기'));
        body.appendChild(form);
        setTimeout(function () { try { title.focus(); form.scrollIntoView({ block: 'nearest' }); } catch (e) {} }, 50);
      } else {
        body.appendChild(h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn tonal sm', onclick: function () { editing = { idx: -1, title: '', body: '', requestIds: [] }; draw(); } }, '기도 제목 직접 쓰기'), h('a', { class: 'btn line sm', href: '#/room/' + room.id + '/inbox' }, '신청함에서 고르기')));
        body.appendChild(h('button', { type: 'button', class: 'btn', onclick: function () { goStep(2); } }, '다음: 낭독 올리기'));
      }
    }
    // 2. 낭독
    function stepRead() {
      draft.topics.forEach(function (t, i) {
        var tag = h('p', { class: 'kind' }, (i + 1) + '번째 기도 제목 · ' + (t.reading ? '낭독 ' + U.durText(t.reading.durationSec) : '낭독 없음'));
        var rec = U.recorder({ reading: t.reading, onChange: function (r) { t.reading = r; persist(true).catch(function () {}); tag.textContent = (i + 1) + '번째 기도 제목 · ' + (r ? '낭독 ' + U.durText(r.durationSec) : '낭독 없음'); } });
        recs.push(rec);
        body.appendChild(h('section', { class: 'card stack' }, tag, h('h2', null, t.title),
          t.body ? h('p', { class: 'read' }, t.body) : h('p', { class: 'note' }, '읽을 내용이 없습니다. 제목만 읽거나 1번 걸음에서 내용을 적어 주세요.'),
          rec));
      });
      body.appendChild(h('p', { class: 'note box' }, '교회 기도 주제의 낭독은 목사님이 올립니다. 낭독이 없는 제목은 글을 읽을 만큼(8초에서 1분) 보여 주고 넘어가며, 음성 안내를 켠 분에게는 기기가 읽어 드립니다.'));
      body.appendChild(h('button', { type: 'button', class: 'btn', onclick: function () { goStep(3); } }, '다음: 기도할 시간 정하기'));
    }
    // 3. 시간
    function stepTime() {
      var d = new Date(draft.startAt);
      var date = h('input', { class: 'inp', type: 'date', value: U.ymd(d), min: U.ymd(new Date(Date.now() - 86400000)) }), time = h('input', { class: 'inp', type: 'time', value: U.hm(d), step: '60' });
      var sum = h('p', { class: 'note box' });
      function read() { var x = new Date(date.value + 'T' + (time.value || '00:00') + ':00'); if (!isNaN(x.getTime())) draft.startAt = U.iso(x); summary(); }
      function summary() {
        var all = themesFor().concat(draft.topics);
        sum.textContent = U.longDay(draft.startAt) + ' ' + U.clock(draft.startAt) + '에 엽니다. 교회 기도 주제 ' + themesFor().length + '개와 기도 제목 ' + draft.topics.length + '개, 모두 읽는 데 ' + U.durText(U.readSec(all)) + '쯤 걸립니다.' + (draft.repeatDays.length ? ' ' + U.daysText(draft.repeatDays) + ' 같은 시간에 되풀이합니다.' : '');
      }
      date.addEventListener('change', read); time.addEventListener('change', read); summary();
      var btn = h('button', { type: 'button', class: 'btn', onclick: function () {
        read(); btn.disabled = true;
        Store.saveSession(room.id, draft).then(function (s) { delete drafts[key]; U.toast(U.when(s.startAt) + ' 기도 시간을 올렸습니다'); if (window.Alarms) Alarms.check(); A.go('/room/' + room.id); }, function (e) { btn.disabled = false; U.oops(e); });
      } }, draft.id ? '이 시간으로 저장하기' : '이 시간으로 올리기');
      U.add(body, [
        U.field('함께 기도할 날', date), U.field('시간', time),
        h('div', null, U.sec('되풀이할 요일 (고르지 않으면 한 번만)'), U.dayPick(draft.repeatDays, function (v) { draft.repeatDays = v; summary(); })),
        U.field('알람 보내는 때', U.select(U.ALARM_OPTS, draft.alarmBeforeMin, function (v) { draft.alarmBeforeMin = Number(v); }), '사람마다 방에서 따로 정하지 않았을 때 쓰는 기본값입니다.'),
        sum, btn]);
    }
  });
})();
