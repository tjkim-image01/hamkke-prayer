/* 운영자(방장) 화면: 방 만들기·고치기, 공지, 기도 신청함, 기도 시간 만들기(제목 → 낭독 → 시간) */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var drafts = {};
  function head(room, eyebrow, a, b, sub) {
    return h('div', { class: 'page-head' },
      h('a', { class: 'back', href: '#/room/' + room.id }, '‹ ' + room.name),
      h('p', { class: 'eyebrow rise' }, eyebrow),
      h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, a), h('em', { class: 'rise d2', style: 'display:block' }, b)),
      sub ? h('p', { class: 'sub rise d3' }, sub) : null);
  }
  function ownerOnly(room) { if (!room.isOwner) throw new Error('방장만 볼 수 있는 화면입니다'); return room; }

  // ---------- 방 만들기 / 고치기 ----------
  function roomForm(ctx, room) {
    var isNew = !room, st = { joinMode: room ? room.joinMode : 'code', acceptRequests: room ? room.acceptRequests : true };
    ctx.hud({ sec: 2, name: isNew ? '기도방 만들기' : '방 고치기', room: room ? room.name : null });
    var name = h('input', { class: 'inp', type: 'text', maxlength: '24', value: room ? room.name : '', placeholder: '예: 새벽기도방', required: true });
    var intro = h('textarea', { class: 'inp', rows: '3', style: 'min-height:96px', placeholder: '예: 매일 새벽 5시 30분, 교회와 성도를 위해 함께 기도합니다.' }); intro.value = room ? room.intro : '';
    var discord = h('input', { class: 'inp', type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: room ? room.discordUrl : '', placeholder: 'https://discord.gg/…' });
    var btn = h('button', { type: 'submit', class: 'btn glow' }, isNew ? '방 만들기' : '고친 내용 저장');
    function submit(ev) {
      ev.preventDefault(); btn.disabled = true;
      var data = { name: name.value, intro: intro.value, joinMode: st.joinMode, discordUrl: discord.value, acceptRequests: st.acceptRequests };
      (isNew ? Store.createRoom(data) : Store.updateRoom(room.id, data)).then(function (r) {
        U.toast(isNew ? r.name + '을(를) 만들었습니다. 초대 코드는 ' + r.inviteCode + ' 입니다' : '저장했습니다'); A.go('/room/' + r.id);
      }, function (e) { btn.disabled = false; U.oops(e); });
    }
    ctx.show(h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('a', { class: 'back', href: room ? '#/room/' + room.id : '#/rooms' }, room ? '‹ ' + room.name : '‹ 기도방'),
        h('p', { class: 'eyebrow rise' }, '운영 ■ ' + (isNew ? '새 방' : '방장')),
        h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, '기도방'), h('em', { class: 'rise d2', style: 'display:block' }, isNew ? '만들기.' : '고치기.')),
        h('p', { class: 'sub rise d3' }, isNew ? '만든 사람이 방장이 됩니다. 만들면 초대 코드가 나옵니다.' : '초대 코드 ' + room.inviteCode)),
      h('form', { class: 'page-body stag', onsubmit: submit },
        U.field('방 이름', name), U.field('소개', intro),
        h('div', { class: 'f' }, h('span', { class: 'lbl' }, '들어오는 방법'), U.seg([{ value: 'code', label: '초대 코드' }, { value: 'open', label: '누구나' }], st.joinMode, function (v) { st.joinMode = v; }, '들어오는 방법')),
        h('div', { class: 'panel' }, U.sw('기도 신청 받기', st.acceptRequests, function (v) { st.acceptRequests = v; }, '끄면 이 방으로는 기도를 부탁할 수 없습니다')),
        U.field('디스코드 초대 주소', discord, '통화와 채팅은 디스코드에서 합니다. 비워 두면 디스코드 단추가 나오지 않습니다.'),
        h('div', { class: 'acts' }, btn))));
  }
  window.Views.roomForm = roomForm;
  A.route(/^\/room\/([^/]+)\/edit$/, function (ctx, id) { return Store.getRoom(id).then(function (r) { roomForm(ctx, ownerOnly(r)); }); });

  // ---------- 공지 ----------
  A.route(/^\/room\/([^/]+)\/notice$/, function (ctx, id) {
    return Promise.all([Store.getRoom(id), Store.listNotices(id)]).then(function (r) {
      var room = ownerOnly(r[0]), notices = r[1], edit = notices.filter(function (n) { return n.id === ctx.q.id; })[0] || null;
      ctx.hud({ sec: 2, name: '공지 쓰기', room: room.name });
      var st = { pinned: edit ? edit.pinned : true, notify: true };
      var title = h('input', { class: 'inp', type: 'text', maxlength: '60', value: edit ? edit.title : '', placeholder: '예: 12월 첫 주 특별 새벽기도 안내' });
      var body = h('textarea', { class: 'inp', rows: '5', placeholder: '방에 알릴 내용을 적어 주세요.' }); body.value = edit ? edit.body : '';
      var btn = h('button', { type: 'submit', class: 'btn glow' }, edit ? '고친 공지 올리기' : '공지 올리기');
      function submit(ev) {
        ev.preventDefault(); btn.disabled = true;
        Store.saveNotice(room.id, { id: edit ? edit.id : undefined, title: title.value, body: body.value, pinned: st.pinned, notify: st.notify }).then(function () { U.toast('공지를 올렸습니다'); A.go('/room/' + room.id); }, function (e) { btn.disabled = false; U.oops(e); });
      }
      ctx.show(h('div', { class: 'page' },
        head(room, room.name + ' ■ 방장', '공지 사항', edit ? '고치기.' : '쓰기.', '기도 제목과 달리 낭독과 시간 예약이 없는 글입니다. 이 방을 등록한 사람에게만 보입니다.'),
        h('div', { class: 'page-body stag' },
          h('form', { style: 'display:flex;flex-direction:column;gap:14px', onsubmit: submit },
            U.field('제목', title), U.field('내용', body),
            h('div', { class: 'panel' }, U.sw('방 맨 위에 고정', st.pinned, function (v) { st.pinned = v; }, '고정한 공지는 방마다 하나만 보입니다'), U.sw('등록한 사용자에게 알림 보내기', st.notify, function (v) { st.notify = v; }, '알림 목록에 올라갑니다')),
            h('div', { class: 'acts' }, btn, edit ? h('a', { class: 'btn line', href: '#/room/' + room.id + '/notice' }, '새로 쓰기') : null)),
          h('p', { class: 'h-sec' }, '올린 공지 ', U.two(notices.length)),
          notices.length ? h('div', { class: 'rows' }, notices.map(function (n) {
            return h('div', { class: 'row', style: 'flex-wrap:wrap' }, h('span', { class: 'grow', style: 'min-width:160px' }, h('b', null, n.title), h('small', null, U.md(n.createdAt) + ' · ' + n.authorName)),
              n.pinned ? h('span', { class: 'tagc now' }, '고정') : null,
              h('a', { class: 'ghost', href: '#/room/' + room.id + '/notice?id=' + n.id }, '고치기'),
              h('button', { type: 'button', class: 'ghost', onclick: function () { U.ask('"' + n.title + '" 공지를 지울까요?', '지우기', true).then(function (ok) { if (ok) Store.deleteNotice(n.id).then(function () { U.toast('공지를 지웠습니다'); A.render(); }, U.oops); }); } }, '지우기'));
          })) : h('p', { class: 'empty' }, '아직 올린 공지가 없습니다.'))));
    });
  });

  // ---------- 기도 신청함 ----------
  A.route(/^\/room\/([^/]+)\/inbox$/, function (ctx, id) {
    return Promise.all([Store.getRoom(id), Store.listInbox(id), Store.listSessions({ roomId: id })]).then(function (r) {
      var room = ownerOnly(r[0]), inbox = r[1], sessions = r[2].filter(function (s) { return s.status === 'scheduled'; });
      ctx.hud({ sec: 2, name: '기도 신청함', room: room.name });
      var picked = [], target = sessions.length ? sessions[0].id : 'new';
      var btn = h('button', { type: 'button', class: 'btn glow wide', onclick: function () { if (picked.length) A.go('/room/' + room.id + '/plan/' + target + '?req=' + picked.join(',')); } });
      function label() { btn.textContent = picked.length ? '고른 ' + picked.length + '건으로 기도 제목 만들기' : '신청을 골라 주세요'; btn.disabled = !picked.length; }
      label();
      var waiting = 0;
      var rows = inbox.map(function (q) {
        var t = q.targets.filter(function (x) { return x.roomId === room.id; })[0] || {}, can = q.kind === 'text' && t.status === 'received';
        if (can) waiting++;
        var who = (q.anonymous ? '이름 가림' : (q.authorName || '이름 가림')) + ' · ' + U.md(q.createdAt);
        if (q.kind === 'youtube') return h('div', { class: 'row' }, h('span', { class: 'sq c-coral' }, '영'), h('span', { class: 'grow' }, h('b', null, q.text || '유튜브 영상 기도'), h('small', null, who + ' · 유튜브 · 방에 바로 올라감')),
          U.safeUrl(q.youtubeUrl) ? h('a', { class: 'ghost', href: U.safeUrl(q.youtubeUrl), target: '_blank', rel: 'noopener' }, '열기') : null);
        if (!can) return h('div', { class: 'row', style: 'opacity:.7' }, h('span', { class: 'grow' }, h('b', { style: 'font-weight:500' }, q.text), h('small', null, who)), h('span', { class: 'tagc' + (t.status === 'prayed' ? ' ink' : ' now') }, t.status === 'prayed' ? '기도함 · ' + t.people + '명' : '기도 제목에 담김'));
        var b = h('button', { type: 'button', class: 'row', 'aria-pressed': 'false', onclick: function () {
          var i = picked.indexOf(q.id); if (i >= 0) picked.splice(i, 1); else picked.push(q.id);
          b.classList.toggle('sel', i < 0); b.setAttribute('aria-pressed', i < 0 ? 'true' : 'false'); label();
        } }, h('span', { class: 'ck' }), h('span', { class: 'grow' }, h('b', { style: 'font-weight:500' }, q.text), h('small', null, who)));
        return b;
      });
      ctx.show(h('div', { class: 'page' },
        head(room, room.name + ' ■ 기다리는 신청 ' + U.two(waiting), '기도', '신청함.', '이 방으로 들어온 신청이 모입니다. 여러 건을 골라 기도 제목 하나로 묶습니다.'),
        h('div', { class: 'page-body stag' },
          rows.length ? h('div', { class: 'rows' }, rows) : h('p', { class: 'empty' }, '아직 들어온 신청이 없습니다.'),
          h('div', { class: 'panel' },
            U.field('어느 기도 시간에 담을까요', U.select(sessions.map(function (s) { return { value: s.id, label: U.when(s.startAt) + ' · 기도 제목 ' + s.topics.length + '개' }; }).concat([{ value: 'new', label: '새 기도 시간 만들기' }]), target, function (v) { target = v; })),
            btn,
            h('a', { class: 'btn line wide', href: '#/room/' + room.id + '/plan/' + target, onclick: function (ev) { ev.preventDefault(); A.go('/room/' + room.id + '/plan/' + target + '?write=1'); } }, '신청 없이 직접 쓰기')))));
    });
  });

  // ---------- 기도 시간 만들기: 제목 → 낭독 → 시간 ----------
  A.route(/^\/room\/([^/]+)\/plan\/([^/]+)$/, function (ctx, roomId, sid) {
    var key = roomId + '/' + sid, room, church, inbox, draft, step = Number(ctx.q.step) || 1, editing = null, recs = [];
    var body = h('div', { class: 'page-body' }), headBox = h('div', { class: 'page-head' });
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
      ctx.hud({ sec: 2, name: '기도 시간 만들기', room: room.name });
      ctx.show(h('div', { class: 'page' }, headBox, body));
      draw();
    });

    function themesFor() { var k = U.periodKeys(draft.startAt); return ['year', 'month', 'week'].map(function (u) { return church.themes.filter(function (t) { return t.unit === u && t.periodKey === k[u]; })[0]; }).filter(Boolean); }
    function persist(quiet) {
      if (!draft.id) return Promise.resolve();
      return Store.saveSession(room.id, draft).then(function (s) { draft.topics.forEach(function (t, i) { t.id = s.topics[i].id; }); if (!quiet) U.toast('저장했습니다'); }, function (e) { U.oops(e); throw e; });
    }
    function goStep(n) { if (n > 1 && !draft.topics.length) { U.toast('기도 제목을 하나 이상 담아 주세요'); return; } editing = null; step = n; draw(); ctx.scene.scrollTop = 0; }
    function draw() {
      recs.forEach(function (r) { r.destroy(); }); recs = [];
      var T = [['기도 제목', '쓰기.', '신청 글을 다듬어 읽을 내용으로 만듭니다. 여러 제목의 순서도 여기서 정합니다.'], ['낭독', '등록.', '기도 제목마다 읽을 내용을 보면서 녹음합니다. 올리기 전에 미리 들어 볼 수 있습니다.'], ['기도 시간', '등록.', '시간을 정하면 등록한 사용자 모두의 목록에 올라가고 알람이 맞춰집니다.']][step - 1];
      U.clear(headBox);
      U.add(headBox, [h('a', { class: 'back', href: '#/room/' + room.id }, '‹ ' + room.name),
        h('p', { class: 'eyebrow' }, room.name + ' ■ ' + (draft.id ? U.when(draft.startAt) : '새 기도 시간') + ' ■ ' + step + '/3'),
        h('h1', { class: 'title' }, h('span', { style: 'display:block' }, T[0]), h('em', { style: 'display:block' }, T[1])),
        h('p', { class: 'sub' }, T[2]),
        U.seg([{ value: 1, label: '1 제목' }, { value: 2, label: '2 낭독' }, { value: 3, label: '3 시간' }], step, function (v) { goStep(v); if (step !== v) draw(); }, '걸음')]);
      U.clear(body);
      if (step === 1) stepTopics(); else if (step === 2) stepRead(); else stepTime();
    }

    // 1. 제목
    function stepTopics() {
      var th = themesFor();
      var order = h('ol', { class: 'order' });
      order.appendChild(h('li', { class: 'fixed' }, h('span', { class: 'n' }, '교회'), h('b', null, th.length ? '교회 기도 주제 ' + th.length + '개 · ' + th.map(function (t) { return t.title; }).join(' / ') : '이 날짜에 해당하는 교회 기도 주제가 없습니다'), h('span', { class: 'tagc' }, '맨 앞 고정')));
      draft.topics.forEach(function (t, i) {
        function move(d) { var j = i + d; if (j < 0 || j >= draft.topics.length) return; draft.topics.splice(j, 0, draft.topics.splice(i, 1)[0]); persist(true).catch(function () {}); draw(); }
        order.appendChild(h('li', { style: 'flex-wrap:wrap' }, h('span', { class: 'n', style: 'min-width:28px' }, U.two(i + 1)), h('b', { style: 'min-width:140px' }, t.title, t.requestIds.length ? h('small', { class: 'dim', style: 'display:block;font-weight:500;font-size:13px' }, '신청 ' + t.requestIds.length + '건 연결됨') : null),
          h('button', { type: 'button', class: 'icon-b', 'aria-label': '위로', disabled: i === 0, onclick: function () { move(-1); } }, '↑'),
          h('button', { type: 'button', class: 'icon-b', 'aria-label': '아래로', disabled: i === draft.topics.length - 1, onclick: function () { move(1); } }, '↓'),
          h('button', { type: 'button', class: 'ghost', onclick: function () { editing = { idx: i, title: t.title, body: t.body, requestIds: t.requestIds.slice() }; draw(); } }, '고치기'),
          h('button', { type: 'button', class: 'ghost', onclick: function () { U.ask('"' + t.title + '"을(를) 순서에서 뺄까요?' + (t.requestIds.length ? ' 연결된 신청은 신청함으로 돌아갑니다.' : ''), '빼기', true).then(function (ok) { if (!ok) return; draft.topics.splice(i, 1); persist(true).catch(function () {}); draw(); }); } }, '빼기')));
      });
      U.add(body, [h('p', { class: 'h-sec' }, '오늘의 순서', h('span', null, '기도 제목 ' + U.two(draft.topics.length))), order]);
      if (editing) {
        var title = h('input', { class: 'inp', type: 'text', maxlength: '40', value: editing.title, placeholder: '예: 김○○ 집사님의 수술과 회복을 위해' });
        var text = h('textarea', { class: 'inp', rows: '6', placeholder: '낭독할 내용을 적어 주세요.' }); text.value = editing.body;
        var linked = editing.requestIds.map(function (id) { return inbox.filter(function (q) { return q.id === id; })[0]; }).filter(Boolean);
        body.appendChild(h('form', { class: 'panel', onsubmit: function (ev) {
          ev.preventDefault();
          if (!title.value.trim()) { U.toast('제목을 적어 주세요'); title.focus(); return; }
          var old = editing.idx >= 0 ? draft.topics[editing.idx] : null;
          var t = { id: old ? old.id : undefined, title: title.value.trim(), body: text.value.trim(), requestIds: editing.requestIds, reading: old ? old.reading : null };
          if (old) draft.topics[editing.idx] = t; else draft.topics.push(t);
          editing = null; persist(true).catch(function () {}); draw();
        } },
          h('h3', { style: 'font-weight:900;font-size:20px' }, editing.idx >= 0 ? '기도 제목 고치기' : '새 기도 제목'),
          U.field('제목', title), U.field('읽을 내용', text),
          linked.length ? h('div', { class: 'f' }, h('span', { class: 'lbl' }, '신청 ' + linked.length + '건 연결됨'), h('div', { class: 'rows' }, linked.map(function (q) { return h('div', { class: 'row' }, h('span', { class: 'grow' }, h('small', { style: 'color:var(--ink);font-size:14px' }, q.text), h('small', null, (q.anonymous ? '이름 가림' : (q.authorName || '이름 가림')) + ' · ' + U.md(q.createdAt)))); })),
            h('p', { class: 'note' }, '낭독에 실명을 넣을지는 글을 다듬으며 정해 주세요. 이름을 가린 신청은 누구의 것인지 알 수 없습니다.')) : null,
          h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn' }, editing.idx >= 0 ? '고친 내용 담기' : '순서에 담기'), h('button', { type: 'button', class: 'btn line', onclick: function () { editing = null; draw(); } }, '그만두기'))));
        setTimeout(function () { try { title.focus(); } catch (e) {} }, 50);
      } else {
        body.appendChild(h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn line', onclick: function () { editing = { idx: -1, title: '', body: '', requestIds: [] }; draw(); } }, '기도 제목 직접 쓰기'), h('a', { class: 'btn line', href: '#/room/' + room.id + '/inbox' }, '신청함에서 고르기')));
        body.appendChild(h('button', { type: 'button', class: 'btn glow wide', onclick: function () { goStep(2); } }, '저장하고 낭독 등록으로'));
      }
    }
    // 2. 낭독
    function stepRead() {
      draft.topics.forEach(function (t, i) {
        var rec = U.recorder({ reading: t.reading, tts: true, onChange: function (r) { t.reading = r; persist(true).catch(function () {}); tag.textContent = r ? '녹음 ' + U.mmss(r.durationSec) : '아직 없음'; tag.className = 'tagc' + (r ? ' now' : ''); } });
        recs.push(rec);
        var tag = h('span', { class: 'tagc' + (t.reading ? ' now' : '') }, t.reading ? '녹음 ' + U.mmss(t.reading.durationSec) : '아직 없음');
        body.appendChild(h('section', { class: 'panel' },
          h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:flex-start' }, h('h3', { style: 'font-weight:900;font-size:20px;line-height:1.3' }, (i + 1) + '. ' + t.title), tag),
          t.body ? h('p', { style: 'font-size:17px;line-height:1.75' }, t.body) : h('p', { class: 'note' }, '읽을 내용이 없습니다. 제목만 읽거나 1번 걸음에서 내용을 적어 주세요.'),
          rec));
      });
      body.appendChild(h('p', { class: 'note box' }, '교회 기도 주제의 낭독은 목사님이 올립니다. 낭독이 없는 제목은 글만 8초 동안 보여 주고 넘어갑니다.'));
      body.appendChild(h('button', { type: 'button', class: 'btn glow wide', onclick: function () { goStep(3); } }, '다음: 기도 시간 정하기'));
    }
    // 3. 시간
    function stepTime() {
      var d = new Date(draft.startAt);
      var date = h('input', { class: 'inp', type: 'date', value: U.ymd(d), min: U.ymd(new Date(Date.now() - 86400000)) }), time = h('input', { class: 'inp', type: 'time', value: U.hm(d), step: '60' });
      var sum = h('p', { class: 'note box', style: 'color:var(--ink)' });
      function read() { var x = new Date(date.value + 'T' + (time.value || '00:00') + ':00'); if (!isNaN(x.getTime())) draft.startAt = U.iso(x); summary(); }
      function summary() {
        var all = themesFor().concat(draft.topics);
        sum.textContent = '교회 기도 주제 ' + themesFor().length + '개와 기도 제목 ' + draft.topics.length + '개 · 낭독 ' + U.durText(U.readSec(all)) + '가 ' + U.longDay(draft.startAt) + ' ' + U.hm(draft.startAt) + '에 열립니다.' + (draft.repeatDays.length ? ' ' + U.daysText(draft.repeatDays) + ' 같은 시간에 되풀이합니다.' : '');
      }
      date.addEventListener('change', read); time.addEventListener('change', read); summary();
      var btn = h('button', { type: 'button', class: 'btn glow wide', onclick: function () {
        read(); btn.disabled = true;
        Store.saveSession(room.id, draft).then(function (s) { delete drafts[key]; U.burstFrom(btn, 0.7); U.toast(U.when(s.startAt) + ' 기도 시간을 올렸습니다'); if (window.Alarms) Alarms.check(); A.go('/room/' + room.id); }, function (e) { btn.disabled = false; U.oops(e); });
      } }, draft.id ? '이 시간으로 저장' : '이 시간으로 올리기');
      U.add(body, [
        h('div', { class: 'two' }, U.field('함께 기도할 날', date), U.field('시간', time)),
        h('div', { class: 'f' }, h('span', { class: 'lbl' }, '반복 (고르지 않으면 한 번만)'), U.dayPick(draft.repeatDays, function (v) { draft.repeatDays = v; summary(); })),
        U.field('알람 보내는 때', U.select(U.ALARM_OPTS, draft.alarmBeforeMin, function (v) { draft.alarmBeforeMin = Number(v); }), '사용자가 방에서 따로 정하지 않았을 때 쓰는 기본값입니다. 기도 제목을 올리면 알림 목록에도 올라갑니다.'),
        sum, btn]);
    }
  });
})();
