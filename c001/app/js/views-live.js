/* 기도 시간 화면(같이 듣기, 아멘, 방장 진행)과 설교 듣기(캐릭터의 입이 음성을 따라간다) */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  function link(u) { return U.safeUrl(u); }
  function durOf(it) { return it && it.reading && it.reading.durationSec > 0 ? it.reading.durationSec : 8; }
  function kindOf(it, i, nThemes, nTopics) { return it.unit ? '교회 · ' + U.UNIT_NAME[it.unit] : '기도 제목 ' + (i - nThemes + 1) + ' / ' + nTopics; }

  // ================= 기도 시간 =================
  A.route(/^\/session\/([^/]+)(\/host)?$/, function (ctx, id, hostFlag) {
    var sess, room, live = null, offset = 0, list = [], phase = '', shown = -2, owner = false, hostOpen = !!hostFlag;
    var audio = new Audio(), urls = {}, audioFor = null, audioReady = false, needTap = false, pollT = 0, edgeT = 0, sending = false;
    var root = h('div', { class: 'pray' }), els = {};
    audio.preload = 'auto';
    ctx.onLeave(function () { clearTimeout(pollT); clearTimeout(edgeT); audio.pause(); audio.src = ''; Object.keys(urls).forEach(function (k) { URL.revokeObjectURL(urls[k]); }); if (window.Sky) { Sky.anchor(null); Sky.voice(null); } });

    return Store.getSession(id).then(function (s) {
      sess = s; list = s.themes.concat(s.topics);
      return Promise.all([Store.getRoom(s.roomId), Store.getLive(id)]);
    }).then(function (r) {
      room = r[0]; owner = room.isOwner; ctx.show(root); apply(r[1]); schedulePoll();
      ctx.every(function () { if (phase === 'live') { paint(); sync(false); } }, 500);   // 화면이 가려져 그리기가 멈춰도 소리는 맞춘다
      ctx.tick(frame); ctx.bar(function () { if (!live || live.status === 'scheduled') return 0; if (live.status === 'ended') return 1; return list.length ? (live.index + U.clamp(elapsed() / durOf(list[live.index]), 0, 1)) / list.length : 0; });
    });

    function now() { return Date.now() + offset; }
    function elapsed() { if (!live || !live.startedAt) return 0; return ((live.pausedAt || now()) - live.startedAt) / 1000; }
    function schedulePoll() { clearTimeout(pollT); pollT = setTimeout(poll, document.hidden ? 5000 : 2500); }
    function poll() {
      if (!ctx.alive()) return;
      if (live && live.status === 'ended') return;
      Store.heartbeat(id).then(function (l) {
        if (!ctx.alive()) return; apply(l);
        // 방장 화면이 열려 있으면, 낭독이 끝난 제목을 다음으로 넘긴다 (저장소가 저절로 넘기지 않는 경우를 위해)
        if (owner && l.status === 'live' && !l.pausedAt && l.index < list.length - 1 && (l.serverNow - l.startedAt) / 1000 > durOf(list[l.index]) + 1.5 && !sending) act('next', true);
      }, function () {}).then(schedulePoll);
    }
    function act(name, quiet) {
      if (sending) return; sending = true;
      Store.liveAction(id, name).then(function (l) { sending = false; if (ctx.alive()) apply(l); }, function (e) { sending = false; if (!quiet) U.oops(e); });
    }
    function apply(l) {
      var prev = live; live = l; offset = l.serverNow - Date.now();
      if (l.status !== phase) {
        var was = phase; phase = l.status; shown = -2;
        if (was) { Store.getSession(id).then(function (s) { if (!ctx.alive()) return; sess = s; list = s.themes.concat(s.topics); draw(); }, function () { draw(); }); return; }
        draw(); return;
      }
      if (phase === 'live') {
        if (l.index !== shown) slide();
        if (prev && l.amen > prev.amen && els.amenN) bump(l.amen, false);
        paint();
      }
    }
    function hudText() {
      ctx.hud({ sec: owner && hostOpen ? 2 : 1, name: phase === 'ended' ? '마침' : owner && hostOpen ? '진행 화면' : '기도 시간', room: room.name,
        br: U.hm(sess.startAt) + ' · ' + (live ? live.people : sess.people) + '명 · 아멘 ' + (live ? live.amen : sess.amen) });
    }

    // 하늘: 기다림(등불이 떠오른다) / 낭독(등불이 고리를 두른다) / 낭독 끝 함께 기도(등불이 돈다) / 마침(해돋이). 등불은 사람 수만큼
    function sky() {
      if (!window.Sky) return;
      var k = phase === 'scheduled' ? 'wait' : phase === 'ended' ? 'end' : 'read';
      if (phase === 'live' && !live.pausedAt && (!list.length || (live.index >= list.length - 1 && elapsed() >= durOf(list[live.index])))) k = 'pray';
      Sky.setScene(k); Sky.setPeople((live && live.people) || sess.people);
    }
    // ----- 장면 셋: 기다림 / 기도 중 / 마침 -----
    function draw() {
      U.clear(root); els = {}; hudText(); audio.pause(); audioFor = null; ctx.scene.style.overflow = phase === 'live' ? 'hidden' : '';
      if (window.Sky) { Sky.anchor(null); Sky.voice(null); } sky();
      ctx.scene.classList.remove('in'); void ctx.scene.offsetWidth; ctx.scene.classList.add('in');
      if (phase === 'scheduled') drawWait(); else if (phase === 'live') drawLive(); else drawEnd();
    }
    function orderList() {
      var nT = sess.themes.length;
      return h('ol', { class: 'order' }, list.map(function (it, i) {
        return h('li', { class: it.unit ? 'fixed' : '' }, h('span', { class: 'n' }, it.unit ? '교회 · ' + U.UNIT_NAME[it.unit] : U.two(i - nT + 1)), h('b', null, it.title),
          h('span', { class: 'mono dim' }, it.reading ? '낭독 ' + U.mmss(it.reading.durationSec) : '글'));
      }));
    }
    function discordBtn(cls) { var d = link(room.discordUrl); return d ? h('a', { class: cls || 'btn line', href: d, target: '_blank', rel: 'noopener' }, '디스코드 통화') : null; }
    function drawWait() {
      root.className = 'page';
      var big = h('h1', { class: 'title' }), late = h('p', { class: 'sub rise d3' });
      els.count = function () {
        var diff = U.ms(sess.startAt) - now();
        U.clear(big);
        if (diff > 0) { U.add(big, [h('span', { style: 'display:block' }, diff < 3600000 ? Math.max(1, Math.ceil(diff / 60000)) + '분 뒤' : U.when(sess.startAt)), h('em', { style: 'display:block' }, '함께 기도합니다.')]); late.textContent = '시간이 되면 이 화면에서 낭독이 시작됩니다. 늦게 들어와도 지금 읽는 곳부터 듣습니다.'; }
        else { U.add(big, [h('span', { style: 'display:block' }, '곧'), h('em', { style: 'display:block' }, '시작합니다.')]); late.textContent = owner ? '시작 시간이 됐습니다. "기도 시작"을 누르면 모두의 화면에서 낭독이 시작됩니다.' : '방장이 시작하면 바로 열립니다.'; }
      };
      els.count(); big.classList.add('rise', 'd1');
      root.appendChild(h('div', { class: 'page-head' },
        h('a', { class: 'back', href: '#/room/' + room.id }, '‹ ' + room.name),
        h('p', { class: 'eyebrow rise' }, room.name + ' ✦ ' + U.when(sess.startAt) + ' ✦ ' + sess.people + '명 대기 중'),
        big, late,
        h('div', { class: 'acts rise d4' }, owner ? h('button', { type: 'button', class: 'btn glow', onclick: function () { act('start'); } }, '기도 시작') : null, discordBtn(),
          owner ? h('a', { class: 'ghost', href: '#/room/' + room.id + '/plan/' + sess.id }, '기도 제목 고치기') : null)));
      root.appendChild(U.stag('page-body', [h('p', { class: 'h-sec' }, '기도 순서', h('span', null, '교회 주제 ' + sess.themes.length + ' · 방 기도 ' + sess.topics.length + ' · ' + U.durText(U.readSec(list)))), orderList(),
        h('p', { class: 'note' }, '어느 방이든 교회 기도 주제가 먼저 나오고, 이 방의 기도 제목이 뒤를 잇습니다.')]));
    }
    function drawLive() {
      root.className = 'pray' + (owner && hostOpen ? ' hosting' : '');
      els.idx = h('div', { class: 'pray-idx' });
      els.halo = h('div', { class: 'halo', 'aria-hidden': 'true' }, els.idx);   // 하늘의 고리와 등불이 모이는 자리
      els.slide = h('div', { class: 'slide', 'aria-live': 'polite' });
      els.bar = h('i'); els.tNow = h('span', null, '0:00'); els.tDur = h('span', null, '0:08');
      els.state = h('span', { class: 'tagc' });
      els.amenN = h('b', null, String(live.amen));
      els.amen = h('button', { type: 'button', class: 'amen', onclick: amen }, '아멘', els.amenN);
      els.who = h('span', { class: 'who' });
      els.tap = h('button', { type: 'button', class: 'btn sm ink', hidden: true, onclick: function () { needTap = false; els.tap.hidden = true; sync(true); } }, '소리 켜기');
      root.appendChild(els.halo);
      root.appendChild(h('div', { class: 'pray-main' }, els.slide,
        h('div', { class: 'pray-bar' }, h('div', { class: 'track' }, h('div', { class: 'bar' }, els.bar), h('div', { class: 't' }, els.tNow, els.tDur)))));
      root.appendChild(h('div', { class: 'pray-foot' }, els.amen, discordBtn(), els.tap, els.state, els.who,
        owner && !hostOpen ? h('button', { type: 'button', class: 'ghost', onclick: function () { hostOpen = true; draw(); } }, '진행 단추 열기') : null));
      if (owner && hostOpen) {
        els.pause = h('button', { type: 'button', class: 'btn sm line', onclick: function () { act(live.pausedAt ? 'resume' : 'pause'); } }, '잠시 멈춤');
        els.queue = h('div', { class: 'queue' });
        root.appendChild(h('section', { class: 'host', 'aria-label': '진행' },
          h('div', { class: 'host-h' }, h('span', null, '진행 ✦ 방장만 보임'), h('button', { type: 'button', class: 'ghost', style: 'color:var(--dim)', onclick: function () { hostOpen = false; draw(); } }, '접기')),
          els.queue,
          h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn sm line', onclick: function () { act('prev'); } }, '이전 제목'), els.pause,
            h('button', { type: 'button', class: 'btn sm ink', onclick: function () { act('next'); } }, '다음 제목'),
            h('button', { type: 'button', class: 'btn sm', onclick: function () { U.ask('기도를 마칠까요? 모두의 화면이 마침으로 바뀝니다.', '기도 마치기').then(function (ok) { if (ok) act('end'); }); } }, '기도 마치기'))));
      }
      slide(); paint();
      if (window.Sky) Sky.anchor(els.halo);
    }
    function slide() {
      shown = live.index; var it = list[shown], nT = sess.themes.length;
      U.clear(els.slide); els.after = false;
      if (!it) { U.add(els.slide, [h('p', { class: 'eyebrow' }, room.name), h('h1', { class: 'big' }, h('span', null, '함께'), h('em', null, '기도합니다.'))]); return; }
      var t = U.kin(it.title, 'big' + (it.title.length > 14 ? ' long' : ''));
      U.add(els.slide, [h('p', { class: 'eyebrow', style: 'animation:rise .6s both' }, kindOf(it, shown, nT, sess.topics.length) + ' ✦ ' + (it.reading ? '낭독 ' + U.mmss(it.reading.durationSec) : '글') + ' ✦ ' + U.two(shown + 1) + '/' + U.two(list.length)),
        t, h('p', { class: 'cap swap', style: 'animation-delay:.3s' }, it.body || '')]);
      els.idx.textContent = U.two(shown + 1);
      els.tDur.textContent = U.mmss(durOf(it));
      if (els.queue) { U.clear(els.queue); list.forEach(function (x, i) { var sp = h('span', { class: i === shown ? 'cur' : i < shown ? 'done' : '' }, (x.unit ? '교회 ' + U.UNIT_NAME[x.unit] : (i - nT + 1)) + ' · ' + x.title); els.queue.appendChild(sp); if (i === shown && sp.scrollIntoView) setTimeout(function () { try { els.queue.scrollLeft = sp.offsetLeft - 20; } catch (e) {} }, 0); }); }
      loadAudio(it);
      // 이 제목이 끝나는 때에 맞춰 한 번 더 물어본다 (2~3초 기다리지 않고 바로 넘어가도록)
      clearTimeout(edgeT);
      if (!live.pausedAt) { var left = durOf(it) - elapsed(); if (left > 0 && shown < list.length - 1) edgeT = setTimeout(function () { clearTimeout(pollT); poll(); }, left * 1000 + 250); }
    }
    function loadAudio(it) {
      audio.pause(); audioReady = false; audioFor = it && it.reading ? it.reading.audioId : null;
      if (!audioFor) return;
      var want = audioFor;
      function use(u) { if (want !== audioFor) return; audio.src = u; audioReady = true; sync(true); }
      if (urls[want]) { use(urls[want]); return; }
      Store.getAudio(want).then(function (blob) { urls[want] = URL.createObjectURL(blob); if (window.Sky) Sky.voiceLoad(want, blob); use(urls[want]); }, function () { if (want === audioFor) audioFor = null; });
    }
    // 같이 듣기: 모두가 같은 시각 기준으로 같은 곳을 듣는다
    function sync(force) {
      if (phase !== 'live' || !audioFor || !audioReady) return;
      var it = list[shown], pos = elapsed(), playing = !live.pausedAt && pos >= 0 && pos < durOf(it);
      if (!playing) { if (!audio.paused) audio.pause(); return; }
      if (needTap && !force) return;
      if (audio.paused) {
        try { audio.currentTime = pos; } catch (e) {}
        var p = audio.play(); if (p && p.catch) p.catch(function (e) { if (e && e.name === 'NotAllowedError') { needTap = true; if (els.tap) els.tap.hidden = false; } });   // 다른 제목으로 넘어가며 끊긴 것(AbortError)은 문제가 아니다
      } else if (Math.abs(audio.currentTime - pos) > 0.8 && isFinite(audio.duration || 1)) { try { audio.currentTime = pos; } catch (e) {} }
    }
    function paint() {
      if (phase !== 'live' || !els.bar) return;
      var it = list[shown], d = durOf(it), e = U.clamp(elapsed(), 0, d), last = shown >= list.length - 1, done = elapsed() >= d;
      els.bar.style.width = (list.length ? e / d * 100 : 100).toFixed(1) + '%'; els.tNow.textContent = U.mmss(e);
      var st = live.pausedAt ? '잠시 멈춤' : done ? (last ? '낭독 끝 · 함께 기도' : '다음 제목으로') : (it && it.reading ? '낭독 중' : '글 읽는 중');
      if (els.state.textContent !== st) { els.state.textContent = st; els.state.className = 'tagc' + (live.pausedAt ? ' coral' : done && last ? ' now' : ''); }
      var who = live.people + '명이 함께 기도하고 있습니다';
      if (els.who.textContent !== who) els.who.textContent = who;
      if (els.pause) els.pause.textContent = live.pausedAt ? '이어서 하기' : '잠시 멈춤';
      sky();
      if (done && last && !live.pausedAt && !els.after) {
        els.after = true;
        els.slide.appendChild(h('p', { class: 'cap swap', style: 'color:var(--acc);font-weight:700' }, link(room.discordUrl) ? '낭독이 끝났습니다. 디스코드 통화로 이어서 기도하거나, "아멘"으로 함께해 주세요.' : '낭독이 끝났습니다. 각자의 자리에서 이어서 기도하고, "아멘"으로 함께해 주세요.'));
      }
    }
    var hudAt = 0, syncAt = 0;
    function frame(t) {
      if (phase === 'scheduled') { if (t - hudAt > 1) { hudAt = t; if (els.count) els.count(); } return; }
      if (phase !== 'live') return;
      paint();
      if (window.Sky) {   // 고리는 지금 읽는 곳의 소리 크기로 울린다. 글만 있는 제목은 숨 쉬듯 움직인다
        var it = list[shown], pos = elapsed();
        if (live.pausedAt) Sky.voice(0);
        else if (it && audioFor && audioReady && pos < durOf(it)) Sky.voiceAt(audioFor, !audio.paused && Math.abs(audio.currentTime - pos) < 0.3 ? audio.currentTime : pos);   // 소리가 제때 나오고 있으면 소리의 시계를, 아니면 모두가 같이 쓰는 시계를 따른다
        else Sky.voice(null);
      }
      if (t - syncAt > 0.25) { syncAt = t; sync(false); }
      if (t - hudAt > 1) { hudAt = t; hudText(); }
    }
    function bump(n, mine) {
      els.amenN.textContent = String(n); hudText();   // 위 띠의 아멘 수도 같이 올린다
      els.amen.classList.remove('pop'); void els.amen.offsetWidth; els.amen.classList.add('pop');
      U.burstFrom(els.amen, mine ? 1 : 0.35);
    }
    function amen() {
      live.amen++; bump(live.amen, true);
      Store.amen(id).then(function (l) { if (ctx.alive() && phase === 'live') { live.amen = Math.max(live.amen, l.amen); els.amenN.textContent = String(live.amen); } }, U.oops);
    }
    function drawEnd() {
      root.className = 'fin';
      var nT = sess.themes.length, pbs = [];
      ctx.onLeave(function () { pbs.forEach(function (b) { b.stop(); }); });
      U.add(root, [
        h('div', { class: 'fin-hero' },   // 첫 화면은 해돋이가 보이도록 비워 두고, 다시 듣기는 그 아래에 둔다
          h('p', { class: 'eyebrow rise' }, room.name + ' ✦ ' + U.when(sess.startAt) + ' ✦ 마침'),
          h('h1', { class: 'big' }, h('em', { class: 'rise d1' }, (live.people || sess.people) + '명이'), h('span', { class: 'rise d2' }, '함께 기도'), h('span', { class: 'rise d3' }, '했습니다.')),
          h('p', { class: 'sub rise d4' }, '아멘 ' + (live.amen || sess.amen) + '번. 기도를 부탁한 분들에게 "' + (live.people || sess.people) + '명이 함께 기도했습니다"가 전해집니다.'),
          h('div', { class: 'acts rise d4' }, h('a', { class: 'btn glow', href: '#/today' }, '오늘로'), h('a', { class: 'btn line', href: '#/mine' }, '내 기도 보기'), h('a', { class: 'btn line', href: '#/room/' + room.id }, room.name), discordBtn())),
        h('p', { class: 'h-sec' }, '다시 듣기', h('span', null, '기도한 순서 그대로')),
        U.stag('rows', list.map(function (it, i) {
          var pb = it.reading ? U.playButton(it.reading.audioId, it.title) : null; if (pb) pbs.push(pb);
          return h('div', { class: 'row', style: 'align-items:flex-start' }, pb || h('span', { class: 'sq c-coal', style: 'font-size:12px' }, '글'),
            h('span', { class: 'grow' }, h('small', null, kindOf(it, i, nT, sess.topics.length) + (it.reading ? ' · 낭독 ' + U.mmss(it.reading.durationSec) : '')), h('b', null, it.title), it.body ? h('small', { style: 'color:var(--ink);font-size:14px;line-height:1.6' }, it.body) : null));
        }))
      ]);
      if (!U.still) ctx.later(function () { var s = U.$('stage').getBoundingClientRect(); U.burst(s.width * 0.3, s.height * 0.62, 1.2); }, 500);   // 하늘의 불꽃 일곱 발은 Sky 가 올린다
    }
  });

  // ================= 설교 듣기 =================
  A.route(/^\/sermon(?:\/([^/]+))?$/, function (ctx, id) {
    return Store.getChurch().then(function (church) {
      var sm = id ? church.sermons.filter(function (s) { return s.id === id; })[0] : church.sermons[0];
      ctx.hud({ sec: 1, name: '설교', room: (window.APP_CONFIG && APP_CONFIG.churchName) || '' });
      if (!sm) { ctx.show(h('div', { class: 'hello' }, h('p', { class: 'eyebrow' }, '설교'), h('h1', { class: 'title' }, id ? '없는 설교입니다' : '아직 올라온 설교가 없습니다'), h('div', { class: 'acts' }, h('a', { class: 'btn', href: '#/today' }, '오늘로')))); return; }
      var gname = Views.gName(church, sm.type), yt = link(sm.youtubeUrl), hasAudio = !!sm.audioId;
      var words = sm.title.trim().split(/\s+/), lastW = words.length > 1 ? words.pop() : null;
      var titleEl = h('h1', { class: 'big' + (sm.title.length > 12 ? ' long' : '') }, h('span', { class: 'rise d1' }, words.join(' ')), lastW ? h('em', { class: 'rise d2' }, lastW + (/[.?!]$/.test(lastW) ? '' : '.')) : null);
      var lines = String(sm.text || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean);
      var say = [h('a', { class: 'back', href: '#/today' }, '‹ 오늘'), h('p', { class: 'eyebrow rise' }, gname + ' ✦ ' + U.md(sm.date) + ' ✦ ' + (sm.authorName || '')), titleEl];
      var cam = null, below;

      if (hasAudio) {
        // 음성 설교: 소리 크기 → 입 벌림, 음색 → 입 너비 (초안의 분석을 그대로 옮김)
        var cap = h('p', { class: 'cap rise d3' }, (sm.scripture ? sm.scripture + '. ' : '') + '재생을 누르면 음성에 맞춰 입이 움직입니다.');
        var playBtn = h('button', { type: 'button', class: 'play', 'aria-pressed': 'false', 'aria-label': '설교 듣기' }, h('i'));
        var pBar = h('i'), pNow = h('span', null, '0:00'), pDur = h('span', null, U.mmss(sm.durationSec)), vis = h('b', null, '닫힘'), lv = h('span', { class: 'lv', 'aria-hidden': 'true' }), lvBars = [];
        for (var i = 0; i < 14; i++) { var b = h('i'); lv.appendChild(b); lvBars.push(b); }
        var toonEl = h('div', { class: 'toon' });
        cam = h('div', { class: 'cam' }, h('span', { class: 'ball a' }), h('span', { class: 'ball b' }), h('span', { class: 'ball c' }), h('span', { class: 'floor' }), toonEl, h('span', { class: 'tag l' }, gname), h('span', { class: 'tag r' }, '음성 → 입 모양'));
        var toon = window.Toon ? Toon.create(toonEl) : null;
        var AC = null, an = null, buf = null, src = null, startAt = 0, off = 0, playing = false, td, fd, lineIdx = -1, peak = 0.06, loading = false;
        var marks = (function () { var tot = 0, acc = 0, out = []; lines.forEach(function (l) { tot += l.length + 4; }); lines.forEach(function (l) { acc += l.length + 4; out.push(acc / tot); }); return out; })();
        var ensure = function () {
          if (AC) return true;
          var C = window.AudioContext || window.webkitAudioContext; if (!C) { U.toast('이 브라우저에서는 소리를 분석할 수 없습니다'); return false; }
          AC = new C(); an = AC.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.55; an.connect(AC.destination);
          td = new Uint8Array(an.fftSize); fd = new Uint8Array(an.frequencyBinCount); return true;
        };
        var pos = function () { return buf ? (playing ? Math.min(off + AC.currentTime - startAt, buf.duration) : off) : 0; };
        var setUI = function () { playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false'); playBtn.setAttribute('aria-label', playing ? '설교 멈추기' : '설교 듣기'); };
        var setCap = function (t) { cap.textContent = t; cap.classList.remove('rise', 'd3', 'swap'); void cap.offsetWidth; cap.classList.add('swap'); };
        var start = function () {
          if (!buf) return;
          if (AC.state === 'suspended') AC.resume();
          if (off >= buf.duration - 0.05) off = 0;
          src = AC.createBufferSource(); src.buffer = buf; src.connect(an);
          var mine = src; src.onended = function () { if (src === mine && playing) { playing = false; off = 0; lineIdx = -1; setUI(); } };
          src.start(0, off); startAt = AC.currentTime; playing = true; setUI();
        };
        var pause = function () { if (!playing) return; off = pos(); playing = false; try { src.onended = null; src.stop(); } catch (e) {} setUI(); };
        playBtn.addEventListener('click', function () {
          if (playing) { pause(); return; }
          if (buf) { start(); return; }
          if (loading || !ensure()) return;
          loading = true; if (AC.state === 'suspended') AC.resume();
          Store.getAudio(sm.audioId).then(function (blob) { return blob.arrayBuffer(); }).then(function (ab) {
            return new Promise(function (res, rej) { AC.decodeAudioData(ab, res, rej); });
          }).then(function (b) { loading = false; if (!ctx.alive()) return; buf = b; off = 0; pDur.textContent = U.mmss(b.duration); start(); },
            function (e) { loading = false; U.toast((e && !(window.DOMException && e instanceof DOMException) && /[가-힣]/.test(e.message || '') && e.message) || '이 음성은 열 수 없습니다'); });
        });
        var band = function (a, b2) { var hz = AC.sampleRate / an.fftSize, i0 = Math.max(1, Math.floor(a / hz)), i1 = Math.min(fd.length - 1, Math.ceil(b2 / hz)), s = 0; for (var k = i0; k <= i1; k++) s += fd[k]; return s / ((i1 - i0 + 1) * 255); };
        ctx.tick(function (t, dt) {
          var open = 0, w = 1, label = '닫힘', k;
          if (playing && an) {
            an.getByteTimeDomainData(td); var s = 0, v;
            for (k = 0; k < td.length; k++) { v = (td[k] - 128) / 128; s += v * v; }
            var rms = Math.sqrt(s / td.length);
            an.getByteFrequencyData(fd);
            var lo = band(250, 800), mi = band(800, 1800), hi = band(1800, 4200), tot = lo + mi + hi + 0.0001;
            peak = Math.max(peak * 0.997, rms, 0.06);
            open = Math.pow(U.clamp((rms - 0.012) / (peak * 0.85), 0, 1), 0.8);
            w = U.clamp(1 + (hi / tot - 0.26) * 1.7 - (lo / tot - 0.5) * 0.9, 0.68, 1.3);
            label = open < 0.1 ? '닫힘' : (w < 0.86 ? '오 · 우' : (w > 1.12 ? '이 · 에' : '아'));
            for (k = 0; k < lvBars.length; k++) lvBars[k].style.height = Math.max(8, fd[2 + k * 5] / 255 * 100) + '%';
          } else { for (k = 0; k < lvBars.length; k++) lvBars[k].style.height = '8%'; }
          if (toon) toon.update(open, w, dt, t);
          if (window.Sky) Sky.voice(playing ? open : 0);   // 목소리 크기에 수평선 빛이 따라 밝아진다
          window.__toon = { open: open, width: w, playing: playing };
          if (vis.textContent !== label) vis.textContent = label;
          if (buf) {
            var p = pos(), fr = p / buf.duration;
            pBar.style.width = (fr * 100).toFixed(1) + '%'; pNow.textContent = U.mmss(p);
            if (playing && lines.length) { var n = 0; while (n < marks.length - 1 && fr > marks[n]) n++; if (n !== lineIdx) { lineIdx = n; setCap(lines[n]); } }
          }
        });
        ctx.bar(function () { return buf ? pos() / buf.duration : 0; });
        ctx.onLeave(function () { pause(); if (toon) toon.destroy(); if (AC) { try { AC.close(); } catch (e) {} } window.__toon = null; if (window.Sky) Sky.voice(null); });
        say.push(cap, h('div', { class: 'ctl rise d3' }, playBtn, h('div', { class: 'track' }, h('div', { class: 'bar' }, pBar), h('div', { class: 't' }, pNow, pDur))),
          h('div', { class: 'tools rise d4' }, h('span', { class: 'meter' }, '입 모양 ', vis, lv), yt ? h('a', { class: 'ghost', href: yt, target: '_blank', rel: 'noopener' }, '유튜브에서 보기') : null));
      } else {
        if (sm.scripture) say.push(h('p', { class: 'cap rise d3', style: 'min-height:0;color:var(--acc);font-family:var(--font-serif);font-style:italic' }, sm.scripture));
        if (yt) say.push(h('div', { class: 'acts rise d3' }, h('a', { class: 'btn glow', href: yt, target: '_blank', rel: 'noopener' }, '유튜브에서 보기 (새 창)')), h('p', { class: 'note rise d4' }, '유튜브 영상은 새 창에서 열립니다.'));
        if (sm.text) say.push(h('p', { class: 'prose rise d4' }, sm.text));
      }
      if (hasAudio && lines.length) say.push(h('details', { class: 'fold rise d4' }, h('summary', null, '설교 글 보기'), h('p', { class: 'prose' }, sm.text)));

      var today = new Date().getDay();
      below = h('div', { class: 'below' },
        h('div', null, h('p', { class: 'h-sec' }, '이번 주 교회 모임'), h('div', { class: 'rows' }, church.gatherings.filter(function (g) { return g.on; }).map(function (g) {
          return h('div', { class: 'row' }, h('span', { class: 'grow' }, h('b', null, g.name), h('small', null, U.daysText(g.days) + ' ' + g.time + (g.alarmBeforeMin ? ' · ' + g.alarmBeforeMin + '분 전 알림' : ' · 올리면 알림'))), h('span', { class: 'tagc' + (g.days.indexOf(today) >= 0 ? ' now' : '') }, g.days.indexOf(today) >= 0 ? '오늘' : '예정'));
        }))),
        h('div', null, h('p', { class: 'h-sec' }, '설교 모아 보기'), h('div', { class: 'rows' }, church.sermons.slice(0, 8).map(function (s) {
          return h('a', { class: 'row' + (s.id === sm.id ? ' sel' : ''), href: '#/sermon/' + s.id }, h('span', { class: 'grow' }, h('b', null, s.title), h('small', null, Views.gName(church, s.type) + ' · ' + U.md(s.date) + (s.scripture ? ' · ' + s.scripture : ''))), h('span', { class: 'tag' }, s.audioId ? '음성' : s.youtubeUrl ? '유튜브' : '글'));
        }))));
      ctx.show(h('div', { class: 'sermon' + (cam ? '' : ' solo') }, h('div', { class: 'say' }, say), cam), below);
    });
  });
})();
