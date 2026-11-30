/* 목사님 화면: 교회 모임 설정, 짧은 설교 올리기, 교회 기도 주제 */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  function needPastor() { if (!A.me().isPastor) throw new Error('목사님만 볼 수 있는 화면입니다. 설정에서 교회 코드를 넣어 주세요'); }
  function head(eyebrow, a, b, sub, extra) {
    return h('div', { class: 'page-head' },
      h('a', { class: 'back', href: '#/settings' }, '‹ 설정'),
      h('p', { class: 'eyebrow rise' }, eyebrow),
      h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, a), h('em', { class: 'rise d2', style: 'display:block' }, b)),
      sub ? h('p', { class: 'sub rise d3' }, sub) : null, extra || null);
  }

  // ---------- 교회 모임 설정 ----------
  A.route(/^\/church\/meet$/, function (ctx) {
    needPastor(); ctx.hud({ sec: 5, name: '교회 모임 설정' });
    return Store.getChurch().then(function (church) {
      var cards = church.gatherings.map(function (g) {
        var sumEl = h('span', null, '');
        function sum() { sumEl.textContent = g.on ? U.daysText(g.days) + ' ' + g.time + ' · ' + (g.alarmBeforeMin ? g.alarmBeforeMin + '분 전 알림' : '시작할 때 알림') : '꺼 둠'; }
        function save(patch) { for (var k in patch) g[k] = patch[k]; sum(); Store.saveGathering({ id: g.id, name: g.name, days: g.days, time: g.time, alarmBeforeMin: g.alarmBeforeMin, on: g.on }).then(function () { U.toast(g.name + ' 저장했습니다'); if (window.Alarms) Alarms.check(); }, U.oops); }
        var time = h('input', { class: 'inp', type: 'time', value: g.time, onchange: function () { if (time.value) save({ time: time.value }); } });
        sum();
        return h('section', { class: 'panel' },
          h('div', { class: 'tile-top', style: 'opacity:1;color:var(--dim)' }, h('span', null, g.type === 'daily' ? '날마다' : '교회 모임'), sumEl),
          U.sw(g.name, g.on, function (v) { save({ on: v }); }),
          h('div', { class: 'f' }, h('span', { class: 'lbl' }, '요일'), U.dayPick(g.days, function (v) { save({ days: v }); })),
          h('div', { class: 'two' }, U.field('시간', time), U.field('알림', U.select(U.ALARM_OPTS.concat([{ value: 40, label: '40분 전' }]).sort(function (a, b) { return a.value - b.value; }), g.alarmBeforeMin, function (v) { save({ alarmBeforeMin: Number(v) }); }))));
      });
      var name = h('input', { class: 'inp', type: 'text', maxlength: '20', placeholder: '예: 청년부 예배 준비' });
      ctx.show(h('div', { class: 'page' },
        head('교회 전체 ✦ 모든 교인에게 보임', '교회 모임', '설정.', '매일 묵상, 수요예배, 금요기도회, 주일예배 준비의 요일과 시간, 알림을 정합니다. 고치면 바로 저장됩니다.'),
        U.stag('page-body', cards.concat([
          h('form', { class: 'panel', onsubmit: function (ev) { ev.preventDefault(); Store.saveGathering({ name: name.value, days: [], time: '19:00', alarmBeforeMin: 30, on: true }).then(function () { U.toast('모임 종류를 더했습니다. 요일과 시간을 정해 주세요'); A.render(); }, U.oops); } },
            h('h3', { style: 'font-weight:900;font-size:20px' }, '모임 종류 추가'), U.field('모임 이름', name), h('div', { class: 'acts' }, h('button', { type: 'submit', class: 'btn line' }, '추가하기')))]))));
    });
  });

  // ---------- 짧은 설교 올리기 ----------
  A.route(/^\/church\/sermon$/, function (ctx) {
    needPastor(); ctx.hud({ sec: 5, name: '짧은 설교 올리기' });
    return Store.getChurch().then(function (church) {
      var edit = church.sermons.filter(function (s) { return s.id === ctx.q.id; })[0] || null;
      var st = { type: edit ? edit.type : (church.gatherings[0] ? church.gatherings[0].type : 'daily'), mode: edit ? (edit.audioId ? 'audio' : edit.youtubeUrl ? 'youtube' : 'text') : 'text', reading: edit && edit.audioId ? { kind: 'record', audioId: edit.audioId, durationSec: edit.durationSec } : null };
      var title = h('input', { class: 'inp', type: 'text', maxlength: '40', value: edit ? edit.title : '', placeholder: '예: 두려워하지 말라' });
      var scripture = h('input', { class: 'inp', type: 'text', maxlength: '40', value: edit ? edit.scripture : '', placeholder: '예: 이사야 41:10' });
      var text = h('textarea', { class: 'inp', rows: '7', placeholder: '전할 말씀을 적어 주세요. 음성과 함께 올리면 들으면서 한 줄씩 보입니다.' }); text.value = edit ? edit.text : '';
      var url = h('input', { class: 'inp', type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: edit ? edit.youtubeUrl : '', placeholder: 'https://youtu.be/…' });
      var rec = U.recorder({ reading: st.reading, hint: '녹음하면 설교 화면의 캐릭터가 이 음성에 맞춰 입을 움직입니다.', onChange: function (r) { st.reading = r; } });
      ctx.onLeave(function () { rec.destroy(); });
      var fAudio = h('div', { class: 'panel', hidden: st.mode !== 'audio' }, h('span', { class: 'lbl' }, '음성 녹음'), rec);
      var fUrl = h('div', { hidden: st.mode !== 'youtube' }, U.field('유튜브 주소', url, '유튜브 설교는 새 창에서 열립니다. 유튜브 소리는 분석할 수 없어 캐릭터는 나오지 않습니다.'));
      var fText = U.field(st.mode === 'text' ? '글' : '글 (없어도 됩니다)', text);
      var btn = h('button', { type: 'submit', class: 'btn glow wide' }, edit ? '고친 설교 올리기' : '모든 교인에게 올리기');
      function submit(ev) {
        ev.preventDefault(); btn.disabled = true;
        Store.saveSermon({ id: edit ? edit.id : undefined, type: st.type, title: title.value, scripture: scripture.value, text: text.value,
          audioId: st.mode === 'audio' && st.reading ? st.reading.audioId : '', durationSec: st.mode === 'audio' && st.reading ? st.reading.durationSec : 0,
          youtubeUrl: st.mode === 'youtube' ? url.value : '', date: edit ? edit.date : U.iso(new Date()) }).then(function (s) {
          U.burstFrom(btn, 0.7); U.toast('설교를 올렸습니다'); A.go('/sermon/' + s.id);
        }, function (e) { btn.disabled = false; U.oops(e); });
      }
      ctx.show(h('div', { class: 'page' },
        head('교회 전체 ✦ 모든 교인에게 보임', '짧은 설교', edit ? '고치기.' : '올리기.', '종류를 고르고 제목과 본문 말씀을 적은 뒤, 글이나 음성 녹음, 유튜브로 올립니다.'),
        h('div', { class: 'page-body stag' },
          h('form', { style: 'display:flex;flex-direction:column;gap:14px', onsubmit: submit },
            h('div', { class: 'f' }, h('span', { class: 'lbl' }, '종류'), U.seg(church.gatherings.map(function (g) { return { value: g.type, label: g.name }; }), st.type, function (v) { st.type = v; }, '종류')),
            U.field('제목', title), U.field('본문 말씀', scripture),
            h('div', { class: 'f' }, h('span', { class: 'lbl' }, '전하는 방법'), U.seg([{ value: 'text', label: '글' }, { value: 'audio', label: '음성 녹음' }, { value: 'youtube', label: '유튜브' }], st.mode, function (v) { st.mode = v; fAudio.hidden = v !== 'audio'; fUrl.hidden = v !== 'youtube'; fText.querySelector('label').textContent = v === 'text' ? '글' : '글 (없어도 됩니다)'; }, '전하는 방법')),
            fAudio, fUrl, fText, btn),
          h('p', { class: 'h-sec' }, '올린 설교 ', U.two(church.sermons.length)),
          h('div', { class: 'rows' }, church.sermons.map(function (s) {
            return h('div', { class: 'row', style: 'flex-wrap:wrap' }, h('span', { class: 'grow', style: 'min-width:160px' }, h('b', null, s.title), h('small', null, Views.gName(church, s.type) + ' · ' + U.md(s.date) + ' · ' + (s.audioId ? '음성 ' + U.mmss(s.durationSec) : s.youtubeUrl ? '유튜브' : '글'))),
              h('a', { class: 'ghost', href: '#/sermon/' + s.id }, '보기'), h('a', { class: 'ghost', href: '#/church/sermon?id=' + s.id }, '고치기'),
              h('button', { type: 'button', class: 'ghost', onclick: function () { U.ask('"' + s.title + '" 설교를 내릴까요?', '내리기', true).then(function (ok) { if (ok) Store.deleteSermon(s.id).then(function () { U.toast('설교를 내렸습니다'); A.render(); }, U.oops); }); } }, '내리기'));
          })))));
    });
  });

  // ---------- 교회 기도 주제 ----------
  function slots(unit) {
    var now = new Date(), out = [], i, d;
    if (unit === 'year') for (i = 0; i < 2; i++) out.push(String(now.getFullYear() + i));
    if (unit === 'month') for (i = 0; i < 4; i++) { d = new Date(now.getFullYear(), now.getMonth() + i, 1); out.push(d.getFullYear() + '-' + U.two(d.getMonth() + 1)); }
    if (unit === 'week') for (i = 0; i < 4; i++) { d = new Date(U.monday(now).getTime() + i * 7 * 86400000 + 3600000); out.push(U.ymd(U.monday(d))); }
    return out;
  }
  A.route(/^\/church\/themes$/, function (ctx) {
    needPastor(); ctx.hud({ sec: 5, name: '교회 기도 주제' });
    return Store.getChurch().then(function (church) {
      var body = [], cur = U.periodKeys();
      ['year', 'month', 'week'].forEach(function (unit) {
        var keys = slots(unit);
        church.themes.forEach(function (t) { if (t.unit === unit && t.state !== 'past' && keys.indexOf(t.periodKey) < 0) keys.push(t.periodKey); });
        keys.sort();
        body.push(h('p', { class: 'h-sec' }, U.UNIT_NAME[unit], h('span', null, unit === 'year' ? '올해와 내년' : unit === 'month' ? '달마다' : '주마다')));
        body.push(h('div', { class: 'rows' }, keys.map(function (key) {
          var t = church.themes.filter(function (x) { return x.unit === unit && x.periodKey === key; })[0], isNow = key === cur[unit];
          return h('a', { class: 'row', href: '#/church/theme/' + unit + '/' + key }, h('span', { class: 'sq ' + (isNow ? 'c-acc' : 'c-coal'), style: 'width:auto;min-width:64px;padding:0 10px;font-size:13px;font-family:var(--font-mono);font-weight:500' }, U.periodLabel(unit, key)),
            h('span', { class: 'grow' }, t ? h('b', null, t.title) : h('b', { class: 'dim', style: 'font-weight:500' }, '아직 없음'), t && t.reading ? h('small', null, '낭독 ' + U.mmss(t.reading.durationSec)) : null),
            t ? h('span', { class: 'tagc' + (isNow ? ' now' : '') }, isNow ? '지금' : '예정') : h('span', { class: 'tagc ink' }, '넣기'));
        })));
      });
      body.push(h('p', { class: 'note box' }, '"지금"인 주제만 모든 방의 기도 순서 맨 앞에 연간, 월간, 주간 순으로 들어갑니다. 기간이 되면 저절로 들어가고, 지나면 저절로 빠집니다. 방장은 빼거나 순서를 바꿀 수 없습니다.'));
      ctx.show(h('div', { class: 'page' },
        head('교회 전체 ✦ 모든 방의 맨 앞', '교회', '기도 주제.', '연간은 올해와 내년, 월간은 달마다, 주간은 주마다 미리 올려 둡니다. 각각 1분 안쪽으로 짧게 쓰면 좋습니다.'),
        U.stag('page-body', body)));
    });
  });
  A.route(/^\/church\/theme\/(year|month|week)\/([^/]+)$/, function (ctx, unit, key) {
    needPastor(); ctx.hud({ sec: 5, name: '주제 넣기' });
    return Store.getChurch().then(function (church) {
      var t = church.themes.filter(function (x) { return x.unit === unit && x.periodKey === key; })[0] || null, reading = t ? t.reading : null;
      var isNow = key === U.periodKeys()[unit];
      var title = h('input', { class: 'inp', type: 'text', maxlength: '40', value: t ? t.title : '', placeholder: '예: 치료 중인 성도들의 회복' });
      var body = h('textarea', { class: 'inp', rows: '5', placeholder: '함께 읽을 기도문을 적어 주세요.' }); body.value = t ? t.body : '';
      var rec = U.recorder({ reading: reading, hint: '낭독은 넣지 않아도 됩니다. 없으면 글만 8초 동안 보여 줍니다.', onChange: function (r) { reading = r; } });
      ctx.onLeave(function () { rec.destroy(); });
      var btn = h('button', { type: 'submit', class: 'btn glow' }, t ? '고친 주제 올리기' : '주제 올리기');
      function submit(ev) {
        ev.preventDefault(); btn.disabled = true;
        Store.saveTheme({ id: t ? t.id : undefined, unit: unit, periodKey: key, title: title.value, body: body.value, reading: reading }).then(function () { U.burstFrom(btn, 0.7); U.toast(U.periodLabel(unit, key) + ' 주제를 올렸습니다'); A.go('/church/themes'); }, function (e) { btn.disabled = false; U.oops(e); });
      }
      ctx.show(h('div', { class: 'page' },
        h('div', { class: 'page-head' },
          h('a', { class: 'back', href: '#/church/themes' }, '‹ 교회 기도 주제'),
          h('p', { class: 'eyebrow rise' }, '교회 · ' + U.UNIT_NAME[unit] + ' ✦ ' + (isNow ? '지금' : '예정')),
          h('h1', { class: 'title' }, h('span', { class: 'rise d1', style: 'display:block' }, U.periodLabel(unit, key)), h('em', { class: 'rise d2', style: 'display:block' }, t ? '주제 고치기.' : '주제 넣기.')),
          h('p', { class: 'sub rise d3' }, isNow ? '올리면 지금부터 모든 방의 기도 순서 맨 앞에 들어갑니다.' : '기간이 되면 모든 방의 기도 순서 맨 앞에 저절로 들어갑니다.')),
        h('form', { class: 'page-body stag', onsubmit: submit },
          U.field('주제', title), U.field('기도문', body),
          h('div', { class: 'panel' }, h('span', { class: 'lbl' }, '낭독 (선택)'), rec),
          h('div', { class: 'acts' }, btn,
            t ? h('button', { type: 'button', class: 'btn warn', onclick: function () { U.ask(U.periodLabel(unit, key) + ' 주제를 지울까요?', '지우기', true).then(function (ok) { if (ok) Store.deleteTheme(t.id).then(function () { U.toast('주제를 지웠습니다'); A.go('/church/themes'); }, U.oops); }); } }, '지우기') : null))));
    });
  });
})();
