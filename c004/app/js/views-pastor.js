/* 목사님 화면: 교회 모임 설정, 짧은 설교 올리기, 교회 기도 주제 */
(function () {
  'use strict';
  var U = window.UI, h = U.h, A = window.App;
  var BACK = { href: '#/settings', label: '설정으로' };
  function needPastor() { if (!A.me().isPastor) throw new Error('목사님만 볼 수 있는 화면입니다. 설정에서 교회 코드를 넣어 주세요'); }

  // ---------- 교회 모임 설정 ----------
  A.route(/^\/church\/meet$/, function (ctx) {
    needPastor();
    return Store.getChurch().then(function (church) {
      var cards = church.gatherings.map(function (g) {
        var sumEl = h('p', { class: 'kind' }, '');
        function sum() { sumEl.textContent = g.on ? U.daysText(g.days) + ' ' + U.clockHM(g.time) + ' · ' + (g.alarmBeforeMin ? g.alarmBeforeMin + '분 전에 알림' : '시작할 때 알림') : '꺼 두었습니다'; }
        function save(patch) { for (var k in patch) g[k] = patch[k]; sum(); Store.saveGathering({ id: g.id, name: g.name, days: g.days, time: g.time, alarmBeforeMin: g.alarmBeforeMin, on: g.on }).then(function () { U.toast(g.name + ' 저장했습니다'); if (window.Alarms) Alarms.check(); }, U.oops); }
        var time = h('input', { class: 'inp', type: 'time', value: g.time, onchange: function () { if (time.value) save({ time: time.value }); } });
        sum();
        return [U.sec(g.name), h('section', { class: 'card fields' }, sumEl,
          U.group(U.sw('이 모임 알리기', g.on, function (v) { save({ on: v }); }, '끄면 알람과 모임 목록에서 빠집니다')),
          h('div', null, U.sec('요일'), U.dayPick(g.days, function (v) { save({ days: v }); })),
          U.field('시간', time),
          U.field('알림 보내는 때', U.select(U.ALARM_OPTS.concat([{ value: 40, label: '40분 전' }]).sort(function (a, b) { return a.value - b.value; }), g.alarmBeforeMin, function (v) { save({ alarmBeforeMin: Number(v) }); })))];
      });
      var name = h('input', { class: 'inp', type: 'text', maxlength: '20', placeholder: '예: 청년부 예배 준비' });
      ctx.page({ back: BACK, title: '교회 모임 설정',
        guide: '교회 모임 설정 화면입니다. 모임마다 요일과 시간, 알림 보내는 때를 정합니다. 지금 모임은 ' + church.gatherings.length + '가지입니다. 고치면 바로 저장됩니다. 맨 아래에서 모임 종류를 더할 수 있습니다.',
        body: [h('p', { class: 'lead' }, '교회 모임의 요일과 시간을 정합니다.', h('small', null, '모든 교인에게 보입니다. 고치면 바로 저장됩니다.')),
          cards,
          U.sec('모임 종류 더하기'),
          h('form', { class: 'card fields', onsubmit: function (ev) { ev.preventDefault(); Store.saveGathering({ name: name.value, days: [], time: '19:00', alarmBeforeMin: 30, on: true }).then(function () { U.toast('모임 종류를 더했습니다. 요일과 시간을 정해 주세요'); A.render(); }, U.oops); } },
            U.field('모임 이름', name), h('button', { type: 'submit', class: 'btn line' }, '더하기'))] });
    });
  });

  // ---------- 짧은 설교 올리기 ----------
  A.route(/^\/church\/sermon$/, function (ctx) {
    needPastor();
    return Store.getChurch().then(function (church) {
      var edit = church.sermons.filter(function (s) { return s.id === ctx.q.id; })[0] || null;
      var st = { type: edit ? edit.type : (church.gatherings[0] ? church.gatherings[0].type : 'daily'), mode: edit ? (edit.audioId ? 'audio' : edit.youtubeUrl ? 'youtube' : 'text') : 'text', reading: edit && edit.audioId ? { kind: 'record', audioId: edit.audioId, durationSec: edit.durationSec } : null };
      var title = h('input', { class: 'inp', type: 'text', maxlength: '40', value: edit ? edit.title : '', placeholder: '예: 두려워하지 말라' });
      var scripture = h('input', { class: 'inp', type: 'text', maxlength: '40', value: edit ? edit.scripture : '', placeholder: '예: 이사야 41:10' });
      var text = h('textarea', { class: 'inp', rows: '7', placeholder: '전할 말씀을 적어 주세요. 줄을 바꿔 쓰면 한 줄씩 보입니다.' }); text.value = edit ? edit.text : '';
      var url = h('input', { class: 'inp', type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', value: edit ? edit.youtubeUrl : '', placeholder: 'https://youtu.be/…' });
      var rec = U.recorder({ reading: st.reading, hint: '녹음하면 말씀 화면의 캐릭터가 이 음성에 맞춰 입을 움직입니다.', onChange: function (r) { st.reading = r; } });
      ctx.onLeave(function () { rec.destroy(); });
      var fAudio = h('div', { class: 'card stack', hidden: st.mode !== 'audio' }, h('p', { class: 'kind' }, '음성 녹음'), rec);
      var fUrl = h('div', { hidden: st.mode !== 'youtube' }, U.field('유튜브 주소', url, '유튜브 설교는 새 창에서 열립니다. 유튜브 소리로는 캐릭터의 입이 움직이지 않습니다.'));
      var textLab = document.createTextNode(st.mode === 'text' ? '글' : '글 (없어도 됩니다)');
      var fText = h('div', null, h('label', { class: 'lab' }, textLab, text), h('p', { class: 'note', style: 'margin-top:6px' }, '글만 올리면 말씀 화면의 "읽어 주기"로 기기가 읽어 드립니다.'));
      var btn = h('button', { type: 'submit', class: 'btn' }, edit ? '고친 설교 올리기' : '모든 교인에게 올리기');
      function submit(ev) {
        ev.preventDefault(); btn.disabled = true;
        Store.saveSermon({ id: edit ? edit.id : undefined, type: st.type, title: title.value, scripture: scripture.value, text: text.value,
          audioId: st.mode === 'audio' && st.reading ? st.reading.audioId : '', durationSec: st.mode === 'audio' && st.reading ? st.reading.durationSec : 0,
          youtubeUrl: st.mode === 'youtube' ? url.value : '', date: edit ? edit.date : U.iso(new Date()) }).then(function (s) {
          U.toast('설교를 올렸습니다'); A.go('/sermon/' + s.id);
        }, function (e) { btn.disabled = false; U.oops(e); });
      }
      ctx.page({ back: BACK, title: edit ? '설교 고치기' : '짧은 설교 올리기',
        guide: '짧은 설교 올리기 화면입니다. 설교의 종류를 고르고 제목과 본문 말씀을 적으세요. 전하는 방법은 글, 음성 녹음, 유튜브 가운데서 고릅니다. 음성으로 올리면 말씀 화면의 캐릭터가 목소리에 맞춰 입을 움직입니다. 다 적었으면 초록색 단추를 눌러 모든 교인에게 올립니다. 아래에는 올린 설교 ' + church.sermons.length + '편이 있고, 고치거나 내릴 수 있습니다.',
        body: [h('form', { class: 'fields', onsubmit: submit },
          h('p', { class: 'lead' }, '짧은 설교를 올립니다.', h('small', null, '모든 교인의 말씀 화면에 나옵니다.')),
          h('div', null, U.sec('종류'), U.seg(church.gatherings.map(function (g) { return { value: g.type, label: g.name }; }), st.type, function (v) { st.type = v; }, '종류')),
          U.field('제목', title), U.field('본문 말씀', scripture),
          h('div', null, U.sec('전하는 방법'), U.seg([{ value: 'text', label: '글' }, { value: 'audio', label: '음성 녹음' }, { value: 'youtube', label: '유튜브' }], st.mode, function (v) { st.mode = v; fAudio.hidden = v !== 'audio'; fUrl.hidden = v !== 'youtube'; textLab.nodeValue = v === 'text' ? '글' : '글 (없어도 됩니다)'; }, '전하는 방법')),
          fAudio, fUrl, fText, btn, edit ? h('a', { class: 'btn line sm', href: '#/church/sermon' }, '새 설교 쓰기') : null),
          U.sec('올린 설교 ' + church.sermons.length + '편'),
          church.sermons.length ? U.group(church.sermons.map(function (s) {
            return h('div', { class: 'item' }, h('div', null, h('b', null, s.title), h('small', null, Views.gName(church, s.type) + ' · ' + U.md(s.date) + ' · ' + (s.audioId ? '음성 ' + U.durText(s.durationSec) : s.youtubeUrl ? '유튜브' : '글'))),
              h('div', { class: 'minis' }, h('a', { class: 'mini on', href: '#/sermon/' + s.id }, '보기'), h('a', { class: 'mini', href: '#/church/sermon?id=' + s.id }, '고치기'),
                h('button', { type: 'button', class: 'mini warn', onclick: function () { U.ask('"' + s.title + '" 설교를 내릴까요?', '내리기', true).then(function (ok) { if (ok) Store.deleteSermon(s.id).then(function () { U.toast('설교를 내렸습니다'); A.render(); }, U.oops); }); } }, '내리기')));
          })) : h('p', { class: 'empty' }, '아직 올린 설교가 없습니다.')] });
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
    needPastor();
    return Store.getChurch().then(function (church) {
      var body = [h('p', { class: 'lead' }, '교회가 함께 드리는 기도 주제입니다.', h('small', null, '"지금"인 주제는 모든 방의 기도 순서 맨 앞에 연간, 월간, 주간 순으로 들어갑니다.'))], cur = U.periodKeys(), nowN = 0;
      ['year', 'month', 'week'].forEach(function (unit) {
        var keys = slots(unit);
        church.themes.forEach(function (t) { if (t.unit === unit && t.state !== 'past' && keys.indexOf(t.periodKey) < 0) keys.push(t.periodKey); });
        keys.sort();
        body.push(U.sec(U.UNIT_NAME[unit] + ' · ' + (unit === 'year' ? '올해와 내년' : unit === 'month' ? '달마다' : '주마다')));
        body.push(U.group(keys.map(function (key) {
          var t = church.themes.filter(function (x) { return x.unit === unit && x.periodKey === key; })[0], isNow = key === cur[unit];
          if (t && isNow) nowN++;
          return U.row({ href: '#/church/theme/' + unit + '/' + key, title: t ? t.title : '아직 없음', sub: U.periodLabel(unit, key) + (t && t.reading ? ' · 낭독 ' + U.durText(t.reading.durationSec) : ''),
            val: t ? (isNow ? '지금' : '예정') : '넣기', dim: !isNow });
        })));
      });
      body.push(h('p', { class: 'note box', style: 'margin-top:14px' }, '기간이 되면 저절로 들어가고, 지나면 저절로 빠집니다. 방장은 빼거나 순서를 바꿀 수 없습니다. 각각 1분 안쪽으로 짧게 쓰면 좋습니다.'));
      ctx.page({ back: BACK, title: '교회 기도 주제', body: body,
        guide: '교회 기도 주제 화면입니다. 연간은 올해와 내년, 월간은 달마다, 주간은 주마다 주제를 미리 넣어 둘 수 있습니다. 지금 기도 순서에 들어가 있는 주제는 ' + nowN + '개입니다. 넣거나 고칠 기간을 눌러 주세요. 기간이 되면 모든 방의 기도 순서 맨 앞에 저절로 들어갑니다.' });
    });
  });
  A.route(/^\/church\/theme\/(year|month|week)\/([^/]+)$/, function (ctx, unit, key) {
    needPastor();
    return Store.getChurch().then(function (church) {
      var t = church.themes.filter(function (x) { return x.unit === unit && x.periodKey === key; })[0] || null, reading = t ? t.reading : null;
      var isNow = key === U.periodKeys()[unit], label = U.periodLabel(unit, key);
      var title = h('input', { class: 'inp', type: 'text', maxlength: '40', value: t ? t.title : '', placeholder: '예: 치료 중인 성도들의 회복' });
      var body = h('textarea', { class: 'inp', rows: '5', placeholder: '함께 읽을 기도문을 적어 주세요.' }); body.value = t ? t.body : '';
      var rec = U.recorder({ reading: reading, hint: '낭독은 넣지 않아도 됩니다. 없으면 글을 보여 주고, 음성 안내를 켠 분에게는 기기가 읽어 드립니다.', onChange: function (r) { reading = r; } });
      ctx.onLeave(function () { rec.destroy(); });
      var btn = h('button', { type: 'submit', class: 'btn' }, t ? '고친 주제 올리기' : '주제 올리기');
      function submit(ev) {
        ev.preventDefault(); btn.disabled = true;
        Store.saveTheme({ id: t ? t.id : undefined, unit: unit, periodKey: key, title: title.value, body: body.value, reading: reading }).then(function () { U.toast(label + ' 주제를 올렸습니다'); A.go('/church/themes'); }, function (e) { btn.disabled = false; U.oops(e); });
      }
      ctx.page({ back: { href: '#/church/themes', label: '교회 기도 주제' }, title: t ? '주제 고치기' : '주제 넣기',
        guide: U.UNIT_NAME[unit] + ' 기도 주제를 ' + (t ? '고치는' : '넣는') + ' 화면입니다. 기간은 ' + label + '입니다. 주제와 함께 읽을 기도문을 적고, 원하면 낭독을 녹음한 뒤, 초록색 단추를 눌러 올리세요. ' + (isNow ? '올리면 지금부터 모든 방의 기도 순서 맨 앞에 들어갑니다.' : '기간이 되면 모든 방의 기도 순서 맨 앞에 저절로 들어갑니다.'),
        body: h('form', { class: 'fields', onsubmit: submit },
          h('p', { class: 'lead' }, U.UNIT_NAME[unit] + ' 주제 · ' + label, h('small', null, isNow ? '올리면 지금부터 모든 방의 기도 순서 맨 앞에 들어갑니다.' : '기간이 되면 모든 방의 기도 순서 맨 앞에 저절로 들어갑니다.')),
          U.field('주제', title), U.field('기도문', body),
          h('div', { class: 'card stack' }, h('p', { class: 'kind' }, '낭독 (없어도 됩니다)'), rec),
          btn,
          t ? h('button', { type: 'button', class: 'btn warn sm', onclick: function () { U.ask(label + ' 주제를 지울까요?', '지우기', true).then(function (ok) { if (ok) Store.deleteTheme(t.id).then(function () { U.toast('주제를 지웠습니다'); A.go('/church/themes'); }, U.oops); }); } }, '이 주제 지우기') : null) });
    });
  });
})();
