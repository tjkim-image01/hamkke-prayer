/* LocalStore: API.md 의 약속을 이 기기 안에서만 지키는 구현.
   글 자료는 localStorage('hamkke.c004.data') 한 덩어리, 음성은 IndexedDB('hamkke.c004' / audio).
   처음 열면 예시 데이터로 채운다. 기기 하나에서 도는 것이라, 남의 방의 기도 시간은 정한 시각에 저절로 열리고 닫힌다.
   API.md 에 없는 보조 메서드(_ 로 시작): _reset, _clearPastor, _listRoomPosts, _removePost */
(function () {
  'use strict';
  var P = 'hamkke.c004.', KEY = P + 'data', V = 3, MIN = 60000, DAY = 86400000;
  var mem = null, memAudio = {};
  var cfg = function () { return window.APP_CONFIG || {}; };

  function fail(msg) { var e = new Error(msg); e.user = true; throw e; }
  function clone(o) { return o === undefined ? o : JSON.parse(JSON.stringify(o)); }
  function two(n) { return ('0' + n).slice(-2); }
  function iso(d) {
    d = new Date(d);
    var o = -d.getTimezoneOffset(), s = o >= 0 ? '+' : '-'; o = Math.abs(o);
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()) + s + two(Math.floor(o / 60)) + ':' + two(o % 60);
  }
  function ms(x) { return typeof x === 'number' ? x : new Date(x).getTime(); }
  function ymd(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function monday(d) { d = new Date(d); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; }
  function keysOf(date) { var d = new Date(date); return { year: String(d.getFullYear()), month: d.getFullYear() + '-' + two(d.getMonth() + 1), week: ymd(monday(d)) }; }
  function addMonths(d, n) { return new Date(d.getFullYear(), d.getMonth() + n, 1); }
  function uid(d, p) { d.seq = (d.seq || 0) + 1; return p + '-' + Date.now().toString(36) + d.seq; }

  // ---------- 예시 데이터 ----------
  function seed(oldMe) {
    var now = new Date(), t = now.getTime();
    function at(dayOff, h, m) { var x = new Date(now); x.setDate(x.getDate() + dayOff); x.setHours(h, m, 0, 0); return x; }
    function nextAt(h, m) { var x = at(0, h, m); return x.getTime() > t + MIN ? x : at(1, h, m); }
    var soon = new Date(Math.ceil((t + 9 * MIN) / MIN) * MIN);
    var k = keysOf(now), nm = addMonths(now, 1), nw = new Date(monday(now).getTime() + 7 * DAY + 3600000);
    var d = {
      v: V, seq: 0,
      me: { id: 'u-me', name: (oldMe && oldMe.name) || '', isPastor: false },
      rooms: [
        { id: 'r-dawn', name: '새벽기도방', intro: '매일 새벽 5시 30분, 교회와 성도를 위해 함께 기도합니다.', joinMode: 'code', inviteCode: 'DAWN530', discordUrl: 'https://discord.com/app', acceptRequests: true, ownerId: 'u-me', ownerName: '', baseMembers: 41, schedule: '매일 05:30' },
        { id: 'r-youth', name: '청년부 중보방', intro: '점심 12시, 청년들의 기도 제목을 나누고 함께 기도합니다.', joinMode: 'open', inviteCode: 'YOUTH12', discordUrl: 'https://discord.com/app', acceptRequests: true, ownerId: 'u-lee', ownerName: '이 간사', baseMembers: 26, schedule: '매일 12:00' },
        { id: 'r-zone3', name: '3구역 기도방', intro: '3구역 식구들이 금요일 밤에 모여 기도합니다.', joinMode: 'open', inviteCode: 'ZONE3', discordUrl: '', acceptRequests: true, ownerId: 'u-choi', ownerName: '최 구역장', baseMembers: 11, schedule: '금 21:00' },
        { id: 'r-mission', name: '선교 중보방', intro: '선교지와 선교사님을 위해 수요일 저녁에 기도합니다. 초대 코드: MISSION', joinMode: 'code', inviteCode: 'MISSION', discordUrl: 'https://discord.com/app', acceptRequests: true, ownerId: 'u-jung', ownerName: '정 권사', baseMembers: 19, schedule: '수 20:00' }
      ],
      members: { 'r-dawn': { joined: true, alarm: { on: true, beforeMin: 10 } }, 'r-youth': { joined: true, alarm: { on: true, beforeMin: 10 } } },
      notices: [
        { id: 'n-1', roomId: 'r-dawn', title: '12월 첫 주 특별 새벽기도 안내', body: '12월 1일부터 한 주간은 5시에 시작합니다. 기도 부탁은 전날 밤 9시까지 올려 주세요.', pinned: true, notify: true, createdAt: iso(at(-1, 21, 5)), authorId: 'u-me', authorName: '' },
        { id: 'n-2', roomId: 'r-dawn', title: '주차장 공사 안내', body: '이번 달 말까지 교회 주차장 공사가 이어집니다. 새벽에는 길 건너 공영 주차장을 써 주세요.', pinned: false, notify: true, createdAt: iso(at(-8, 20, 0)), authorId: 'u-me', authorName: '' },
        { id: 'n-3', roomId: 'r-dawn', title: '기도방 이용 약속', body: '기도 제목은 방 밖으로 옮기지 않습니다. 이름을 가린 기도는 누구의 것인지 묻지 않습니다.', pinned: false, notify: false, createdAt: iso(at(-15, 20, 0)), authorId: 'u-me', authorName: '' },
        { id: 'n-4', roomId: 'r-youth', title: '점심 기도는 20분 안에 마칩니다', body: '직장과 학교에서 들어오는 분들을 위해 12시 20분에는 마칩니다.', pinned: true, notify: true, createdAt: iso(at(-3, 12, 30)), authorId: 'u-lee', authorName: '이 간사' }
      ],
      requests: [
        { id: 'q-1', kind: 'text', text: '어머니가 금요일에 무릎 수술을 받으세요. 수술과 회복을 위해 기도 부탁드립니다.', youtubeUrl: '', anonymous: true, authorId: 'u-me', authorName: '', createdAt: iso(at(-1, 19, 40)),
          targets: [{ roomId: 'r-dawn', status: 'included', sessionId: 's-demo', prayedAt: null, people: 0 }, { roomId: 'r-youth', status: 'received', sessionId: null, prayedAt: null, people: 0 }] },
        { id: 'q-2', kind: 'text', text: '김○○ 집사님 수술 일정이 잡혔습니다. 금요일 오전입니다. 가족들도 함께 기억해 주세요.', youtubeUrl: '', anonymous: false, authorId: 'u-park', authorName: '박○○', createdAt: iso(at(-1, 18, 10)),
          targets: [{ roomId: 'r-dawn', status: 'included', sessionId: 's-demo', prayedAt: null, people: 0 }] },
        { id: 'q-3', kind: 'text', text: '금요일 면접을 앞두고 있습니다. 떨지 않고 준비한 것을 다 말할 수 있도록 기도 부탁드립니다.', youtubeUrl: '', anonymous: false, authorId: 'u-yi', authorName: '이○○', createdAt: iso(at(0, 0, 20)),
          targets: [{ roomId: 'r-dawn', status: 'received', sessionId: null, prayedAt: null, people: 0 }] },
        { id: 'q-4', kind: 'text', text: '아버지의 건강 검진 결과를 기다리고 있습니다. 마음이 불안하지 않도록 기도해 주세요.', youtubeUrl: '', anonymous: true, authorId: 'u-han', authorName: '한○○', createdAt: iso(at(-1, 22, 15)),
          targets: [{ roomId: 'r-dawn', status: 'received', sessionId: null, prayedAt: null, people: 0 }] },
        { id: 'q-5', kind: 'youtube', text: '필리핀 선교지에서 온 기도 편지', youtubeUrl: 'https://www.youtube.com/results?search_query=%ED%95%84%EB%A6%AC%ED%95%80+%EC%84%A0%EA%B5%90+%EA%B8%B0%EB%8F%84+%ED%8E%B8%EC%A7%80', anonymous: false, authorId: 'u-jung', authorName: '정 권사', createdAt: iso(new Date(t - 25 * MIN)),
          targets: [{ roomId: 'r-dawn', status: 'posted', sessionId: null, prayedAt: null, people: 0 }, { roomId: 'r-mission', status: 'posted', sessionId: null, prayedAt: null, people: 0 }] }
      ],
      sessions: [
        { id: 's-demo', roomId: 'r-dawn', startAt: iso(soon), repeatDays: [], alarmBeforeMin: 10, status: 'scheduled', demo: true, createdAt: iso(at(-1, 21, 40)), amen: 0, myAmen: 0, live: null,
          topics: [
            { id: 't-1', title: '김○○ 집사님의 수술과 회복을 위해', body: '금요일에 수술을 받으시는 김○○ 집사님과 가족을 위해 기도합니다. 의료진의 손길을 붙드시고, 회복하는 동안 평안을 주시기를 구합니다. 같은 날 수술을 받으시는 성도의 어머니도 함께 기억합니다.', order: 0, requestIds: ['q-2', 'q-1'], reading: null },
            { id: 't-2', title: '다음 세대와 교회학교', body: '교회학교 아이들과 선생님들을 위해 기도합니다. 말씀을 즐거워하는 아이들로 자라게 하시고, 가르치는 손에 지혜를 더해 주시기를 구합니다.', order: 1, requestIds: [], reading: null },
            { id: 't-3', title: '선교지와 선교사님', body: '필리핀과 캄보디아에서 섬기는 선교사님 가정을 위해 기도합니다. 건강을 지키시고, 만나는 이들에게 복음이 닿게 하시기를 구합니다.', order: 2, requestIds: [], reading: null }
          ] },
        { id: 's-dawn', roomId: 'r-dawn', startAt: iso(nextAt(5, 30)), repeatDays: [0, 1, 2, 3, 4, 5, 6], alarmBeforeMin: 10, status: 'scheduled', createdAt: iso(at(-2, 21, 0)), amen: 0, myAmen: 0, live: null,
          topics: [
            { id: 't-4', title: '나라와 위정자들을 위해', body: '이 나라를 맡은 이들이 정직하게 일하게 하시고, 약한 이들의 목소리를 듣게 하시기를 기도합니다.', order: 0, requestIds: [], reading: null },
            { id: 't-5', title: '주일 예배와 말씀을 전하는 이들', body: '다가오는 주일 예배를 위해 기도합니다. 말씀을 준비하는 목사님께 힘을 주시고, 예배하는 모두의 마음을 열어 주시기를 구합니다.', order: 1, requestIds: [], reading: null }
          ] },
        { id: 's-youth', roomId: 'r-youth', startAt: iso(nextAt(12, 0)), repeatDays: [0, 1, 2, 3, 4, 5, 6], alarmBeforeMin: 10, status: 'scheduled', createdAt: iso(at(-1, 21, 40)), amen: 0, myAmen: 0, live: null,
          topics: [
            { id: 't-6', title: '취업을 준비하는 청년들을 위해', body: '면접과 시험을 앞둔 청년들을 위해 기도합니다. 결과보다 먼저 마음을 지켜 주시고, 각자에게 맞는 자리를 열어 주시기를 구합니다.', order: 0, requestIds: [], reading: null },
            { id: 't-7', title: '수능을 마친 수험생들', body: '긴 시간을 달려온 수험생들에게 쉼을 주시고, 다음 걸음을 정하는 일에 지혜를 주시기를 기도합니다.', order: 1, requestIds: [], reading: null }
          ] }
      ],
      gatherings: [
        { id: 'g-daily', type: 'daily', name: '매일 묵상', days: [0, 1, 2, 3, 4, 5, 6], time: '06:00', alarmBeforeMin: 0, on: true },
        { id: 'g-wed', type: 'wed', name: '수요예배', days: [3], time: '19:30', alarmBeforeMin: 30, on: true },
        { id: 'g-fri', type: 'fri', name: '금요기도회', days: [5], time: '21:00', alarmBeforeMin: 30, on: true },
        { id: 'g-sun', type: 'sun', name: '주일예배 준비', days: [0], time: '10:20', alarmBeforeMin: 40, on: true }
      ],
      themes: [
        { id: 'th-y1', unit: 'year', periodKey: k.year, title: '말씀으로 새로워지는 교회', body: '올 한 해 우리 교회가 말씀 앞에 다시 서게 하시고, 듣는 데서 그치지 않고 살아 내는 교회가 되게 하시기를 기도합니다.', reading: null },
        { id: 'th-y2', unit: 'year', periodKey: String(now.getFullYear() + 1), title: '기도로 세우는 다음 세대', body: '다음 세대를 위해 온 교회가 무릎으로 섬기는 한 해가 되게 하시기를 기도합니다.', reading: null },
        { id: 'th-m1', unit: 'month', periodKey: k.month, title: '기다림과 감사의 달', body: '한 해를 돌아보며 받은 은혜를 세어 보게 하시고, 오실 주님을 기다리는 마음을 주시기를 기도합니다.', reading: null },
        { id: 'th-m2', unit: 'month', periodKey: keysOf(nm).month, title: '새 마음을 드리는 달', body: '새 달의 첫 마음을 주님께 드립니다. 계획보다 먼저 기도하게 하시기를 구합니다.', reading: null },
        { id: 'th-w1', unit: 'week', periodKey: k.week, title: '치료 중인 성도들의 회복', body: '병상에 있는 성도들과 곁을 지키는 가족들을 위해 기도합니다. 아픈 몸을 고치시고 지친 마음을 붙들어 주시기를 구합니다.', reading: null },
        { id: 'th-w2', unit: 'week', periodKey: keysOf(nw).week, title: '성탄을 기다리는 이웃들', body: '교회 둘레의 이웃들이 성탄의 기쁨을 함께 누리게 하시고, 우리가 먼저 찾아가게 하시기를 기도합니다.', reading: null }
      ],
      chats: [
        { id: 'c-1', roomId: 'r-dawn', userId: 'u-a', userName: '이○○ 권사', text: '오늘도 함께 기도합니다.', createdAt: iso(t - 9 * MIN) },
        { id: 'c-2', roomId: 'r-dawn', userId: 'u-b', userName: '박○○ 집사', text: '김 집사님 수술 잘 되기를 기도합니다.', createdAt: iso(t - 6 * MIN) },
        { id: 'c-3', roomId: 'r-dawn', userId: 'u-c', userName: '최○○ 청년', text: '아멘.', createdAt: iso(t - 2 * MIN) }
      ],
      sermons: [
        { id: 'sm-1', type: 'daily', title: '두려워하지 말라', scripture: '이사야 41:10', text: '두려워하지 말라.\n내가 너와 함께 함이라.\n놀라지 말라.\n나는 네 하나님이 됨이라.\n오늘 하루, 두려움 앞에서 이 말씀을 붙들고, 함께 기도합시다.', audioId: 'sample-sermon', durationSec: 11, youtubeUrl: '', date: iso(at(0, 6, 0).getTime() > t ? new Date(t - 40 * MIN) : at(0, 6, 0)), authorName: '담임목사' },
        { id: 'sm-2', type: 'wed', title: '감사로 여는 문', scripture: '시편 100:4', text: '감사함으로 그의 문에 들어가며 찬송함으로 그의 궁정에 들어가라.\n\n감사는 형편이 좋아진 뒤에 하는 말이 아니라, 문을 여는 손입니다. 닫힌 것 같은 하루 앞에서 먼저 감사를 말해 보십시오. 문이 열리기 전에 마음이 먼저 열립니다.\n\n이번 주에는 하루에 한 가지씩, 감사한 일을 적어 봅시다.', audioId: '', durationSec: 0, youtubeUrl: '', date: iso(at(-2, 19, 30)), authorName: '담임목사' }
      ]
    };
    return d;
  }

  // ---------- 읽고 쓰기 ----------
  function read() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
    if (!d && mem) d = mem;
    if (!d || d.v !== V) d = seed(d && d.me);
    tick(d);
    return d;
  }
  function write(d) { mem = d; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} }

  // ---------- 계산 ----------
  function roomOf(d, id) { for (var i = 0; i < d.rooms.length; i++) if (d.rooms[i].id === id) return d.rooms[i]; fail('없는 기도방입니다'); }
  function sessOf(d, id) { for (var i = 0; i < d.sessions.length; i++) if (d.sessions[i].id === id) return d.sessions[i]; fail('없는 기도 시간입니다'); }
  function mem_(d, roomId) { return d.members[roomId] || { joined: false, alarm: { on: true, beforeMin: 10 } }; }
  function isOwner(d, r) { return r.ownerId === d.me.id; }
  function needOwner(d, r) { if (!isOwner(d, r)) fail('방장만 할 수 있습니다'); }
  function needPastor(d) { if (!d.me.isPastor) fail('목사님만 할 수 있습니다'); }
  function myName(d) { return d.me.name || '나'; }
  function peopleOf(r) { return Math.max(1, Math.round((r.baseMembers || 0) / 3)); }
  function hm(x) { var t = new Date(x); return two(t.getHours()) + ':' + two(t.getMinutes()); }
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  function scheduleText(d, r) {
    var rep = null, next = null;
    d.sessions.forEach(function (s) {
      if (s.roomId !== r.id || s.status === 'ended') return;
      if (s.repeatDays && s.repeatDays.length && !rep) rep = s;
      if (!next || ms(s.startAt) < ms(next.startAt)) next = s;
    });
    if (r.schedule) return r.schedule;
    if (rep) return (rep.repeatDays.length === 7 ? '매일' : rep.repeatDays.slice().sort().map(function (x) { return DOW[x]; }).join('·')) + ' ' + hm(rep.startAt);
    if (next) { var t = new Date(next.startAt); return (t.getMonth() + 1) + '/' + t.getDate() + ' ' + hm(t); }
    return '기도 시간 없음';
  }
  function viewRoom(d, r) {
    var m = mem_(d, r.id), own = isOwner(d, r);
    return { id: r.id, name: r.name, intro: r.intro, joinMode: r.joinMode, inviteCode: (own || m.joined) ? r.inviteCode : '', discordUrl: r.discordUrl, acceptRequests: !!r.acceptRequests,
      ownerId: r.ownerId, ownerName: own ? myName(d) : r.ownerName, memberCount: (r.baseMembers || 0) + (m.joined ? 1 : 0), schedule: scheduleText(d, r),
      joined: !!m.joined, isOwner: own, alarm: { on: !!m.alarm.on, beforeMin: m.alarm.beforeMin } };
  }
  function themeState(th, now) {
    var k = keysOf(now || new Date())[th.unit];
    return th.periodKey === k ? 'now' : (th.periodKey > k ? 'upcoming' : 'past');
  }
  function viewTheme(th) { return { id: th.id, unit: th.unit, periodKey: th.periodKey, title: th.title, body: th.body, reading: th.reading || null, state: themeState(th) }; }
  var UNITS = ['year', 'month', 'week'];
  function themesAt(d, when) {
    var k = keysOf(when), out = [];
    UNITS.forEach(function (u) { d.themes.forEach(function (th) { if (th.unit === u && th.periodKey === k[u]) out.push(viewTheme(th)); }); });
    return out;
  }
  function topicsOf(s) { return s.topics.slice().sort(function (a, b) { return a.order - b.order; }); }
  function playlist(d, s) { return themesAt(d, s.startAt).concat(topicsOf(s)); }
  // 낭독이 없는 항목은 글 길이에 맞춰 머문다 (음성 안내가 읽을 시간). API.md 의 식과 같다
  function textSec(it) { return Math.min(60, Math.max(8, Math.ceil((String(it.title || '').length + String(it.body || '').length) * 0.2))); }
  function durOf(it) { return it.reading && it.reading.durationSec > 0 ? it.reading.durationSec : textSec(it); }
  function viewSession(d, s) {
    var r = roomOf(d, s.roomId);
    return { id: s.id, roomId: s.roomId, roomName: r.name, startAt: s.startAt, repeatDays: s.repeatDays || [], alarmBeforeMin: s.alarmBeforeMin, status: s.status,
      themes: themesAt(d, s.startAt), topics: topicsOf(s).map(function (t) { return { id: t.id, title: t.title, body: t.body, order: t.order, requestIds: t.requestIds || [], reading: t.reading || null }; }),
      people: s.status === 'ended' ? (s.people || 1) : peopleOf(r), amen: s.amen || 0 };
  }
  function liveState(d, s) {
    var r = roomOf(d, s.roomId), L = s.live || {};
    return { serverNow: Date.now(), status: s.status, startedAt: L.startedAt || null, pausedAt: L.pausedAt || null, index: L.index || 0,
      people: s.status === 'ended' ? (s.people || 1) : peopleOf(r), amen: s.amen || 0, voiceOn: false, videoOn: false };
  }
  function viewRequest(d, q, forInbox) {
    var mine = q.authorId === d.me.id;
    return { id: q.id, kind: q.kind, text: q.text, youtubeUrl: q.youtubeUrl, anonymous: !!q.anonymous, authorId: q.authorId,
      authorName: (q.anonymous && !mine) ? null : (mine ? myName(d) : q.authorName), createdAt: q.createdAt,
      targets: q.targets.filter(function (t) { return !t.removed; }).map(function (t) {
        var name = ''; try { name = roomOf(d, t.roomId).name; } catch (e) {}
        return { roomId: t.roomId, roomName: name, status: t.status, sessionId: t.sessionId || null, prayedAt: t.prayedAt || null, people: t.people || 0 };
      }) };
  }
  function nextOccurrence(startAt, days, after) {
    var x = new Date(startAt), guard = 0;
    if (!days || !days.length) days = [0, 1, 2, 3, 4, 5, 6];
    do { x.setDate(x.getDate() + 1); guard++; } while (guard < 800 && (days.indexOf(x.getDay()) < 0 || x.getTime() <= after));
    return x;
  }
  function endSession(d, s, at) {
    var r = roomOf(d, s.roomId);
    s.status = 'ended'; s.endedAt = at; s.people = peopleOf(r); if (s.live) s.live.pausedAt = null;
    var ids = {}; s.topics.forEach(function (t) { (t.requestIds || []).forEach(function (id) { ids[id] = 1; }); });
    d.requests.forEach(function (q) {
      if (!ids[q.id]) return;
      q.targets.forEach(function (t) { if (t.roomId === s.roomId && t.status === 'included') { t.status = 'prayed'; t.sessionId = s.id; t.prayedAt = iso(at); t.people = s.people; } });
    });
    if ((s.repeatDays && s.repeatDays.length) || s.demo) {
      var n = clone(s);
      n.id = uid(d, 's'); n.status = 'scheduled'; n.live = null; n.amen = 0; n.myAmen = 0; n.liveBegan = null; n.endedAt = null; n.people = 0; n.createdAt = iso(at);
      n.startAt = iso(nextOccurrence(s.startAt, s.repeatDays, Math.max(at, Date.now())));
      n.topics.forEach(function (t) { t.id = uid(d, 't'); t.requestIds = []; });
      d.sessions.push(n);
    }
  }
  // 시간이 흐르면서 저절로 바뀌는 것들: 다음 제목으로 넘어가기, 남의 방 기도 시간 열고 닫기
  function tick(d) {
    var now = Date.now(), list = d.sessions.slice();
    list.forEach(function (s) {
      var r; try { r = roomOf(d, s.roomId); } catch (e) { return; }
      var mine = isOwner(d, r), start = ms(s.startAt), pl = null;
      if (s.status === 'scheduled' && !mine && now >= start) { s.status = 'live'; s.live = { startedAt: start, pausedAt: null, index: 0 }; s.liveBegan = start; }
      if (s.status === 'scheduled' && mine && s.repeatDays && s.repeatDays.length && now > start + 3 * 3600000) s.startAt = iso(nextOccurrence(s.startAt, s.repeatDays, now));
      if (s.status === 'live' && s.live && !s.live.pausedAt) {
        pl = playlist(d, s);
        while (s.live.index < pl.length - 1 && now >= s.live.startedAt + durOf(pl[s.live.index]) * 1000) { s.live.startedAt += durOf(pl[s.live.index]) * 1000; s.live.index++; }
        if ((r.baseMembers || 0) > 0) s.amen = (s.myAmen || 0) + Math.min(400, Math.floor(Math.max(0, now - (s.liveBegan || s.live.startedAt)) / 7000));
        if (!mine) {
          var endAt = s.live.startedAt + (pl.length ? durOf(pl[pl.length - 1]) * 1000 : 0) + 45000;
          if (s.live.index >= pl.length - 1 && now >= endAt) endSession(d, s, endAt);
        }
      }
    });
    d.sessions = d.sessions.filter(function (s) { return !(s.status === 'ended' && now - (s.endedAt || 0) > 14 * DAY); });
  }

  // ---------- 메서드 만들기 ----------
  var S = {};
  function def(name, fn) {
    S[name] = function () {
      var a = Array.prototype.slice.call(arguments);
      return new Promise(function (res, rej) {
        try { var d = read(); var out = fn.apply(null, [d].concat(a)); write(d); res(clone(out)); }
        catch (e) { if (!e.user) { if (window.console) console.error(e); e = new Error('문제가 생겼습니다. 다시 해 주세요'); } rej(e); }
      });
    };
  }
  function str(x) { return String(x == null ? '' : x).trim(); }

  // 나
  def('init', function (d) {
    var now = Date.now();
    d.sessions.forEach(function (s) { if (s.demo && s.status === 'scheduled' && ms(s.startAt) < now - MIN) s.startAt = iso(new Date(Math.ceil((now + 9 * MIN) / MIN) * MIN)); });
    return d.me;
  });
  def('setName', function (d, name) { name = str(name); if (!name) fail('이름을 적어 주세요'); if (name.length > 20) fail('이름은 20자까지 적을 수 있습니다'); d.me.name = name; return d.me; });
  def('setPastor', function (d, code) { if (str(code) !== String(cfg().pastorCode || '0000')) fail('교회 코드가 맞지 않습니다'); d.me.isPastor = true; return d.me; });
  def('_clearPastor', function (d) { d.me.isPastor = false; return d.me; });

  // 기도방
  def('listRooms', function (d) { return d.rooms.map(function (r) { return viewRoom(d, r); }); });
  def('getRoom', function (d, id) { return viewRoom(d, roomOf(d, id)); });
  function roomFields(r, x, creating) {
    if (creating || x.name !== undefined) { var n = str(x.name); if (!n) fail('방 이름을 적어 주세요'); r.name = n; }
    if (creating || x.intro !== undefined) r.intro = str(x.intro);
    if (creating || x.joinMode !== undefined) r.joinMode = x.joinMode === 'open' ? 'open' : 'code';
    if (creating || x.discordUrl !== undefined) { var u = str(x.discordUrl); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u; r.discordUrl = u; }
    if (creating || x.acceptRequests !== undefined) r.acceptRequests = x.acceptRequests !== false;
  }
  def('createRoom', function (d, x) {
    var r = { id: uid(d, 'r'), ownerId: d.me.id, ownerName: '', baseMembers: 0, schedule: '' };
    roomFields(r, x || {}, true);
    var code; do { code = Math.random().toString(36).slice(2, 8).toUpperCase(); } while (d.rooms.some(function (o) { return o.inviteCode === code; }));
    r.inviteCode = code; d.rooms.push(r);
    d.members[r.id] = { joined: true, alarm: { on: true, beforeMin: 10 } };
    return viewRoom(d, r);
  });
  def('updateRoom', function (d, id, x) { var r = roomOf(d, id); needOwner(d, r); roomFields(r, x || {}, false); return viewRoom(d, r); });
  def('joinRoom', function (d, key) {
    key = str(key); if (!key) fail('방 이름이나 초대 코드를 넣어 주세요');
    var r = null, byCode = false;
    d.rooms.forEach(function (o) { if (o.id === key) r = o; });
    if (!r) d.rooms.forEach(function (o) { if (o.inviteCode && o.inviteCode.toUpperCase() === key.toUpperCase()) { r = o; byCode = true; } });
    if (!r) fail('그 초대 코드로는 방을 찾지 못했습니다');
    if (!byCode && r.joinMode === 'code' && !isOwner(d, r)) fail('이 방은 초대 코드를 넣어야 등록할 수 있습니다');
    var m = d.members[r.id] || (d.members[r.id] = { joined: false, alarm: { on: true, beforeMin: 10 } });
    m.joined = true; return viewRoom(d, r);
  });
  def('leaveRoom', function (d, id) { var r = roomOf(d, id); if (isOwner(d, r)) fail('방장은 자기 방을 해제할 수 없습니다'); if (d.members[id]) d.members[id].joined = false; return true; });
  def('setRoomAlarm', function (d, id, a) {
    var r = roomOf(d, id), m = d.members[id] || (d.members[id] = { joined: false, alarm: { on: true, beforeMin: 10 } });
    a = a || {}; m.alarm = { on: !!a.on, beforeMin: Math.max(0, Math.min(180, Number(a.beforeMin) || 0)) }; return viewRoom(d, r);
  });

  // 공지
  function viewNotice(d, n) { return { id: n.id, roomId: n.roomId, title: n.title, body: n.body, pinned: !!n.pinned, createdAt: n.createdAt, authorName: n.authorId === d.me.id ? myName(d) : n.authorName }; }
  def('listNotices', function (d, roomId) {
    roomOf(d, roomId);
    return d.notices.filter(function (n) { return n.roomId === roomId; })
      .sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || ms(b.createdAt) - ms(a.createdAt); }).map(function (n) { return viewNotice(d, n); });
  });
  def('saveNotice', function (d, roomId, x) {
    var r = roomOf(d, roomId); needOwner(d, r); x = x || {};
    var title = str(x.title), body = str(x.body); if (!title) fail('공지 제목을 적어 주세요');
    var n = null;
    if (x.id) d.notices.forEach(function (o) { if (o.id === x.id && o.roomId === roomId) n = o; });
    if (!n) { n = { id: uid(d, 'n'), roomId: roomId, createdAt: iso(new Date()), authorId: d.me.id, authorName: '' }; d.notices.push(n); }
    n.title = title; n.body = body; n.pinned = !!x.pinned; n.notify = x.notify !== false;
    if (n.pinned) d.notices.forEach(function (o) { if (o.roomId === roomId && o !== n) o.pinned = false; });
    return viewNotice(d, n);
  });
  def('deleteNotice', function (d, id) {
    var n = null; d.notices.forEach(function (o) { if (o.id === id) n = o; }); if (!n) return true;
    needOwner(d, roomOf(d, n.roomId)); d.notices = d.notices.filter(function (o) { return o !== n; }); return true;
  });

  // 기도 신청
  def('createRequest', function (d, x) {
    x = x || {}; var kind = x.kind === 'youtube' ? 'youtube' : 'text', text = str(x.text), url = str(x.youtubeUrl), ids = x.roomIds || [];
    if (kind === 'text' && !text) fail('기도 부탁할 내용을 적어 주세요');
    if (kind === 'youtube') {
      if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
      if (!/^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be)\//i.test(url)) fail('유튜브 주소를 붙여 넣어 주세요');
    }
    if (!ids.length) fail('함께 기도해 줄 방을 하나 이상 골라 주세요');
    var targets = ids.map(function (id) {
      var r = roomOf(d, id), m = mem_(d, id);
      if (!m.joined && !isOwner(d, r)) fail(r.name + '은(는) 아직 등록하지 않은 방입니다');
      if (!r.acceptRequests) fail(r.name + '은(는) 지금 기도 신청을 받지 않습니다');
      return { roomId: id, status: kind === 'youtube' ? 'posted' : 'received', sessionId: null, prayedAt: null, people: 0 };
    });
    var q = { id: uid(d, 'q'), kind: kind, text: text, youtubeUrl: kind === 'youtube' ? url : '', anonymous: !!x.anonymous, authorId: d.me.id, authorName: '', createdAt: iso(new Date()), targets: targets };
    d.requests.push(q); return viewRequest(d, q);
  });
  def('listMyRequests', function (d) {
    return d.requests.filter(function (q) { return q.authorId === d.me.id; }).sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt); }).map(function (q) { return viewRequest(d, q); });
  });
  def('listInbox', function (d, roomId) {
    var r = roomOf(d, roomId); needOwner(d, r);
    return d.requests.filter(function (q) { return q.targets.some(function (t) { return t.roomId === roomId && !t.removed; }); })
      .sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt); }).map(function (q) { return viewRequest(d, q); });
  });
  def('_listRoomPosts', function (d, roomId) {
    var r = roomOf(d, roomId); if (!mem_(d, roomId).joined && !isOwner(d, r)) return [];
    return d.requests.filter(function (q) { return q.kind === 'youtube' && q.targets.some(function (t) { return t.roomId === roomId && t.status === 'posted' && !t.removed; }); })
      .sort(function (a, b) { return ms(b.createdAt) - ms(a.createdAt); }).map(function (q) { return viewRequest(d, q); });
  });
  def('_removePost', function (d, roomId, requestId) {
    needOwner(d, roomOf(d, roomId));
    d.requests.forEach(function (q) { if (q.id === requestId) q.targets.forEach(function (t) { if (t.roomId === roomId) t.removed = true; }); });
    return true;
  });

  // 기도 시간
  def('listSessions', function (d, o) {
    o = o || {}; var from = o.from ? ms(o.from) : -Infinity, to = o.to ? ms(o.to) : Infinity;
    if (o.roomId) roomOf(d, o.roomId);
    return d.sessions.filter(function (s) {
      var t = ms(s.startAt); if (t < from || t > to) return false;
      if (o.roomId) return s.roomId === o.roomId;
      return mem_(d, s.roomId).joined;
    }).sort(function (a, b) { return ms(a.startAt) - ms(b.startAt); }).map(function (s) { return viewSession(d, s); });
  });
  def('getSession', function (d, id) { return viewSession(d, sessOf(d, id)); });
  function setIncluded(d, roomId, sessionId, oldIds, newIds) {
    d.requests.forEach(function (q) {
      q.targets.forEach(function (t) {
        if (t.roomId !== roomId) return;
        if (newIds.indexOf(q.id) >= 0) { if (t.status === 'received' || t.status === 'included') { t.status = 'included'; t.sessionId = sessionId; } }
        else if (oldIds.indexOf(q.id) >= 0 && t.status === 'included' && t.sessionId === sessionId) { t.status = 'received'; t.sessionId = null; }
      });
    });
  }
  function reqIds(s) { var out = []; (s ? s.topics : []).forEach(function (t) { (t.requestIds || []).forEach(function (id) { if (out.indexOf(id) < 0) out.push(id); }); }); return out; }
  def('saveSession', function (d, roomId, x) {
    var r = roomOf(d, roomId); needOwner(d, r); x = x || {};
    var t = ms(x.startAt); if (!t || isNaN(t)) fail('함께 기도할 날짜와 시간을 정해 주세요');
    var s = null; if (x.id) { s = sessOf(d, x.id); if (s.roomId !== roomId) fail('다른 방의 기도 시간입니다'); if (s.status === 'ended') fail('이미 마친 기도 시간은 고칠 수 없습니다'); }
    var old = reqIds(s);
    if (!s) { s = { id: uid(d, 's'), roomId: roomId, status: 'scheduled', createdAt: iso(new Date()), amen: 0, myAmen: 0, live: null, topics: [] }; d.sessions.push(s); }
    s.startAt = iso(new Date(t));
    s.repeatDays = (x.repeatDays || []).map(Number).filter(function (n, i, a) { return n >= 0 && n <= 6 && a.indexOf(n) === i; }).sort();
    s.alarmBeforeMin = Math.max(0, Number(x.alarmBeforeMin) || 0);
    s.topics = (x.topics || []).map(function (tp, i) {
      var title = str(tp.title); if (!title) fail((i + 1) + '번째 기도 제목에 제목이 없습니다');
      var rd = tp.reading && tp.reading.audioId ? { kind: tp.reading.kind === 'tts' ? 'tts' : 'record', audioId: tp.reading.audioId, durationSec: Number(tp.reading.durationSec) || 0 } : null;
      return { id: tp.id || uid(d, 't'), title: title, body: str(tp.body), order: i, requestIds: (tp.requestIds || []).slice(), reading: rd };
    });
    setIncluded(d, roomId, s.id, old, reqIds(s));
    return viewSession(d, s);
  });
  def('deleteSession', function (d, id) {
    var s = sessOf(d, id); needOwner(d, roomOf(d, s.roomId));
    if (s.status !== 'ended') setIncluded(d, s.roomId, s.id, reqIds(s), []);
    d.sessions = d.sessions.filter(function (o) { return o !== s; }); return true;
  });

  // 진행
  def('getLive', function (d, id) { return liveState(d, sessOf(d, id)); });
  def('heartbeat', function (d, id) { return liveState(d, sessOf(d, id)); });
  def('amen', function (d, id) { var s = sessOf(d, id); if (s.status !== 'live') fail('기도 시간이 열려 있을 때 누를 수 있습니다'); s.myAmen = (s.myAmen || 0) + 1; s.amen = (s.amen || 0) + 1; return liveState(d, s); });
  def('liveAction', function (d, id, act) {
    var s = sessOf(d, id), r = roomOf(d, s.roomId), now = Date.now(); needOwner(d, r);
    var n = playlist(d, s).length, L = s.live;
    if (act === 'start') {
      if (s.status === 'ended') fail('이미 마친 기도 시간입니다');
      if (s.status !== 'live') { s.status = 'live'; s.live = { startedAt: now, pausedAt: null, index: 0 }; s.liveBegan = now; }
    } else if (s.status !== 'live' || !L) { fail('먼저 기도를 시작해 주세요'); }
    else if (act === 'pause') { if (!L.pausedAt) L.pausedAt = now; }
    else if (act === 'resume') { if (L.pausedAt) { L.startedAt += now - L.pausedAt; L.pausedAt = null; } }
    else if (act === 'next') { if (L.index < n - 1) { L.index++; L.startedAt = now; if (L.pausedAt) L.pausedAt = now; } }
    else if (act === 'prev') { if (L.index > 0) L.index--; L.startedAt = now; if (L.pausedAt) L.pausedAt = now; }
    else if (act === 'end') { endSession(d, s, now); }
    else fail('알 수 없는 진행 명령입니다');
    return liveState(d, s);
  });

  // 교회 전체
  def('getChurch', function (d) {
    return {
      gatherings: d.gatherings.slice(),
      themes: d.themes.slice().sort(function (a, b) { return UNITS.indexOf(a.unit) - UNITS.indexOf(b.unit) || (a.periodKey < b.periodKey ? -1 : 1); }).map(viewTheme),
      sermons: d.sermons.slice().sort(function (a, b) { return ms(b.date) - ms(a.date); })
    };
  });
  def('saveGathering', function (d, x) {
    needPastor(d); x = x || {}; var g = null;
    if (x.id) d.gatherings.forEach(function (o) { if (o.id === x.id) g = o; });
    var name = str(x.name !== undefined ? x.name : (g && g.name)); if (!name) fail('모임 이름을 적어 주세요');
    if (!g) { g = { id: uid(d, 'g'), type: str(x.type) || name, days: [], time: '19:00', alarmBeforeMin: 30, on: true }; d.gatherings.push(g); }
    g.name = name;
    if (x.days !== undefined) g.days = (x.days || []).map(Number).sort();
    if (x.time !== undefined) { if (!/^\d\d:\d\d$/.test(x.time)) fail('시간을 정해 주세요'); g.time = x.time; }
    if (x.alarmBeforeMin !== undefined) g.alarmBeforeMin = Math.max(0, Number(x.alarmBeforeMin) || 0);
    if (x.on !== undefined) g.on = !!x.on;
    return g;
  });
  def('saveSermon', function (d, x) {
    needPastor(d); x = x || {}; var title = str(x.title); if (!title) fail('설교 제목을 적어 주세요');
    var url = str(x.youtubeUrl); if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    if (url && !/^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be)\//i.test(url)) fail('유튜브 주소를 붙여 넣어 주세요');
    if (!str(x.text) && !x.audioId && !url) fail('글, 음성, 유튜브 가운데 하나는 넣어 주세요');
    var s = null; if (x.id) d.sermons.forEach(function (o) { if (o.id === x.id) s = o; });
    if (!s) { s = { id: uid(d, 'sm'), authorName: d.me.name || '목사님' }; d.sermons.push(s); }
    s.type = str(x.type) || 'daily'; s.title = title; s.scripture = str(x.scripture); s.text = str(x.text);
    s.audioId = x.audioId || ''; s.durationSec = Number(x.durationSec) || 0; s.youtubeUrl = url; s.date = x.date ? iso(new Date(ms(x.date))) : iso(new Date());
    return s;
  });
  def('deleteSermon', function (d, id) { needPastor(d); d.sermons = d.sermons.filter(function (o) { return o.id !== id; }); return true; });
  def('saveTheme', function (d, x) {
    needPastor(d); x = x || {}; var title = str(x.title);
    if (UNITS.indexOf(x.unit) < 0 || !str(x.periodKey)) fail('어느 기간의 주제인지 골라 주세요');
    if (!title) fail('주제를 적어 주세요');
    var th = null;
    d.themes.forEach(function (o) { if (o.unit === x.unit && o.periodKey === x.periodKey) th = o; });
    if (!th && x.id) d.themes.forEach(function (o) { if (o.id === x.id) th = o; });
    if (!th) { th = { id: uid(d, 'th') }; d.themes.push(th); }
    th.unit = x.unit; th.periodKey = str(x.periodKey); th.title = title; th.body = str(x.body);
    th.reading = x.reading && x.reading.audioId ? { kind: 'record', audioId: x.reading.audioId, durationSec: Number(x.reading.durationSec) || 0 } : null;
    return viewTheme(th);
  });
  def('deleteTheme', function (d, id) { needPastor(d); d.themes = d.themes.filter(function (o) { return o.id !== id; }); return true; });

  // 채팅: 방마다 하나. 이 기기 안 저장에서는 나 혼자라 다른 사람의 새 글은 오지 않는다
  function chatView(d, m) { var mine = m.userId === d.me.id; return { id: m.id, roomId: m.roomId, userName: mine ? myName(d) : m.userName, text: m.text, createdAt: m.createdAt, mine: mine }; }
  function chatRoom(d, roomId) {
    var r = roomOf(d, roomId); if (!mem_(d, r.id).joined && !isOwner(d, r)) fail('이 방을 등록한 사람만 채팅할 수 있습니다');
    if (!d.chats) d.chats = [];
    return r;
  }
  def('listChat', function (d, roomId, o) {
    var r = chatRoom(d, roomId), list = d.chats.filter(function (m) { return m.roomId === r.id; }), after = o && o.after ? String(o.after) : '', i;
    if (after) { for (i = 0; i < list.length; i++) if (list[i].id === after) return list.slice(i + 1).map(function (m) { return chatView(d, m); }); }
    return list.slice(-50).map(function (m) { return chatView(d, m); });
  });
  def('sendChat', function (d, roomId, text) {
    var r = chatRoom(d, roomId); text = str(text);
    if (!text) fail('보낼 글을 적어 주세요');
    if (text.length > 200) fail('글은 200자까지 보낼 수 있습니다');
    var m = { id: uid(d, 'c'), roomId: r.id, userId: d.me.id, userName: myName(d), text: text, createdAt: iso(Date.now()) };
    d.chats.push(m);
    var mineRoom = d.chats.filter(function (x) { return x.roomId === r.id; });
    if (mineRoom.length > 200) { var drop = mineRoom[mineRoom.length - 201].id, cut = true; d.chats = d.chats.filter(function (x) { if (x.roomId !== r.id) return true; if (cut) { if (x.id === drop) cut = false; return false; } return true; }); }
    return chatView(d, m);
  });

  // 방장 음성(WebRTC): 다른 기기와 신호를 주고받을 곳이 없어서, 이 기기 안 저장에서는 쓸 수 없다
  def('rtcSend', function () { fail('방장 음성은 파이어베이스에 연결했을 때 쓸 수 있습니다'); });
  def('rtcPoll', function () { return { voiceOn: false, msgs: [] }; });

  // 알림 목록
  def('listAlerts', function (d) {
    var out = [], now = Date.now();
    d.sessions.forEach(function (s) {
      if (!mem_(d, s.roomId).joined) return;
      var r = roomOf(d, s.roomId), m = mem_(d, s.roomId), first = topicsOf(s)[0], n = s.topics.length, start = ms(s.startAt);
      var what = first ? first.title + (n > 1 ? ' 외 ' + (n - 1) + '개' : '') : '교회 기도 주제';
      var day = new Date(start); var when = (day.getMonth() + 1) + '/' + day.getDate() + ' ' + hm(day);
      if (ms(s.createdAt) <= now && ms(s.createdAt) > now - 7 * DAY) out.push({ id: 'a-t-' + s.id, kind: 'topic', title: r.name + '에 새 기도 제목이 올라왔습니다', body: when + '에 함께 기도합니다 · ' + what, at: s.createdAt, roomId: r.id, sessionId: s.id, sermonId: null });
      if (s.status === 'ended') { out.push({ id: 'a-e-' + s.id, kind: 'session', title: r.name + ' 기도를 마쳤습니다', body: (s.people || 1) + '명이 함께 기도했습니다', at: iso(s.endedAt || start), roomId: r.id, sessionId: s.id, sermonId: null }); return; }
      var before = m.alarm.on ? m.alarm.beforeMin : (s.alarmBeforeMin || 0), fire = start - before * MIN;
      if (fire <= now + DAY) out.push({ id: 'a-s-' + s.id, kind: 'session', title: s.status === 'live' ? r.name + ' 기도가 열려 있습니다' : (before ? before + '분 전 알림 · ' : '') + r.name + ' 기도 ' + when, body: what, at: iso(fire), roomId: r.id, sessionId: s.id, sermonId: null });
    });
    d.notices.forEach(function (n) {
      if (!mem_(d, n.roomId).joined || n.notify === false) return;
      var r = roomOf(d, n.roomId);
      out.push({ id: 'a-n-' + n.id, kind: 'notice', title: r.name + ' 공지 · ' + n.title, body: n.body, at: n.createdAt, roomId: r.id, sessionId: null, sermonId: null });
    });
    d.sermons.forEach(function (s) {
      var g = null; d.gatherings.forEach(function (o) { if (o.type === s.type) g = o; });
      out.push({ id: 'a-m-' + s.id, kind: 'sermon', title: (g ? g.name : s.type) + ' · ' + s.title, body: (s.scripture ? s.scripture + ' · ' : '') + (s.authorName || ''), at: s.date, roomId: null, sessionId: null, sermonId: s.id });
    });
    return out.sort(function (a, b) { return ms(b.at) - ms(a.at); });
  });

  // ---------- 음성 (IndexedDB) ----------
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      try {
        var rq = indexedDB.open('hamkke.c004', 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore('audio', { keyPath: 'id' }); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('예시 음성을 불러오지 못했습니다')); }; document.head.appendChild(s); }); }
  function b64Blob(b64, type) { var bin = atob(b64), n = bin.length, u = new Uint8Array(n); for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: type }); }
  S.saveAudio = function (blob, o) {
    if (!blob || !blob.size) return Promise.reject(new Error('음성이 비어 있습니다. 다시 녹음해 주세요'));
    var id = 'au-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type = blob.type || 'audio/webm', dur = (o && Number(o.durationSec)) || 0;
    return blob.arrayBuffer().then(function (buf) {
      return db().then(function (x) {
        return new Promise(function (res, rej) {
          var tx = x.transaction('audio', 'readwrite'); tx.objectStore('audio').put({ id: id, buf: buf, type: type, durationSec: dur });
          tx.oncomplete = function () { res({ audioId: id }); }; tx.onerror = tx.onabort = function () { rej(tx.error); };
        });
      }).catch(function () { memAudio[id] = { buf: buf, type: type }; return { audioId: id }; });
    });
  };
  S.getAudio = function (id) {
    if (!id) return Promise.reject(new Error('음성이 없습니다'));
    if (id === 'sample-sermon') {
      return (window.SERMON_SAMPLE ? Promise.resolve() : loadScript('audio/sermon-sample.js')).then(function () {
        if (!window.SERMON_SAMPLE) throw new Error('예시 음성을 불러오지 못했습니다'); return b64Blob(window.SERMON_SAMPLE, 'audio/mpeg');
      });
    }
    if (memAudio[id]) return Promise.resolve(new Blob([memAudio[id].buf], { type: memAudio[id].type }));
    return db().then(function (x) {
      return new Promise(function (res, rej) {
        var rq = x.transaction('audio').objectStore('audio').get(id);
        rq.onsuccess = function () { var r = rq.result; if (r) res(new Blob([r.buf], { type: r.type })); else rej(new Error('음성을 찾지 못했습니다. 다시 녹음해 주세요')); };
        rq.onerror = function () { rej(new Error('음성을 읽지 못했습니다')); };
      });
    }, function () { throw new Error('이 브라우저에서는 저장한 음성을 읽을 수 없습니다'); });
  };
  // 예시 데이터로 되돌리기: 이름만 남기고 처음 상태로
  S._reset = function () {
    var me = null; try { me = read().me; } catch (e) {}
    try { var rm = []; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(P) === 0) rm.push(k); } rm.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
    mem = null; memAudio = {};
    var d = seed(me); write(d);
    return db().then(function (x) { return new Promise(function (res) { var tx = x.transaction('audio', 'readwrite'); tx.objectStore('audio').clear(); tx.oncomplete = tx.onerror = tx.onabort = function () { res(clone(d.me)); }; }); }, function () { return clone(d.me); });
  };

  window.LocalStore = S;
})();
