/* 기도 시간 화면(같이 듣기, 아멘, 이전 · 멈춤 · 다음, 채팅, 방장 음성)과 말씀 탭(캐릭터의 입이 음성을 따라간다) */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  function link(u) { return U.safeUrl(u); }
  function kindOf(it) { return it.unit ? '교회가 함께 드리는 기도 · ' + U.UNIT_NAME[it.unit] : '기도 제목'; }
  function hasChat() { return typeof Store.listChat === 'function' && typeof Store.sendChat === 'function'; }

  // ================= 채팅: 아래에서 올라오는 창. 방마다 하나 =================
  // 밀어 주는 방식이 아니라서, 창이 열려 있는 동안만 3초마다 새 글을 물어본다
  function openChat(room, sub) {
    if (!hasChat() || document.querySelector('.chat')) return;
    var msgs = h('div', { class: 'msgs', role: 'log', 'aria-label': '채팅 내용' }), hint = h('p', { class: 'note' }, '불러오는 중입니다');
    var input = h('input', { type: 'text', maxlength: '200', placeholder: '여기에 글을 쓰세요', 'aria-label': '보낼 글', enterkeyhint: 'send', autocomplete: 'off' });
    var sendBtn = h('button', { type: 'submit', class: 'btn' }, '보내기');
    var seen = {}, last = '', timer = 0, asking = false, sending = false;
    msgs.appendChild(hint);
    // 받은 글을 id 로 걸러 겹치지 않게 붙인다 (서버가 최근 글을 통째로 다시 줄 때가 있다)
    function put(list, fromServer, toEnd) {
      var near = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 90, added = false;
      (list || []).forEach(function (m) {
        if (!m || !m.id) return;
        if (fromServer) last = m.id;
        if (seen[m.id]) return; seen[m.id] = 1; added = true;
        if (hint.parentNode) hint.remove();
        msgs.appendChild(h('div', { class: 'msg' + (m.mine ? ' me' : '') }, h('small', null, m.mine ? '나' : (m.userName || '이름 없음')), h('p', null, m.text)));
      });
      if (added && (near || toEnd)) msgs.scrollTop = msgs.scrollHeight;
    }
    function poll() {
      if (!s.open()) { clearInterval(timer); return; }
      if (asking) return; asking = true;
      Store.listChat(room.id, last ? { after: last } : undefined).then(function (l) { asking = false; if (s.open()) put(l, true, false); }, function () { asking = false; });
    }
    function send(text) {
      text = String(text || '').trim(); if (!text) { input.focus(); return; }
      if (sending) return; sending = true; sendBtn.disabled = true;
      Store.sendChat(room.id, text).then(function (m) { sending = false; sendBtn.disabled = false; if (input.value.trim() === text) input.value = ''; if (s.open()) put([m], false, true); },
        function (e) { sending = false; sendBtn.disabled = false; U.oops(e); });
    }
    var s = U.sheet({ title: room.name + ' 채팅', sub: sub || '이 방을 등록한 사람들이 함께 봅니다', label: '채팅', onClose: function () { clearInterval(timer); } }, [
      msgs,
      h('div', { class: 'quick', role: 'group', 'aria-label': '바로 보내기' }, ['아멘', '함께 기도합니다', '감사합니다', '힘내세요'].map(function (q) {
        return h('button', { type: 'button', onclick: function () { send(q); } }, q);
      })),
      h('form', { class: 'send', onsubmit: function (ev) { ev.preventDefault(); send(input.value); } }, input, sendBtn)]);
    asking = true;
    Store.listChat(room.id).then(function (l) {
      asking = false; if (!s.open()) return;
      if (!l || !l.length) hint.textContent = '아직 글이 없습니다. 먼저 인사를 건네 보세요.';
      put(l, true, true);
    }, function (e) { asking = false; hint.textContent = (e && e.message) || '채팅을 불러오지 못했습니다'; hint.className = 'note warn'; });
    timer = setInterval(poll, 3000);
  }
  window.Views.openChat = openChat;

  // ================= 기도 시간 =================
  A.route(/^\/session\/([^/]+)(\/host)?$/, function (ctx, id) {
    var sess, room, live = null, offset = 0, list = [], phase = '', drawn = '', owner = false;
    var audio = new Audio(), urls = {}, audioFor = null, audioReady = false, needTap = false, pollT = 0, edgeT = 0, sending = false;
    // 교인이 자기 화면에서만 넘겨 보거나 멈춘 상태. 방장은 쓰지 않는다(방장이 누르면 모두의 화면이 움직인다)
    var myIdx = null, myPaused = false, shown = -2, amenShown = 0;
    var guideHold = false, reading = false, readGen = 0;
    // 방장 음성(WebRTC): hostC 는 내가 보내는 연결, lis 는 내가 듣는 연결. hearing 이면 이 기기의 낭독과 읽어 주기를 쉰다
    var R = window.Rtc || null, hostC = null, hostGen = 0, lis = null, lisGen = 0, hearing = false;
    var wrap = h('div', { class: 'pray' }), els = {};
    audio.preload = 'auto';
    audio.addEventListener('play', function () { Voice.stop(); U.soundSet('reading', true); });   // 낭독 녹음이 시작되면 음성 안내는 멈춘다
    audio.addEventListener('pause', function () { U.soundSet('reading', false); });
    audio.addEventListener('ended', function () { U.soundSet('reading', false); });
    ctx.onLeave(function () { clearTimeout(pollT); clearTimeout(edgeT); stopRtc(); audio.pause(); audio.src = ''; Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); }); });

    return Store.getSession(id).then(function (s) {
      sess = s; list = s.themes.concat(s.topics);
      return Promise.all([Store.getRoom(s.roomId), Store.getLive(id)]);
    }).then(function (r) {
      room = r[0]; owner = room.isOwner;
      ctx.page({ back: { href: '#/today', label: '홈으로' }, title: room.name + ' 기도', bare: true, body: wrap, guide: guide, auto: false,
        hooks: { before: function () { guideHold = true; if (!audio.paused) audio.pause(); },
          after: function () { guideHold = false; if (!ctx.alive() || phase !== 'live') return; sync(true); if (!Voice.st.speaking) readTopic(); } } });
      apply(r[1]); schedulePoll();
      ctx.every(function () { if (drawn === 'live') { paint(); sync(false); } }, 500);   // 화면이 가려져 그리기가 멈춰도 소리는 맞춘다
      ctx.tick(frame);
    });

    function now() { return Date.now() + offset; }
    function elapsed() { if (!live || !live.startedAt) return 0; return ((live.pausedAt || now()) - live.startedAt) / 1000; }
    function vi() { var i = owner || myIdx == null ? live.index : myIdx; return U.clamp(i, 0, Math.max(0, list.length - 1)); }
    function away() { return !owner && (myPaused || myIdx != null); }
    function schedulePoll() { clearTimeout(pollT); pollT = setTimeout(poll, document.hidden ? 5000 : 2500); }
    function poll() {
      if (!ctx.alive()) return;
      if (live && live.status === 'ended') return;
      Store.heartbeat(id).then(function (l) {
        if (!ctx.alive()) return; apply(l);
        // 방장 화면이 열려 있으면, 머무는 시간이 끝난 제목을 다음으로 넘긴다 (저장소가 저절로 넘기지 않는 경우를 위해)
        if (owner && l.status === 'live' && !l.pausedAt && l.index < list.length - 1 && (l.serverNow - l.startedAt) / 1000 > U.durOf(list[l.index]) + 1.5 && !sending) act('next', true);
      }, function () {}).then(schedulePoll);
    }
    function act(name, quiet) {
      if (sending) return; sending = true;
      Store.liveAction(id, name).then(function (l) { sending = false; if (ctx.alive()) apply(l); }, function (e) { sending = false; if (!quiet) U.oops(e); });
    }
    function apply(l) {
      var prev = live; live = l; offset = l.serverNow - Date.now();
      amenShown = Math.max(prev && prev.status === l.status ? amenShown : 0, l.amen || 0);
      if (l.status !== phase) {
        var was = phase; phase = l.status; drawn = ''; shown = -2; myIdx = null; myPaused = false;
        if (phase !== 'live') stopRtc();
        if (was) { Store.getSession(id).then(function (s) { if (!ctx.alive()) return; sess = s; list = s.themes.concat(s.topics); draw(true); }, function () { if (ctx.alive()) draw(true); }); return; }
        draw(false); return;
      }
      if (drawn !== 'live') return;
      if (prev && l.index !== prev.index) myIdx = null;   // 함께 읽는 자리가 바뀌면(방장이 넘기면) 교인 화면도 그 자리로 돌아온다
      if (vi() !== shown) slide();
      else if (prev && !!prev.pausedAt !== !!l.pausedAt) { if (l.pausedAt) { if (reading) Voice.stop(); } else readTopic(); arm(); }
      else if (prev && l.startedAt !== prev.startedAt) arm();
      els.amenN.textContent = String(amenShown);
      ctlUI(); voiceUI(); paint();
    }

    // ----- "안내 듣기"가 읽을 글 -----
    function guide() {
      if (phase === 'scheduled') {
        return '기도 시간을 기다리는 화면입니다. ' + room.name + ' 기도는 ' + U.when(sess.startAt) + '에 시작합니다. ' +
          (owner ? '방장이시니, 시간이 되면 초록색 기도 시작 단추를 눌러 주세요. 모두의 화면에서 기도가 시작됩니다. ' : '시간이 되어 방장이 시작하면 이 화면이 저절로 바뀝니다. ') +
          '아래에는 함께 기도할 제목이 차례대로 나와 있습니다. 모두 ' + list.length + '가지입니다.';
      }
      if (phase === 'ended') {
        return (U.dayDiff(sess.startAt) === 0 ? '오늘 기도를 마쳤습니다. ' : room.name + ' 기도를 마쳤습니다. ') + (live.people || sess.people) + '명이 함께 기도했고, 아멘이 ' + (live.amen || sess.amen || 0) + '번 모였습니다. 홈으로 단추를 누르면 오늘 기도 화면으로 돌아갑니다. 아래에서 기도한 제목을 다시 볼 수 있습니다.';
      }
      var it = list[vi()], s = '기도 시간 화면입니다. 기도 제목을 차례로 보여 드립니다. ';
      if (it) s += '지금은 ' + list.length + '개 중 ' + (vi() + 1) + '번째, ' + it.title + '입니다. ';
      s += '마음을 모아 기도하시고, 아래의 큰 아멘 단추를 누르면 함께 기도하는 분들에게 전해집니다. ';
      s += owner ? '방장이 이전, 멈춤, 다음 단추를 누르면 모두의 화면이 같이 움직입니다. 기도를 마치려면 기도 마치기 단추를 누르세요. '
        : '이전, 멈춤, 다음 단추는 내 화면에서만 움직입니다. 이어서를 누르면 함께 읽는 곳으로 돌아갑니다. ';
      if (hasChat()) s += '채팅하기를 누르면 글로 함께할 수 있습니다. ';
      if (link(room.discordUrl)) s += '통화하기를 누르면 목소리로 함께할 수 있습니다. ';
      if (R && owner && canHost()) s += '내 음성 보내기를 누르면 방장의 목소리를 모두에게 바로 들려줍니다.';
      if (R && !owner && canListen()) s += '방장이 목소리를 보내면 방장 음성 듣기 단추가 나타납니다. 누르면 방장의 목소리가 들립니다.';
      return s;
    }

    // ----- 화면 셋: 기다림 / 기도 중 / 마침 -----
    function draw(changed) {
      U.clear(wrap); els = {}; audio.pause(); audioFor = null; if (reading) Voice.stop();
      if (phase === 'scheduled') drawWait(); else if (phase === 'live') drawLive(); else drawEnd();
      drawn = phase;
      if (phase === 'live') { slide(); ctlUI(); voiceUI(); paint(); }
      else if (!changed || phase === 'ended') A.speakGuide();   // 기도 중에는 안내 대신 기도 제목을 읽는다
    }
    function talkRow() {
      var out = [], d = link(room.discordUrl);
      if (hasChat() && (room.joined || room.isOwner)) out.push(h('button', { type: 'button', class: 'btn tonal sm', onclick: function () { openChat(room, (live ? live.people : sess.people) + '명이 함께 있습니다'); } }, '채팅하기'));
      if (d) out.push(h('a', { class: 'btn line sm', href: d, target: '_blank', rel: 'noopener' }, '통화하기'));
      return out.length === 2 ? h('div', { class: 'two' }, out) : out.length ? out[0] : null;
    }
    function orderList(withBody) {
      var nT = sess.themes.length;
      return h('ol', { class: 'order' }, list.map(function (it, i) {
        return h('li', null, h('span', { class: 'n', 'aria-hidden': 'true' }, it.unit ? '교회' : String(i - nT + 1)),
          h('div', { class: 'main' }, h('small', null, kindOf(it) + (it.reading ? ' · 낭독 ' + U.durText(it.reading.durationSec) : '')), h('b', null, it.title), withBody && it.body ? h('p', null, it.body) : null));
      }));
    }
    function drawWait() {
      var lead = h('span', null, ''), sub = h('small', null, '');
      els.count = function () {
        var diff = U.ms(sess.startAt) - now();
        if (diff > 0) { lead.textContent = (diff < 3600000 ? Math.max(1, Math.ceil(diff / 60000)) + '분 뒤에' : U.when(sess.startAt) + '에') + ' 함께 기도합니다.'; sub.textContent = room.name + ' · ' + U.when(sess.startAt) + ' · ' + sess.people + '명이 기다리고 있습니다'; }
        else { lead.textContent = owner ? '시작할 시간입니다.' : '곧 시작합니다.'; sub.textContent = owner ? '"기도 시작"을 누르면 모두의 화면에서 기도가 시작됩니다.' : room.name + ' · 방장이 시작하면 이 화면이 저절로 바뀝니다.'; }
      };
      els.count();
      wrap.appendChild(h('div', { class: 'scroll fade' },
        h('p', { class: 'lead' }, lead, sub),
        h('div', { class: 'acts' },
          owner ? h('button', { type: 'button', class: 'btn', onclick: function () { act('start'); } }, '기도 시작') : null,
          talkRow()),
        U.sec('함께 기도할 제목 ' + list.length + '가지 · ' + U.durText(U.readSec(list))),
        list.length ? U.group(orderList(true)) : h('p', { class: 'empty' }, '아직 담긴 기도 제목이 없습니다.'),
        h('p', { class: 'note', style: 'margin:12px 4px 0' }, '어느 방이든 교회가 함께 드리는 기도가 먼저 나오고, 이 방의 기도 제목이 뒤를 잇습니다. 늦게 들어와도 지금 읽는 곳부터 함께합니다.'),
        owner ? h('div', { class: 'acts', style: 'margin-top:14px' }, h('a', { class: 'btn line sm', href: '#/room/' + room.id + '/plan/' + sess.id }, '기도 제목 고치기')) : null));
    }
    function drawLive() {
      els.segs = h('div', { class: 'segs', 'aria-hidden': 'true' }, list.map(function () { return h('i', null, h('b')); }));
      els.kind = h('p', { class: 'kind' }); els.title = h('h2'); els.body = h('p'); els.after = h('p', { class: 'after', hidden: true });
      els.topic = h('div', { class: 'topic', 'aria-live': 'polite' }, els.kind, els.title, els.body, els.after);
      els.with = h('p', { class: 'with' });
      els.amenN = h('span', { class: 'n' }, String(amenShown));
      els.amen = h('button', { type: 'button', class: 'btn amen', onclick: amen }, '아멘', els.amenN);
      els.tap = h('button', { type: 'button', class: 'btn tonal sm', hidden: true, onclick: function () { needTap = false; els.tap.hidden = true; sync(true); } }, '소리 켜기');
      els.pauseIc = h('span', { style: 'display:grid' }, U.icon('pause')); els.pauseTx = h('span', null, '멈춤');
      els.pause = h('button', { type: 'button', class: 'btn line sm', onclick: onPause }, els.pauseIc, els.pauseTx);
      var ctl = h('div', { class: 'ctl', role: 'group', 'aria-label': owner ? '모두의 화면 넘기기' : '내 화면에서 넘겨 보기' },
        h('button', { type: 'button', class: 'btn line sm', onclick: function () { step(-1); } }, U.icon('prev'), '이전'),
        els.pause,
        h('button', { type: 'button', class: 'btn line sm', onclick: function () { step(1); } }, '다음', U.icon('next')));
      // 방장 음성: 방장은 보내고, 교인은 방장이 보내는 동안에만 듣기 단추가 보인다
      var endBtn = owner ? h('button', { type: 'button', class: 'btn line sm', onclick: function () { U.ask('기도를 마칠까요?', '기도 마치기', false, '모두의 화면이 마침으로 바뀌고, 기도를 부탁한 분들에게 소식이 전해집니다.').then(function (ok) { if (ok) act('end'); }); } }, '기도 마치기') : null;
      var voiceRow = null;
      if (owner && R && canHost()) {
        els.vBtn = h('button', { type: 'button', class: 'btn line sm', onclick: hostToggle }, '내 음성 보내기');
        els.vLv = h('i'); els.vTx = h('span', null, '');
        els.vInfo = h('p', { class: 'with', hidden: true, style: 'display:flex;align-items:center;gap:10px;text-align:left' }, els.vTx, h('span', { class: 'lv', 'aria-hidden': 'true' }, els.vLv));
        voiceRow = [h('div', { class: 'two' }, els.vBtn, endBtn), els.vInfo];
      } else if (owner) voiceRow = endBtn;
      else if (R && canListen()) {
        els.vBtn = h('button', { type: 'button', class: 'btn sm', hidden: true, onclick: listenToggle }, '방장 음성 듣기');
        els.vInfo = h('p', { class: 'with', hidden: true, role: 'status' });
      }
      wrap.appendChild(els.segs); wrap.appendChild(els.topic);
      wrap.appendChild(h('div', { class: 'foot' }, els.with, owner ? null : [els.vInfo || null, els.vBtn || null], els.tap, els.amen, ctl, talkRow(), voiceRow));
    }
    function slide() {
      shown = vi(); var it = list[shown], shared = shown === live.index;
      if (!it) { els.kind.textContent = room.name; els.title.textContent = '함께 기도합니다'; els.body.textContent = ''; return; }
      els.kind.textContent = kindOf(it) + ' · ' + list.length + '개 중 ' + (shown + 1) + '번째';
      els.title.textContent = it.title; els.body.textContent = it.body || ''; els.after.hidden = true;
      els.topic.classList.remove('fade'); void els.topic.offsetWidth; els.topic.classList.add('fade'); els.topic.scrollTop = 0;
      loadAudio(shared ? it : null);
      readTopic(); arm();
    }
    // 이 제목이 끝나는 때에 맞춰 한 번 더 물어본다 (2~3초 기다리지 않고 바로 넘어가도록)
    function arm() {
      clearTimeout(edgeT);
      if (phase !== 'live' || live.pausedAt) return;
      var left = U.durOf(list[live.index]) - elapsed();
      if (left > 0 && live.index < list.length - 1) edgeT = setTimeout(function () { clearTimeout(pollT); poll(); }, left * 1000 + 250);
    }
    function loadAudio(it) {
      audio.pause(); audioReady = false; audioFor = it && it.reading ? it.reading.audioId : null;
      if (!audioFor) return;
      var want = audioFor;
      function use(u) { if (want !== audioFor) return; audio.src = u; audioReady = true; sync(true); }
      if (urls[want]) { use(urls[want]); return; }
      Store.getAudio(want).then(function (blob) { urls[want] = URL.createObjectURL(blob); use(urls[want]); }, function () { if (want === audioFor) { audioFor = null; readTopic(); } });   // 녹음을 못 받으면 글을 읽어 준다
    }
    // 같이 듣기: 모두가 같은 시각 기준으로 같은 곳을 듣는다. 내가 멈췄거나, 안내를 듣는 중이거나, 방장 음성을 듣는 중이면 이 기기에서는 쉰다
    function sync(force) {
      if (phase !== 'live' || !audioFor || !audioReady) return;
      var it = list[live.index], pos = elapsed(), playing = !live.pausedAt && pos >= 0 && pos < U.durOf(it) && !guideHold && !hearing && !away();
      if (!playing) { if (!audio.paused) audio.pause(); return; }
      if (needTap && !force) return;
      if (audio.paused) {
        try { audio.currentTime = pos; } catch (e) {}
        var p = audio.play(); if (p && p.catch) p.catch(function (e) { if (e && e.name === 'NotAllowedError') { needTap = true; if (els.tap) els.tap.hidden = false; } });   // 다른 제목으로 넘어가며 끊긴 것(AbortError)은 문제가 아니다
      } else if (Math.abs(audio.currentTime - pos) > 0.8 && isFinite(audio.duration || 1)) { try { audio.currentTime = pos; } catch (e) {} }
    }
    // 낭독 녹음이 없는 제목은, 음성 안내가 켜져 있으면 이 기기가 제목과 내용을 읽는다. 함께 읽는 진행에는 영향이 없다
    function readTopic() {
      if (drawn !== 'live' && phase !== 'live') return;
      var it = list[shown], shared = shown === live.index;
      if (!it || !Voice.can() || guideHold || hearing || (!owner && myPaused) || (shared && live.pausedAt)) return;
      if (it.reading && it.reading.audioId && (!shared || audioFor)) return;
      var my = ++readGen;
      reading = Voice.say(it.title + '. ' + (it.body || ''), function () { if (my === readGen) reading = false; });
    }
    function statusLine() {
      var it = list[live.index], last = live.index >= list.length - 1, done = !it || elapsed() >= U.durOf(it);
      if (!owner && myIdx != null) return '혼자 넘겨 보는 중입니다 · 함께 읽는 곳은 ' + (live.index + 1) + '번째입니다';
      if (!owner && myPaused) return '내 소리를 멈췄습니다 · "이어서"를 누르면 함께 읽는 곳으로 돌아갑니다';
      if (live.pausedAt) return owner ? '모두의 화면을 잠시 멈췄습니다 · "이어서"를 누르면 이어집니다' : '방장이 잠시 멈췄습니다';
      if (done && last) return '기도 제목을 모두 읽었습니다 · 이어서 기도하고 "아멘"으로 함께해 주세요';
      return room.name + ' · ' + live.people + '명이 함께 기도하고 있습니다';
    }
    function paint() {
      if (drawn !== 'live') return;
      var it = list[live.index], f = it ? U.clamp(elapsed() / U.durOf(it), 0, 1) : 1, kids = els.segs.children, i, w;
      for (i = 0; i < kids.length; i++) { w = i < shown ? '100%' : (i === shown && shown === live.index ? (f * 100).toFixed(1) + '%' : '0'); if (kids[i].firstChild.style.width !== w) kids[i].firstChild.style.width = w; }
      var st = statusLine(); if (els.with.textContent !== st) els.with.textContent = st;
    }
    var secAt = 0, syncAt = 0;
    function frame(t) {
      if (drawn === 'scheduled') { if (t - secAt > 1) { secAt = t; if (els.count) els.count(); } return; }
      if (drawn !== 'live') return;
      paint();
      if (t - syncAt > 0.25) { syncAt = t; sync(false); }
    }
    // 아멘: 숫자가 오르고 단추가 살짝 눌린다
    function amen() {
      amenShown++; els.amenN.textContent = String(amenShown);
      els.amen.classList.remove('pop'); void els.amen.offsetWidth; els.amen.classList.add('pop');
      Store.amen(id).then(function (l) { if (ctx.alive() && drawn === 'live') { amenShown = Math.max(amenShown, l.amen || 0); els.amenN.textContent = String(amenShown); } }, U.oops);
    }
    // 이전 · 멈춤 · 다음. 방장이 누르면 모두의 화면이, 교인이 누르면 자기 화면만 움직인다
    function ctlUI() {
      if (!els.pause) return;
      var on = owner ? !!live.pausedAt : away();
      els.pauseTx.textContent = on ? '이어서' : '멈춤'; U.swapIcon(els.pauseIc, on ? 'play' : 'pause');
      els.pause.classList.toggle('tonal', on); els.pause.classList.toggle('line', !on);
    }
    function onPause() {
      if (owner) { act(live.pausedAt ? 'resume' : 'pause'); return; }
      if (away()) {   // 이어서: 함께 읽는 곳으로 돌아와 소리를 다시 맞춘다
        myPaused = false; myIdx = null;
        if (vi() !== shown) slide(); else { sync(true); readTopic(); }
      } else { myPaused = true; if (reading) Voice.stop(); if (!audio.paused) audio.pause(); }
      ctlUI(); paint();
    }
    function step(d) {
      if (!list.length) return;
      var k = vi() + d;
      if (k < 0) { U.toast('첫 번째 기도 제목입니다'); return; }
      if (k >= list.length) { U.toast(owner ? '마지막 기도 제목입니다. 마치려면 "기도 마치기"를 눌러 주세요' : '마지막 기도 제목입니다'); return; }
      if (owner) { act(d > 0 ? 'next' : 'prev'); return; }
      myIdx = k === live.index ? null : k;
      if (!audio.paused && away()) audio.pause();
      slide(); ctlUI(); paint();
    }

    // ----- 방장 음성 -----
    function canHost() { try { return !!R.canHost(); } catch (e) { return false; } }
    function canListen() { try { return !!R.canListen(); } catch (e) { return false; } }
    function setHearing(v) {
      if (hearing === v) return; hearing = v; U.soundSet('voice', v);
      if (v) { if (reading) Voice.stop(); if (!audio.paused) audio.pause(); }
      else if (ctx.alive() && drawn === 'live') { sync(true); readTopic(); }
    }
    function hostUI(state, n) {
      if (!els.vBtn || !owner) return;
      var on = state === 'on', mic = state === 'mic'; U.soundSet('host', on || mic);
      els.vBtn.textContent = on ? '음성 보내기 멈춤' : mic ? '마이크를 허락해 주세요' : '내 음성 보내기';
      els.vBtn.classList.toggle('tonal', on || mic); els.vBtn.classList.toggle('line', !on && !mic);
      els.vInfo.hidden = !on; if (!on) els.vLv.style.width = '0';
      if (n != null) els.vTx.textContent = n + '명이 듣고 있습니다';
    }
    function hostToggle() {
      if (hostC) { var c0 = hostC; hostC = null; hostGen++; try { c0.stop(); } catch (e) {} hostUI('off'); return; }
      var my = ++hostGen, dead = false, c = null;
      hostUI('mic', 0);
      try {
        c = R.host(id, {
          onState: function (state, info) {
            if (my !== hostGen) return;
            if (state === 'error') { dead = true; hostC = null; hostUI('off'); U.toast(info || '음성을 보내지 못했습니다'); }
            else if (state === 'off') { dead = true; hostC = null; hostUI('off'); }
            else hostUI(state);
          },
          onCount: function (n) { if (my === hostGen && els.vTx) els.vTx.textContent = (Number(n) || 0) + '명이 듣고 있습니다'; },
          onLevel: function (v) { if (my === hostGen && els.vLv) els.vLv.style.width = (U.clamp(Number(v) || 0, 0, 1) * 100).toFixed(0) + '%'; }
        });
      } catch (e) { dead = true; hostUI('off'); U.toast((e && e.message) || '음성을 보내지 못했습니다'); }
      if (!dead) hostC = c;
    }
    function listenUI(state) {
      if (!els.vBtn || owner) return;
      var on = state === 'connecting' || state === 'live' || state === 'retry';
      els.vBtn.textContent = on ? '듣기 멈춤' : '방장 음성 듣기';
      els.vBtn.classList.toggle('tonal', on);
      els.vInfo.hidden = !on;
      els.vInfo.textContent = state === 'connecting' ? '연결하는 중입니다' : state === 'live' ? '방장 음성을 듣고 있습니다' : state === 'retry' ? '다시 연결하는 중입니다' : '';
      els.vBtn.hidden = !on && !(live && live.voiceOn);
    }
    function listenToggle() {   // Rtc.listen 은 단추를 누른 바로 이 자리에서 불러야 브라우저가 소리를 허락한다
      if (lis) { var c0 = lis; lis = null; lisGen++; try { c0.stop(); } catch (e) {} setHearing(false); listenUI('off'); return; }
      var my = ++lisGen, dead = false, c = null;
      setHearing(true); listenUI('connecting');
      try {
        c = R.listen(id, { onState: function (state, info) {
          if (my !== lisGen) return;
          if (state === 'connecting' || state === 'live' || state === 'retry') { setHearing(true); listenUI(state); return; }
          dead = true; lis = null; setHearing(false); listenUI('off');
          if (state === 'ended') U.toast('방장이 음성 보내기를 멈췄습니다');
          else if (state === 'error') U.toast(info || '방장 음성을 듣지 못했습니다');
        } });
      } catch (e) { dead = true; setHearing(false); listenUI('off'); U.toast((e && e.message) || '방장 음성을 듣지 못했습니다'); }
      if (!dead) lis = c;
    }
    function voiceUI() { if (!owner && els.vBtn && !lis) listenUI('off'); }
    function stopRtc() {
      hostGen++; lisGen++;
      if (hostC) { try { hostC.stop(); } catch (e) {} hostC = null; }
      if (lis) { try { lis.stop(); } catch (e) {} lis = null; }
      hearing = false;
    }

    // ----- 마침 -----
    function drawEnd() {
      var pbs = [], today = U.dayDiff(sess.startAt) === 0, people = live.people || sess.people, n = live.amen || sess.amen || 0;
      ctx.onLeave(function () { pbs.forEach(function (b) { b.stop(); }); });
      wrap.appendChild(h('div', { class: 'scroll fade' },
        h('div', { class: 'done' }, h('span', { class: 'mark' }, U.icon('check')),
          h('h2', null, today ? '오늘 기도를 마쳤습니다' : U.dayWord(sess.startAt) + ' 기도를 마쳤습니다'),
          h('p', null, people + '명이 함께 기도했고, 아멘이 ' + n + '번 모였습니다. 기도를 부탁한 분들에게 이 소식이 전해집니다.'),
          h('a', { class: 'btn', href: '#/today' }, '홈으로')),
        U.sec('기도한 제목 다시 보기'),
        list.length ? U.group(list.map(function (it) {
          var pb = it.reading ? U.playButton(it.reading.audioId, it.title) : null; if (pb) pbs.push(pb);
          return h('div', { class: 'item' }, h('div', null, h('small', null, kindOf(it) + (it.reading ? ' · 낭독 ' + U.durText(it.reading.durationSec) : '')), h('b', null, it.title)), it.body ? h('p', null, it.body) : null, pb ? h('div', { class: 'minis' }, pb) : null);
        })) : h('p', { class: 'empty' }, '담긴 기도 제목이 없었습니다.'),
        U.sec('다른 곳으로'),
        U.group(U.row({ href: '#/mine', title: '내 기도 보기', sub: '부탁한 기도가 어디까지 갔는지' }), U.row({ href: '#/room/' + room.id, title: room.name, sub: '방 첫 화면으로' }))));
    }
  });

  // ================= 말씀 =================
  function spoken(ref) { return String(ref || '').replace(/(\d+):(\d+)/g, '$1장 $2절'); }
  A.route(/^\/sermon(?:\/([^/]+))?$/, function (ctx, id) {
    return Store.getChurch().then(function (church) {
      var latest = church.sermons[0], sm = id ? church.sermons.filter(function (s) { return s.id === id; })[0] : latest;
      if (!sm) {
        ctx.page({ tab: 'sermon', title: '말씀', guide: '말씀 화면입니다. ' + (id ? '찾는 말씀이 없습니다.' : '아직 올라온 말씀이 없습니다. 목사님이 말씀을 올리면 여기에 나옵니다.'),
          body: h('section', { class: 'card empty' }, h('h2', null, id ? '없는 말씀입니다' : '아직 올라온 말씀이 없습니다'), h('p', null, id ? '내려간 말씀일 수 있습니다.' : '목사님이 말씀을 올리면 여기에 나옵니다.'), id && latest ? h('a', { class: 'btn', href: '#/sermon' }, '가장 새 말씀 보기') : null) });
        return;
      }
      var isLatest = latest && sm.id === latest.id, gname = Views.gName(church, sm.type), yt = link(sm.youtubeUrl), hasAudio = !!sm.audioId;
      var lines = String(sm.text || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
      var others = church.sermons.filter(function (s) { return s.id !== sm.id; }).slice(0, 12);
      var body = [], toon = null, toonEl = null, linesEl = lines.length ? h('ol', { class: 'lines' + (hasAudio ? '' : ' plain') }, lines.map(function (l) { return h('li', null, l); })) : null;
      function mark(n) { if (linesEl) Array.prototype.forEach.call(linesEl.children, function (li, i) { var c = i === n ? 'on' : ''; if (li.className !== c) li.className = c; }); }
      var stopSound = function () {};

      if (hasAudio || lines.length) { toonEl = h('div', { class: 'toon' }); toon = window.Toon ? Toon.create(toonEl) : null; body.push(h('div', { class: 'cam' }, toonEl)); }
      body.push(h('div', { class: 'sm-head' }, h('p', { class: 'kind' }, gname + (sm.authorName ? ' · ' + sm.authorName : '') + (U.dayDiff(sm.date) === 0 ? '' : ' · ' + U.md(sm.date))), h('h2', null, sm.title), sm.scripture ? h('p', { class: 'ref' }, sm.scripture) : null));

      function playBtn(label) {   // 재생 / 멈춤 그림이 글 옆에 붙는 큰 단추
        var ic = h('span', { style: 'display:grid' }, U.icon('play')), tx = h('span', null, label);
        var b = h('button', { type: 'button', class: 'btn playbtn', 'aria-pressed': 'false' }, ic, tx);
        b.set = function (on, text) { b.setAttribute('aria-pressed', on ? 'true' : 'false'); U.swapIcon(ic, on ? 'pause' : 'play'); tx.textContent = text; };
        return b;
      }
      var open = 0, w = 1, tickAudio = null;
      if (hasAudio) {
        // 음성 설교: 소리 크기 → 입 벌림, 음색 → 입 너비
        var pl = playBtn('말씀 듣기'), bar = h('b'), tNow = h('span', null, '0:00'), tDur = h('span', null, U.mmss(sm.durationSec));
        var AC = null, an = null, buf = null, src = null, startAt = 0, off = 0, playing = false, td, fd, peak = 0.06, loading = false;
        var marks = (function () { var tot = 0, acc = 0, out = []; lines.forEach(function (l) { tot += l.length + 4; }); lines.forEach(function (l) { acc += l.length + 4; out.push(acc / tot); }); return out; })();
        var ensure = function () {
          if (AC) return true;
          var C = window.AudioContext || window.webkitAudioContext; if (!C) { U.toast('이 기기에서는 소리를 낼 수 없습니다'); return false; }
          AC = new C(); an = AC.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.55; an.connect(AC.destination);
          td = new Uint8Array(an.fftSize); fd = new Uint8Array(an.frequencyBinCount); return true;
        };
        var pos = function () { return buf ? (playing ? Math.min(off + AC.currentTime - startAt, buf.duration) : off) : 0; };
        var ui = function () { U.soundSet('sermon', playing); pl.set(playing, playing ? '잠시 멈춤' : (off > 0 ? '이어서 듣기' : '말씀 듣기')); };
        var start = function () {
          if (!buf) return;
          Voice.stop();   // 말씀이 시작되면 안내는 멈춘다
          if (AC.state === 'suspended') AC.resume();
          if (off >= buf.duration - 0.05) off = 0;
          src = AC.createBufferSource(); src.buffer = buf; src.connect(an);
          var mine = src; src.onended = function () { if (src === mine && playing) { playing = false; off = 0; ui(); } };
          src.start(0, off); startAt = AC.currentTime; playing = true; ui();
        };
        var pause = function () { if (!playing) return; off = pos(); playing = false; try { src.onended = null; src.stop(); } catch (e) {} ui(); };
        stopSound = pause;
        pl.addEventListener('click', function () {
          if (playing) { pause(); return; }
          if (buf) { start(); return; }
          if (loading || !ensure()) return;
          loading = true; pl.set(false, '불러오는 중입니다'); if (AC.state === 'suspended') AC.resume();
          Store.getAudio(sm.audioId).then(function (blob) { return blob.arrayBuffer(); }).then(function (ab) {
            return new Promise(function (res, rej) { AC.decodeAudioData(ab, res, rej); });
          }).then(function (b) { loading = false; if (!ctx.alive()) return; buf = b; off = 0; tDur.textContent = U.mmss(b.duration); start(); },
            function (e) { loading = false; ui(); U.toast((e && !(window.DOMException && e instanceof DOMException) && /[가-힣]/.test(e.message || '') && e.message) || '이 음성은 열 수 없습니다'); });
        });
        var band = function (a, b2) { var hz = AC.sampleRate / an.fftSize, i0 = Math.max(1, Math.floor(a / hz)), i1 = Math.min(fd.length - 1, Math.ceil(b2 / hz)), s = 0; for (var k = i0; k <= i1; k++) s += fd[k]; return s / ((i1 - i0 + 1) * 255); };
        tickAudio = function () {
          open = 0; w = 1;
          if (playing && an) {
            an.getByteTimeDomainData(td); var s = 0, v, k;
            for (k = 0; k < td.length; k++) { v = (td[k] - 128) / 128; s += v * v; }
            var rms = Math.sqrt(s / td.length);
            an.getByteFrequencyData(fd);
            var lo = band(250, 800), mi = band(800, 1800), hi = band(1800, 4200), tot = lo + mi + hi + 0.0001;
            peak = Math.max(peak * 0.997, rms, 0.06);
            open = Math.pow(U.clamp((rms - 0.012) / (peak * 0.85), 0, 1), 0.8);
            w = U.clamp(1 + (hi / tot - 0.26) * 1.7 - (lo / tot - 0.5) * 0.9, 0.68, 1.3);
          }
          if (buf) {
            var p = pos(), fr = p / buf.duration, n = 0;
            bar.style.width = (fr * 100).toFixed(1) + '%'; tNow.textContent = U.mmss(p);
            if (marks.length) { while (n < marks.length - 1 && fr > marks[n]) n++; mark(playing || p > 0 ? n : -1); }
          }
        };
        ctx.onLeave(function () { pause(); if (AC) { try { AC.close(); } catch (e) {} } });
        body.push(pl, h('div', { class: 'prog' }, tNow, h('span', { class: 'line' }, bar), tDur));
        if (yt) body.push(h('a', { class: 'btn line', href: yt, target: '_blank', rel: 'noopener', style: 'margin-top:14px' }, '유튜브에서 보기'));
      } else if (lines.length) {
        // 글만 있는 말씀: 음성 안내가 한 줄씩 읽어 준다. 읽는 줄은 글씨가 진해진다
        var rb = playBtn('읽어 주기'), on = false, gen = 0;
        var stopRead = function () { if (!on) return; on = false; gen++; Voice.stop(); mark(-1); rb.set(false, '읽어 주기'); };
        var readFrom = function (i) {
          var my = ++gen, text = i < 0 ? sm.title + '. ' + spoken(sm.scripture) : lines[i];
          if (i >= lines.length) { on = false; mark(-1); rb.set(false, '읽어 주기'); return; }
          mark(i);
          var ok = Voice.say(text, function (done) { if (my !== gen) return; if (done && on) readFrom(i + 1); else { on = false; mark(-1); rb.set(false, '읽어 주기'); } });
          if (!ok && my === gen) { on = false; rb.set(false, '읽어 주기'); }
        };
        rb.addEventListener('click', function () {
          if (on) { stopRead(); return; }
          if (!Voice.has()) { U.toast('이 기기에서는 글을 읽어 드릴 수 없습니다'); return; }
          on = true; rb.set(true, '읽기 멈춤'); readFrom(-1);
        });
        stopSound = function () { if (on) { on = false; gen++; mark(-1); rb.set(false, '읽어 주기'); } };
        ctx.onLeave(function () { on = false; gen++; });
        body.push(rb);
        if (yt) body.push(h('a', { class: 'btn line', href: yt, target: '_blank', rel: 'noopener' }, '유튜브에서 보기'));
      } else if (yt) {
        body.push(h('a', { class: 'btn playbtn', href: yt, target: '_blank', rel: 'noopener' }, '유튜브에서 보기'), h('p', { class: 'note', style: 'margin:10px 4px 0' }, '유튜브 영상은 새 창에서 열립니다.'));
      }
      if (linesEl) body.push(linesEl);
      if (toon || tickAudio) ctx.tick(function (t, dt) { if (tickAudio) tickAudio(); if (toon) toon.update(open, w, dt, U.still ? 0 : t); });
      if (toon) ctx.onLeave(function () { toon.destroy(); });

      if (others.length) {
        body.push(U.sec(isLatest ? '지난 말씀' : '다른 말씀'));
        body.push(U.group(others.map(function (s) {
          return U.row({ href: latest && s.id === latest.id ? '#/sermon' : '#/sermon/' + s.id, title: s.title, sub: Views.gName(church, s.type) + ' · ' + U.md(s.date) + ' · ' + (s.audioId ? '음성' : s.youtubeUrl && !s.text ? '유튜브' : '글') });
        })));
      }
      var today = new Date().getDay(), meets = church.gatherings.filter(function (g) { return g.on; });
      if (meets.length) {
        body.push(U.sec('교회 모임'));
        body.push(U.group(meets.map(function (g) { return U.row({ title: g.name, sub: U.daysText(g.days) + ' ' + U.clockHM(g.time), val: g.days.indexOf(today) >= 0 ? '오늘' : '' }); })));
      }
      ctx.page({ tab: 'sermon', title: isLatest ? (U.dayDiff(sm.date) === 0 ? '오늘의 말씀' : '말씀') : '지난 말씀', body: body, hooks: { before: function () { stopSound(); } },
        guide: '말씀 화면입니다. ' + (isLatest ? '가장 새 말씀은 ' : '지금 보는 말씀은 ') + gname + ', ' + sm.title + (sm.scripture ? ', ' + spoken(sm.scripture) : '') + '입니다. ' +
          (hasAudio ? '초록색 말씀 듣기 단추를 누르면 목사님의 음성이 나옵니다. 읽는 줄은 글씨가 진해집니다. ' : lines.length ? '초록색 읽어 주기 단추를 누르면 기기가 말씀을 한 줄씩 읽어 드립니다. ' : yt ? '유튜브에서 보기 단추를 누르면 새 창에서 영상이 열립니다. ' : '') +
          (others.length ? '아래에는 ' + (isLatest ? '지난' : '다른') + ' 말씀 ' + others.length + '편이 있습니다. 눌러서 열 수 있습니다.' : '') });
    });
  });
})();
