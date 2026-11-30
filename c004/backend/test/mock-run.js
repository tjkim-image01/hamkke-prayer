/* Code.gs 를 가짜 환경(mock-gas.js)에서 doPost 로 돌려 보는 시험.
   실행:  node backend/test/mock-run.js
   여기서 통과한 것은 "코드의 흐름과 규칙이 맞다"는 뜻이고, 실제 구글의 동작(권한, 속도, 한도, 시트의 값 변환)은 따로 확인해야 한다. */
'use strict';
const { createEnv } = require('./mock-gas.js');

let pass = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  통과  ' + name); }
  else { failed++; console.log('  실패  ' + name + (detail !== undefined ? '\n        → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}
function section(t) { console.log('\n[' + t + ']'); }

const env = createEnv();
const T = {};                                   // 사람별 토큰
function call(who, action) {                    // 성공하면 data, 실패하면 던진다
  const r = env.post(action, T[who], Array.prototype.slice.call(arguments, 2));
  if (!r.ok) { const e = new Error(r.error); e.code = r.code; throw e; }
  return r.data;
}
function refused(who, action) {                 // 거절되면 그 문장, 통과해 버리면 null
  const r = env.post(action, T[who], Array.prototype.slice.call(arguments, 2));
  return r.ok ? null : r.error;
}
const SEC = 1000, MINUTE = 60000, HOUR = 3600000;

// ------------------------------------------------------------------
section('준비: setup, doGet');
ok('setup 전에는 준비가 안 됐다고 답한다', /setup/.test(env.post('init', '', []).error || ''));
env.ctx.setup();
const tabs = Object.keys(env.sheets);
ok('setup 이 탭 14개와 머리줄을 만든다', tabs.length === 14 && env.sheets.Users.getDataRange().getValues()[0].join(',') === 'id,token,name,isPastor,createdAt', tabs);
ok('setup 이 음성 폴더와 시트 id 를 속성에 넣는다', !!env.props.AUDIO_FOLDER_ID && env.props.SHEET_ID === 'SHEET_MOCK_ID');
env.ctx.setup();
ok('setup 을 다시 실행해도 탭과 모임이 늘지 않는다', Object.keys(env.sheets).length === 14 && env.rows('Gatherings').length === 4);
ok('doGet 은 한 줄로 답하고 교회 코드가 없다고 알려 준다', /켜져 있습니다/.test(env.ctx.doGet().getContent()) && /CHURCH_CODE/.test(env.ctx.doGet().getContent()));
env.props.CHURCH_CODE = '은혜-2026-새벽';

// ------------------------------------------------------------------
section('init, setName');
['A', 'B', 'C'].forEach(function (w) { const r = env.post('init', '', []); T[w] = r.data.token; T[w + 'id'] = r.data.user.id; });
ok('init 이 사람마다 다른 id 와 토큰을 준다', T.A !== T.B && T.Aid !== T.Bid && T.A.length === 64);
ok('처음에는 이름 없는 User', env.post('init', T.A, []).data.user.name === '' && env.post('init', T.A, []).data.user.isPastor === false);
ok('같은 토큰으로 init 하면 같은 사용자', env.post('init', T.A, []).data.user.id === T.Aid && env.rows('Users').length === 3);
ok('토큰이 Users 탭에 저장된다', env.rows('Users').some(u => u.token === T.A));
ok('setName', call('A', 'setName', '박 권사').name === '박 권사' && call('B', 'setName', '김 집사').name === '김 집사' && call('C', 'setName', '=이름').name === '=이름');
ok('빈 이름은 거절', refused('A', 'setName', '   ') === '이름을 적어 주세요');
const badTok = env.post('listRooms', 'x'.repeat(64), []);
ok('모르는 토큰은 거절하고 code 가 auth', badTok.ok === false && badTok.code === 'auth');
ok('알 수 없는 요청, 깨진 본문은 거절', env.post('constructor', T.A, []).ok === false && env.postRaw('{{').ok === false);

// ------------------------------------------------------------------
section('createRoom, joinRoom');
const room = call('A', 'createRoom', { name: '새벽기도방', intro: '매일 새벽 함께', joinMode: 'code', discordUrl: 'discord.gg/abc', acceptRequests: true });
ok('만든 사람이 방장', room.isOwner && room.joined && room.ownerId === T.Aid && room.ownerName === '박 권사' && room.memberCount === 1);
ok('초대 코드 6자, 디스코드 주소에 https 붙임', /^[A-Z2-9]{6}$/.test(room.inviteCode) && room.discordUrl === 'https://discord.gg/abc', room);
ok('javascript: 주소는 거절', !!refused('A', 'updateRoom', room.id, { discordUrl: 'javascript:alert(1)' }));
const seenByB = call('B', 'listRooms')[0];
ok('등록 전에는 초대 코드와 디스코드 주소가 내려가지 않는다', seenByB.joined === false && seenByB.inviteCode === '' && seenByB.discordUrl === '' && seenByB.alarm.beforeMin === 10);
ok('코드 방은 방 id 만으로는 등록할 수 없다', refused('B', 'joinRoom', room.id) === '이 방은 초대 코드를 넣어야 등록할 수 있습니다');
ok('틀린 코드는 거절', !!refused('B', 'joinRoom', 'ZZZZZZ'));
const joined = call('B', 'joinRoom', room.inviteCode.toLowerCase());
ok('초대 코드로 등록 (소문자도 됨)', joined.joined && !joined.isOwner && joined.memberCount === 2 && joined.inviteCode === room.inviteCode);
ok('다시 등록해도 한 번만 들어간다', call('B', 'joinRoom', room.inviteCode).memberCount === 2);
ok('setRoomAlarm', call('B', 'setRoomAlarm', room.id, { on: true, beforeMin: 30 }).alarm.beforeMin === 30);
ok('방장만 방을 고친다', refused('B', 'updateRoom', room.id, { name: '바꿈' }) === '방장만 할 수 있습니다' && call('A', 'updateRoom', room.id, { intro: '고친 소개' }).intro === '고친 소개');

// ------------------------------------------------------------------
section('createRequest: 글(이름 가림), 유튜브');
const q1 = call('B', 'createRequest', { kind: 'text', text: '어머니 무릎 수술과 회복을 위해 기도 부탁드립니다.', anonymous: true, roomIds: [room.id] });
const q2 = call('B', 'createRequest', { kind: 'youtube', text: '선교지 기도 편지', youtubeUrl: 'youtu.be/abc123', anonymous: false, roomIds: [room.id] });
const q3 = call('B', 'createRequest', { kind: 'text', text: '- 금요일 면접을 앞두고 있습니다', anonymous: false, roomIds: [room.id] });
ok('글 신청은 received, 본인에게는 이름이 보인다', q1.targets[0].status === 'received' && q1.authorName === '김 집사' && q1.anonymous === true && q1.targets[0].roomName === '새벽기도방');
ok('유튜브 신청은 바로 posted', q2.targets[0].status === 'posted' && q2.youtubeUrl === 'https://youtu.be/abc123');
ok('유튜브가 아닌 주소는 거절', refused('B', 'createRequest', { kind: 'youtube', youtubeUrl: 'https://example.com/x', roomIds: [room.id] }) === '유튜브 주소를 붙여 넣어 주세요');
ok('등록하지 않은 방으로는 못 보낸다', /등록하지 않은 방/.test(refused('C', 'createRequest', { kind: 'text', text: '기도', roomIds: [room.id] }) || ''));
ok('방을 고르지 않으면 거절', !!refused('B', 'createRequest', { kind: 'text', text: '기도', roomIds: [] }));

// ------------------------------------------------------------------
section('listInbox: 방장만, 가린 이름');
ok('방장이 아니면 신청함을 못 본다', refused('B', 'listInbox', room.id) === '방장만 할 수 있습니다' && refused('C', 'listInbox', room.id) === '방장만 할 수 있습니다');
const inbox = call('A', 'listInbox', room.id);
const in1 = inbox.filter(q => q.id === q1.id)[0], in3 = inbox.filter(q => q.id === q3.id)[0];
ok('방장에게 신청 3건이 최신순으로 온다', inbox.length === 3 && inbox[0].id === q3.id);
ok('가린 신청은 방장에게도 이름과 id 가 내려가지 않는다', in1.authorName === null && in1.authorId === null && in1.anonymous === true, in1);
ok('응답 전체 어디에도 가린 사람의 이름·id 가 없다', (function () { const s = JSON.stringify(in1); return s.indexOf('김 집사') < 0 && s.indexOf(T.Bid) < 0; })());
ok('가리지 않은 신청은 이름이 보인다', in3.authorName === '김 집사' && in3.text === '- 금요일 면접을 앞두고 있습니다');
ok('본인의 목록에서는 가린 신청에도 이름이 보인다', call('B', 'listMyRequests').filter(q => q.id === q1.id)[0].authorName === '김 집사');

// ------------------------------------------------------------------
section('목사님, saveTheme');
ok('틀린 교회 코드는 거절', refused('A', 'setPastor', '0000') === '교회 코드가 맞지 않습니다');
ok('맞는 교회 코드면 isPastor', call('A', 'setPastor', '은혜-2026-새벽').isPastor === true && env.post('init', T.A, []).data.user.isPastor === true);
ok('목사님이 아니면 교회 전체에 쓸 수 없다', refused('B', 'saveTheme', { unit: 'year', periodKey: '2026', title: 'x' }) === '목사님만 할 수 있습니다');
for (let i = 0; i < 5; i++) refused('C', 'setPastor', 'guess' + i);
ok('교회 코드를 다섯 번 틀리면 잠시 막힌다', /10분/.test(refused('C', 'setPastor', '은혜-2026-새벽') || ''));
const thW = call('A', 'saveTheme', { unit: 'week', periodKey: '2026-12-03', title: '치료 중인 성도들의 회복', body: '주간 기도문' });
const thY = call('A', 'saveTheme', { unit: 'year', periodKey: '2026', title: '말씀으로 새로워지는 교회', body: '연간 기도문' });
const thM = call('A', 'saveTheme', { unit: 'month', periodKey: '2026-11', title: '기다림과 감사의 달', body: '월간 기도문' });
call('A', 'saveTheme', { unit: 'month', periodKey: '2026-12', title: '성탄의 달', body: '' });
call('A', 'saveTheme', { unit: 'year', periodKey: '2025', title: '지난해 주제', body: '' });
ok('주간 주제의 기간은 그 주 월요일로 맞춰진다', thW.periodKey === '2026-11-30' && thW.state === 'now', thW);
ok('연·월 주제의 기간과 상태', thY.periodKey === '2026' && thY.state === 'now' && thM.state === 'now');
const over = call('A', 'saveTheme', { unit: 'year', periodKey: '2026', title: '말씀으로 새로워지는 교회 (고침)', body: '연간 기도문' });
ok('같은 unit+periodKey 는 덮어쓴다', over.id === thY.id && env.rows('Themes').length === 5);
const church = call('B', 'getChurch');
ok('getChurch: 누구나 읽고, 주제는 연→월→주 순, 상태가 붙는다', church.themes.map(t => t.unit + ':' + t.periodKey + ':' + t.state).join(' ') === 'year:2025:past year:2026:now month:2026-11:now month:2026-12:upcoming week:2026-11-30:now', church.themes);
ok('시트의 periodKey 가 글 그대로 남는다', env.rows('Themes').map(t => t.periodKey).join(',') === '2026-11-30,2026,2026-11,2026-12,2025');

// ------------------------------------------------------------------
section('saveAudio, getAudio');
const b64 = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 128, 127]).toString('base64');
ok('방장도 목사님도 아니면 음성을 못 올린다', refused('B', 'saveAudio', { base64: b64, mimeType: 'audio/webm', durationSec: 20 }) === '방장이나 목사님만 음성을 올릴 수 있습니다');
const au = call('A', 'saveAudio', { base64: b64, mimeType: 'audio/webm;codecs=opus', durationSec: 20 });
const got = call('B', 'getAudio', au.audioId);
ok('음성이 드라이브(가짜)에 저장되고 같은 내용으로 돌아온다', got.base64 === b64 && got.mimeType === 'audio/webm;codecs=opus' && got.durationSec === 20 && Object.keys(env.files).length === 1);
ok('Audio 탭에 파일 id 와 길이가 남는다', env.rows('Audio').length === 1 && /^file_/.test(env.rows('Audio')[0].fileId) && env.rows('Audio')[0].durationSec === '20');
ok('음성이 아닌 파일은 거절', refused('A', 'saveAudio', { base64: b64, mimeType: 'text/html' }) === '음성 파일만 올릴 수 있습니다');

// ------------------------------------------------------------------
section('saveSession, listSessions (themes)');
const draft = { startAt: '2026-11-30T05:30:00+09:00', repeatDays: [], alarmBeforeMin: 10, topics: [
  { title: '수술과 회복을 위해', body: '읽을 내용 1', requestIds: [q1.id, q3.id], reading: { kind: 'record', audioId: au.audioId, durationSec: 20 } },
  { title: '다음 세대와 교회학교', body: '읽을 내용 2', requestIds: [], reading: null } ] };
ok('방장이 아니면 기도 시간을 못 만든다', refused('B', 'saveSession', room.id, draft) === '방장만 할 수 있습니다');
const sess = call('A', 'saveSession', room.id, draft);
ok('saveSession 이 Session 을 돌려준다', sess.status === 'scheduled' && sess.roomName === '새벽기도방' && sess.startAt === '2026-11-30T05:30:00+09:00' && sess.topics.length === 2 && sess.topics[0].order === 0 && sess.topics[1].order === 1 && sess.topics[0].reading.durationSec === 20 && sess.topics[1].reading === null, sess);
const mineB = call('B', 'listMyRequests');
ok('담긴 신청은 included 가 되고 sessionId 가 붙는다', mineB.filter(q => q.id === q1.id)[0].targets[0].status === 'included' && mineB.filter(q => q.id === q1.id)[0].targets[0].sessionId === sess.id && mineB.filter(q => q.id === q2.id)[0].targets[0].status === 'posted');
const listB = call('B', 'listSessions', { from: '2026-11-30T00:00:00+09:00', to: '2026-12-01T23:59:59+09:00' });
ok('listSessions 에 themes 가 연간→월간→주간 순으로 붙는다', listB.length === 1 && listB[0].themes.map(t => t.unit).join(',') === 'year,month,week' && listB[0].themes[0].title === '말씀으로 새로워지는 교회 (고침)' && listB[0].themes[2].periodKey === '2026-11-30', listB[0] && listB[0].themes);
ok('themes 는 시트에 저장하지 않는다', Object.keys(env.rows('Sessions')[0]).indexOf('themes') < 0);
ok('등록하지 않은 사람에게는 기도 시간이 내려가지 않는다', call('C', 'listSessions', { roomId: room.id }).length === 0 && refused('C', 'getSession', sess.id) === '이 방을 등록한 사람만 볼 수 있습니다');
ok('범위 밖이면 빠진다', call('B', 'listSessions', { from: '2026-12-01T00:00:00+09:00' }).length === 0);
const sess2 = call('A', 'saveSession', room.id, Object.assign({}, draft, { id: sess.id, topics: [Object.assign({}, draft.topics[0], { id: sess.topics[0].id, requestIds: [q1.id] }), draft.topics[1]] }));
ok('고치면 기도 제목 id 가 유지되고, 빠진 신청은 received 로 돌아간다', sess2.topics[0].id === sess.topics[0].id && call('B', 'listMyRequests').filter(q => q.id === q3.id)[0].targets[0].status === 'received' && env.rows('Topics').length === 2);
ok('12월의 기도 시간에는 12월 주제가 붙는다', (function () { const s = call('A', 'saveSession', room.id, { startAt: '2026-12-08T05:30:00+09:00', topics: [{ title: '다음 주 제목' }] }); const u = s.themes.map(t => t.unit + ':' + t.periodKey).join(','); call('A', 'deleteSession', s.id); return u === 'year:2026,month:2026-12'; })());

// ------------------------------------------------------------------
section('liveAction, heartbeat, amen');
ok('방장이 아니면 진행할 수 없다', refused('B', 'liveAction', sess.id, 'start') === '방장만 할 수 있습니다');
ok('시작 전에는 아멘을 누를 수 없다', refused('B', 'amen', sess.id) === '기도 시간이 열려 있을 때 누를 수 있습니다');
ok('시작 전 상태', (function () { const l = call('B', 'getLive', sess.id); return l.status === 'scheduled' && l.startedAt === null && l.index === 0 && l.amen === 0; })());
call('B', 'heartbeat', sess.id);
const readsWait = env.stats.reads; const waiting = call('B', 'heartbeat', sess.id);
ok('기다리는 동안의 heartbeat 도 시트를 읽지 않고, 기다리는 사람 수를 준다', env.stats.reads === readsWait && waiting.status === 'scheduled' && waiting.people === 1, waiting);
env.clock.now = Date.parse('2026-11-30T05:30:00+09:00');
const t0 = env.clock.now;
let live = call('A', 'liveAction', sess.id, 'start');
ok('start: live, index 0, serverNow 는 서버 시각', live.status === 'live' && live.index === 0 && live.startedAt === t0 && live.serverNow === t0 && live.pausedAt === null, live);
ok('Live 탭에 재생 목록 길이가 남는다 (주제 3개 8초씩, 낭독 20초, 글 8초)', env.rows('Live')[0].durations === '[8,8,8,20,8]', env.rows('Live')[0]);
ok('기다리던 사람은 시작하자마자 진행 중으로 본다', call('B', 'getLive', sess.id).status === 'live');
call('A', 'heartbeat', sess.id); live = call('B', 'heartbeat', sess.id);
ok('heartbeat: 최근 30초 안의 서로 다른 사람 수', live.people === 2, live);
call('B', 'heartbeat', sess.id);
ok('같은 사람이 여러 번 와도 한 명', call('B', 'getLive', sess.id).people === 2);
ok('등록하지 않은 사람은 들어올 수 없다', refused('C', 'getLive', sess.id) === '이 방을 등록한 사람만 볼 수 있습니다' && refused('C', 'heartbeat', sess.id) !== null && refused('C', 'amen', sess.id) !== null);
env.tick(9 * SEC);
live = call('B', 'getLive', sess.id);
ok('낭독이 없는 항목은 8초 뒤 저절로 넘어간다', live.index === 1 && live.startedAt === t0 + 8 * SEC, live);
live = call('A', 'liveAction', sess.id, 'next');
ok('next', live.index === 2 && live.startedAt === env.clock.now);
env.tick(3 * SEC); live = call('A', 'liveAction', sess.id, 'pause');
const pausedAt = env.clock.now;
ok('pause', live.pausedAt === pausedAt && live.index === 2);
env.tick(60 * SEC);
ok('멈춘 동안에는 넘어가지 않는다', call('B', 'getLive', sess.id).index === 2);
live = call('A', 'liveAction', sess.id, 'resume');
ok('resume: 멈춘 만큼 startedAt 을 민다(읽던 자리 유지)', live.pausedAt === null && env.clock.now - live.startedAt === 3 * SEC, live);
live = call('A', 'liveAction', sess.id, 'prev');
ok('prev', live.index === 1 && live.startedAt === env.clock.now);
live = call('A', 'liveAction', sess.id, 'next'); live = call('A', 'liveAction', sess.id, 'next');
ok('next 두 번이면 첫 기도 제목(index 3)', live.index === 3);
call('B', 'amen', sess.id); live = call('B', 'amen', sess.id);
ok('amen 이 숫자로 쌓인다', live.amen === 2 && call('A', 'getLive', sess.id).amen === 2 && env.rows('Live')[0].amen === '2');
const warm = call('B', 'getLive', sess.id);
env.cache.clear();
const cold = call('B', 'getLive', sess.id);
ok('캐시가 비어도(시트에서 읽어도) 같은 진행 상태', cold.status === warm.status && cold.index === warm.index && cold.startedAt === warm.startedAt && cold.amen === warm.amen, { warm, cold });
ok('캐시가 비면 인원은 다시 센다', cold.people === 0 && call('B', 'heartbeat', sess.id).people === 1);
env.tick(31 * SEC);
ok('30초 넘게 소식이 없으면 인원에서 빠진다', call('A', 'getLive', sess.id).people === 0);
call('A', 'heartbeat', sess.id); call('B', 'heartbeat', sess.id);
const readsBefore = env.stats.reads; call('B', 'heartbeat', sess.id);
ok('진행 중 heartbeat 는 시트를 읽지 않는다(캐시만)', env.stats.reads === readsBefore, env.stats.reads - readsBefore);
ok('알 수 없는 진행 명령은 거절', refused('A', 'liveAction', sess.id, 'boom') === '알 수 없는 진행 명령입니다');
env.tick(5 * MINUTE);
live = call('A', 'liveAction', sess.id, 'end');
const endAt = env.clock.now;
ok('end: ended, 인원은 함께한 사람 수', live.status === 'ended' && live.people === 2 && live.amen === 2, live);
ok('마친 뒤 listSessions 의 상태와 숫자', (function () { const s = call('B', 'listSessions', { roomId: room.id })[0]; return s.status === 'ended' && s.people === 2 && s.amen === 2; })());

// ------------------------------------------------------------------
section("listMyRequests 가 'prayed' 로");
const after = call('B', 'listMyRequests');
const tg1 = after.filter(q => q.id === q1.id)[0].targets[0];
ok("담긴 신청의 target 이 prayed (+people, prayedAt, sessionId)", tg1.status === 'prayed' && tg1.people === 2 && tg1.sessionId === sess.id && Date.parse(tg1.prayedAt) === endAt, tg1);
ok('담기지 않은 신청과 유튜브 신청은 그대로', after.filter(q => q.id === q3.id)[0].targets[0].status === 'received' && after.filter(q => q.id === q2.id)[0].targets[0].status === 'posted');
ok('마친 뒤에는 아멘, 고치기, 다시 시작이 거절된다', refused('B', 'amen', sess.id) !== null && refused('A', 'saveSession', room.id, Object.assign({ id: sess.id }, draft)) === '이미 마친 기도 시간은 고칠 수 없습니다' && refused('A', 'liveAction', sess.id, 'start') === '이미 마친 기도 시간입니다');
ok('end 를 한 번 더 보내도 같은 답', call('A', 'liveAction', sess.id, 'end').status === 'ended');
ok('getSession 으로 마친 기도 시간을 다시 볼 수 있다', call('B', 'getSession', sess.id).topics[0].reading.audioId === au.audioId);

// ------------------------------------------------------------------
section('권한 없는 쓰기');
const n1 = call('A', 'saveNotice', room.id, { title: '첫 공지', body: '내용', pinned: true, notify: true });
env.tick(MINUTE);
const n2 = call('A', 'saveNotice', room.id, { title: '둘째 공지', body: '내용', pinned: true, notify: false });
env.tick(MINUTE);
const n3 = call('A', 'saveNotice', room.id, { title: '셋째 공지', body: '내용', pinned: false });
const notices = call('B', 'listNotices', room.id);
ok('공지: 고정은 하나만, 고정이 맨 앞, 그다음 최신순', notices.map(n => n.title + (n.pinned ? '*' : '')).join('|') === '둘째 공지*|셋째 공지|첫 공지' && notices[0].authorName === '박 권사', notices);
ok('등록하지 않은 사람에게는 공지가 내려가지 않는다', call('C', 'listNotices', room.id).length === 0);
const s3 = call('A', 'saveSession', room.id, { startAt: '2026-12-02T05:30:00+09:00', topics: [{ title: '수요일 제목', requestIds: [q3.id] }] });
const denied = {
  'updateRoom': refused('B', 'updateRoom', room.id, { name: 'x' }),
  'saveNotice': refused('B', 'saveNotice', room.id, { title: 'x' }),
  'deleteNotice': refused('B', 'deleteNotice', n1.id),
  'saveSession': refused('B', 'saveSession', room.id, { startAt: '2026-12-03T05:30:00+09:00', topics: [] }),
  'deleteSession': refused('B', 'deleteSession', s3.id),
  'liveAction': refused('B', 'liveAction', s3.id, 'start'),
  'listInbox': refused('B', 'listInbox', room.id),
  'removePost': refused('B', 'removePost', room.id, q2.id),
  'saveGathering': refused('B', 'saveGathering', { name: '새 모임' }),
  'saveSermon': refused('B', 'saveSermon', { title: 'x', text: 'y' }),
  'deleteSermon': refused('B', 'deleteSermon', 'sm_x'),
  'saveTheme': refused('B', 'saveTheme', { unit: 'year', periodKey: '2027', title: 'x' }),
  'deleteTheme': refused('B', 'deleteTheme', thM.id),
  'createRequest(남의 방)': refused('C', 'createRequest', { kind: 'text', text: 'x', roomIds: [room.id] }),
  'setRoomAlarm(등록 안 함)': refused('C', 'setRoomAlarm', room.id, { on: true, beforeMin: 5 })
};
Object.keys(denied).forEach(function (k) { ok('거절: ' + k + (denied[k] ? ' — "' + denied[k] + '"' : ''), denied[k] !== null); });
ok('거절된 쓰기는 시트를 바꾸지 않았다', env.rows('Rooms')[0].name === '새벽기도방' && env.rows('Notices').length === 3 && env.rows('Themes').length === 5 && env.rows('Sermons').length === 0 && env.rows('Gatherings').length === 4);

// ------------------------------------------------------------------
section('유튜브 영상(방에 바로 올라감), 교회 전체, 알림 목록');
ok('방 사람에게 올라온 영상이 보이고, 방장이 내리면 사라진다', call('B', 'listRoomPosts', room.id).length === 1 && call('C', 'listRoomPosts', room.id).length === 0 && call('A', 'removePost', room.id, q2.id) === true && call('B', 'listRoomPosts', room.id).length === 0 && call('A', 'listInbox', room.id).length === 2);
const g = call('A', 'getChurch').gatherings;
ok('교회 모임 네 가지가 꺼진 채 들어 있다', g.length === 4 && g.every(x => x.on === false) && g[1].time === '19:30' && g[1].days.join() === '3', g);
ok('saveGathering', call('A', 'saveGathering', { id: g[1].id, time: '19:00', on: true }).time === '19:00' && call('A', 'saveGathering', { name: '청년 기도회', days: [6], time: '20:00' }).type === '청년 기도회');
const sm = call('A', 'saveSermon', { type: 'daily', title: '두려워하지 말라', scripture: '이사야 41:10', text: '=말씀 본문', audioId: au.audioId, durationSec: 20 });
ok('saveSermon / getChurch.sermons', sm.authorName === '박 권사' && call('C', 'getChurch').sermons[0].text === '=말씀 본문' && call('C', 'getChurch').sermons[0].date === sm.date);
ok('설교에는 글·음성·유튜브 가운데 하나가 있어야 한다', refused('A', 'saveSermon', { title: '빈 설교' }) !== null);
const alerts = call('B', 'listAlerts');
ok('listAlerts: 기도 시간·기도 제목·공지·설교가 최신순으로', ['session', 'topic', 'notice', 'sermon'].every(k => alerts.some(a => a.kind === k)) && alerts.every((a, i) => i === 0 || Date.parse(alerts[i - 1].at) >= Date.parse(a.at)) && alerts.filter(a => a.kind === 'notice').length === 2 && !alerts.some(a => /둘째 공지/.test(a.title)), alerts.map(a => a.kind + ' ' + a.title));
ok('등록한 방이 없는 사람의 알림에는 설교만', call('C', 'listAlerts').every(a => a.kind === 'sermon'));
ok('deleteSermon, deleteTheme', call('A', 'deleteSermon', sm.id) === true && call('A', 'getChurch').sermons.length === 0 && call('A', 'deleteTheme', thM.id) === true && env.rows('Themes').length === 4);

// ------------------------------------------------------------------
section('반복 요일');
env.clock.now = Date.parse('2026-12-01T04:00:00+09:00');
const rep = call('A', 'saveSession', room.id, { startAt: '2026-12-01T05:30:00+09:00', repeatDays: [1, 2, 3, 4, 5], alarmBeforeMin: 10, topics: [{ title: '나라와 위정자들을 위해', requestIds: [q3.id], reading: { kind: 'record', audioId: au.audioId, durationSec: 20 } }] });
ok('방의 schedule 글이 반복 기도 시간에서 나온다', call('B', 'getRoom', room.id).schedule === '월·화·수·목·금 05:30', call('B', 'getRoom', room.id).schedule);
env.clock.now = Date.parse('2026-12-01T05:30:00+09:00');
call('A', 'liveAction', rep.id, 'start'); call('B', 'heartbeat', rep.id);
env.tick(10 * MINUTE); call('A', 'liveAction', rep.id, 'end');
const afterRep = call('B', 'listSessions', { roomId: room.id }).filter(s => s.repeatDays.length);
ok('한 번 기도한 신청은 다음 기도 시간에 다시 담아도 prayed 로 남는다', call('B', 'listMyRequests').filter(q => q.id === q3.id)[0].targets[0].status === 'prayed');
ok('반복 기도 시간을 마치면 다음 회차가 새 줄로 생긴다', afterRep.length === 2 && afterRep[0].id === rep.id && afterRep[0].status === 'ended' && afterRep[1].status === 'scheduled' && afterRep[1].startAt === '2026-12-02T05:30:00+09:00', afterRep.map(s => s.startAt + ' ' + s.status));
ok('다음 회차는 기도 제목과 낭독을 이어 받고, 이미 기도한 신청은 떼어 낸다', afterRep[1].topics.length === 1 && afterRep[1].topics[0].id !== rep.topics[0].id && afterRep[1].topics[0].requestIds.length === 0 && afterRep[1].topics[0].reading.audioId === au.audioId);
const next = afterRep[1];
env.clock.now = Date.parse('2026-12-02T08:00:00+09:00');
ok('시작하지 않아도 3시간 안에는 그 회차로 보인다', call('B', 'getSession', next.id).startAt === '2026-12-02T05:30:00+09:00');
env.clock.now = Date.parse('2026-12-02T08:31:00+09:00');
ok('시작하지 않은 채 3시간이 지나면 다음 회차로 넘겨 보여 준다', call('B', 'getSession', next.id).startAt === '2026-12-03T05:30:00+09:00');
env.clock.now = Date.parse('2026-12-04T09:00:00+09:00');   // 금요일 아침
ok('금요일 회차가 지나면 주말을 건너 월요일로', call('B', 'getSession', next.id).startAt === '2026-12-07T05:30:00+09:00' && call('B', 'getSession', next.id).themes.map(t => t.periodKey).join(',') === '2026,2026-12', call('B', 'getSession', next.id).startAt);

// ------------------------------------------------------------------
section('마치기를 잊은 기도 시간');
env.clock.now = Date.parse('2026-12-07T05:30:00+09:00');
const q4 = call('B', 'createRequest', { kind: 'text', text: '월요일에 부탁한 기도', anonymous: false, roomIds: [room.id] });
call('A', 'saveSession', room.id, { id: next.id, startAt: '2026-12-07T05:30:00+09:00', repeatDays: [1, 2, 3, 4, 5], topics: [{ title: '월요일 제목', requestIds: [q4.id] }] });
call('A', 'liveAction', next.id, 'start'); call('B', 'heartbeat', next.id);
env.tick(2 * HOUR);
ok('낭독이 끝나고 3시간이 안 됐으면 그대로 진행 중', call('B', 'getLive', next.id).status === 'live');
env.tick(2 * HOUR);
const swept = call('B', 'listSessions', { roomId: room.id }).filter(s => s.id === next.id)[0];
const tg3 = call('B', 'listMyRequests').filter(q => q.id === q4.id)[0].targets[0];
ok('3시간 넘게 마치지 않으면 저절로 마치고 신청은 prayed', swept.status === 'ended' && tg3.status === 'prayed' && tg3.sessionId === next.id && tg3.prayedAt === '2026-12-07T05:30:24+09:00' /* 연간·월간 주제 8초씩 + 글 8초가 끝난 때 */ && call('B', 'getLive', next.id).status === 'ended', { swept: swept.status, tg3 });
ok('저절로 마쳐도 다음 회차가 생긴다', call('B', 'listSessions', { roomId: room.id }).some(s => s.status === 'scheduled' && s.startAt === '2026-12-08T05:30:00+09:00'));

// ------------------------------------------------------------------
section('채팅, 글만 있는 제목이 머무는 시간');
(function () {
  const r0 = env.post('init', '', []); T.D = r0.data.token; call('D', 'setName', '바깥 사람');
  ok('등록하지 않은 사람은 채팅을 읽지도 쓰지도 못한다', /등록한 사람만/.test(refused('D', 'listChat', room.id) || '') && /등록한 사람만/.test(refused('D', 'sendChat', room.id, '안녕하세요') || ''));
  ok('처음에는 빈 목록', call('B', 'listChat', room.id).length === 0);
  const m1 = call('A', 'sendChat', room.id, '  오늘도 함께 기도합니다  ');
  ok('보낸 글은 앞뒤 빈칸을 떼고, 내 글로 돌아온다', m1.text === '오늘도 함께 기도합니다' && m1.mine === true && m1.userName === call('A', 'listRooms')[0].ownerName && m1.roomId === room.id, m1);
  const seen = call('B', 'listChat', room.id);
  ok('다른 사람에게는 남의 글로 보인다', seen.length === 1 && seen[0].id === m1.id && seen[0].mine === false && !('userId' in seen[0]), seen);
  const m2 = call('B', 'sendChat', room.id, '아멘'), m3 = call('B', 'sendChat', room.id, '=1+1');
  const after = call('A', 'listChat', room.id, { after: m1.id });
  ok('after 를 주면 그 뒤의 글만 온다', after.length === 2 && after[0].id === m2.id && after[1].id === m3.id && after[1].text === '=1+1', after);
  ok('모르는 after 면 최근 글을 모두 준다', call('A', 'listChat', room.id, { after: 'ch_없는것' }).length === 3);
  ok('빈 글과 200자 넘는 글은 거절', refused('A', 'sendChat', room.id, '   ') === '보낼 글을 적어 주세요' && /200자/.test(refused('A', 'sendChat', room.id, '가'.repeat(201)) || ''));
  ok('200자는 된다', call('A', 'sendChat', room.id, '가'.repeat(200)).text.length === 200);
  ok('Chat 탭에 글 그대로 쌓인다', env.rows('Chat').length === 4 && env.rows('Chat')[2].text === '=1+1');
  env.cache.clear();
  ok('캐시가 비어도 시트에서 다시 읽는다', call('B', 'listChat', room.id).length === 4);
  for (let i = 0; i < 260; i++) call('B', 'sendChat', room.id, '글 ' + i);
  const tail = call('A', 'listChat', room.id);
  ok('한 번에 최근 50개만 준다', tail.length === 50 && tail[49].text === '글 259', tail.length);
  ok('방마다 200개 남짓만 남긴다', env.rows('Chat').length <= 250 && env.rows('Chat').length >= 200, env.rows('Chat').length);
  ok('글만 있는 제목은 글 길이만큼 머문다 (8초에서 60초)', env.ctx.textSec_({ title: '짧은 제목', body: '' }) === 8 && env.ctx.textSec_({ title: '가'.repeat(5), body: '나'.repeat(100) }) === 21 && env.ctx.textSec_({ title: '', body: '다'.repeat(900) }) === 60);
})();

// ------------------------------------------------------------------
section('방장 음성 (WebRTC 신호)');
(function () {
  const startAt = new Date(env.clock.now + 5 * MINUTE).toISOString();
  const vs = call('A', 'saveSession', room.id, { startAt: startAt, topics: [{ title: '음성 시험' }] });
  ok('시작 전에는 음성을 켤 수 없다', /진행 중일 때만/.test(refused('A', 'rtcSend', vs.id, { type: 'on' }) || ''));
  env.tick(5 * MINUTE); call('A', 'liveAction', vs.id, 'start');
  ok('처음에는 voiceOn 이 false', call('B', 'getLive', vs.id).voiceOn === false && call('B', 'rtcPoll', vs.id, {}).voiceOn === false);
  ok('방장이 보내기 전에는 offer 를 거절하고 code 가 voice-off', (function () { const r = env.post('rtcSend', T.B, [vs.id, { to: 'host', type: 'offer', tag: 't1', data: 'v=0 offer' }]); return r.ok === false && r.code === 'voice-off'; })());
  ok('교인은 음성을 켤 수 없다', refused('B', 'rtcSend', vs.id, { type: 'on' }) === '방장만 음성을 보낼 수 있습니다');
  ok('등록하지 않은 사람은 신호를 보내지도 받지도 못한다', !!refused('D', 'rtcSend', vs.id, { to: 'host', type: 'offer', data: 'x' }) && !!refused('D', 'rtcPoll', vs.id, {}));
  ok('방장이 켜면 모두에게 voiceOn', call('A', 'rtcSend', vs.id, { type: 'on' }).voiceOn === true && call('B', 'getLive', vs.id).voiceOn === true && call('B', 'heartbeat', vs.id).voiceOn === true);
  const rows0 = env.stats.writes;
  call('B', 'rtcSend', vs.id, { to: 'host', type: 'offer', tag: 't1', data: 'v=0 offer-B' });
  const hostGot = call('A', 'rtcPoll', vs.id, { as: 'host', after: 0 });
  ok('방장이 offer 를 받는다 (보낸 사람, 이름, tag)', hostGot.voiceOn === true && hostGot.msgs.length === 1 && hostGot.msgs[0].type === 'offer' && hostGot.msgs[0].from === T.Bid && hostGot.msgs[0].fromName === '김 집사' && hostGot.msgs[0].tag === 't1' && hostGot.msgs[0].data === 'v=0 offer-B', hostGot);
  ok('교인은 방장 상자를 읽지 못한다', call('B', 'rtcPoll', vs.id, { as: 'host', after: 0 }).msgs.length === 0);
  ok('after 뒤의 신호만 다시 온다', call('A', 'rtcPoll', vs.id, { as: 'host', after: hostGot.msgs[0].seq }).msgs.length === 0);
  ok('교인은 answer 를 보낼 수 없다', refused('B', 'rtcSend', vs.id, { to: T.Aid, type: 'answer', data: 'x' }) === '방장만 할 수 있습니다');
  call('A', 'rtcSend', vs.id, { to: T.Bid, type: 'answer', tag: 't1', data: 'v=0 answer-A' });
  const bGot = call('B', 'rtcPoll', vs.id, { after: 0 });
  ok('교인이 자기 앞으로 온 answer 를 받는다', bGot.msgs.length === 1 && bGot.msgs[0].type === 'answer' && bGot.msgs[0].from === 'host' && bGot.msgs[0].tag === 't1' && bGot.msgs[0].data === 'v=0 answer-A', bGot);
  ok('신호는 시트에 적지 않는다', env.stats.writes === rows0, [rows0, env.stats.writes]);
  ok('너무 긴 신호는 거절', /너무 깁니다/.test(refused('B', 'rtcSend', vs.id, { to: 'host', type: 'offer', data: 'x'.repeat(20001) }) || ''));
  call('B', 'rtcSend', vs.id, { to: 'host', type: 'bye' });
  ok('듣기를 그만두면 방장에게 bye 가 간다', call('A', 'rtcPoll', vs.id, { as: 'host', after: hostGot.msgs[0].seq }).msgs.some(m => m.type === 'bye' && m.from === T.Bid));
  env.tick(25 * SEC);
  ok('방장 소식이 20초 넘게 끊기면 voiceOn 이 꺼진다', call('B', 'getLive', vs.id).voiceOn === false);
  call('A', 'rtcPoll', vs.id, { as: 'host', after: 0 });
  ok('방장이 다시 물으면 켜진 것으로 돌아온다', call('B', 'getLive', vs.id).voiceOn === true);
  ok('방장이 끄면 voiceOn 이 꺼지고 offer 는 거절', call('A', 'rtcSend', vs.id, { type: 'off' }).voiceOn === false && call('B', 'getLive', vs.id).voiceOn === false && !!refused('B', 'rtcSend', vs.id, { to: 'host', type: 'offer', data: 'x' }));
  call('A', 'rtcSend', vs.id, { type: 'on' }); call('A', 'liveAction', vs.id, 'end');
  ok('기도를 마치면 voiceOn 은 false', call('B', 'getLive', vs.id).voiceOn === false);
})();

// ------------------------------------------------------------------
section('지우기, 방 해제');
ok('기도 시간을 지우면 담긴 신청이 received 로 돌아간다', (function () {
  const q = call('B', 'createRequest', { kind: 'text', text: '새 부탁', roomIds: [room.id] });
  const s = call('A', 'saveSession', room.id, { startAt: '2026-12-20T05:30:00+09:00', topics: [{ title: 't', requestIds: [q.id] }] });
  const mid = call('B', 'listMyRequests').filter(x => x.id === q.id)[0].targets[0].status;
  call('A', 'deleteSession', s.id);
  return mid === 'included' && call('B', 'listMyRequests').filter(x => x.id === q.id)[0].targets[0].status === 'received' && refused('A', 'getSession', s.id) === '없는 기도 시간입니다';
})());
ok('방장은 자기 방을 해제할 수 없다', refused('A', 'leaveRoom', room.id) === '방장은 자기 방을 해제할 수 없습니다');
ok('해제하면 그 방의 기도 시간이 더는 내려오지 않는다', call('B', 'leaveRoom', room.id) === true && call('B', 'listSessions', {}).length === 0 && call('A', 'getRoom', room.id).memberCount === 1 && refused('B', 'getLive', sess.id) !== null);

// ------------------------------------------------------------------
section('시트에 들어간 값, 잠금');
ok('수식처럼 보이는 글이 글 그대로 저장되고 그대로 돌아온다', env.rows('Users').filter(u => u.id === T.Cid)[0].name === '=이름' && env.rows('Requests').filter(r => r.id === q3.id)[0].text === '- 금요일 면접을 앞두고 있습니다' && env.post('init', T.C, []).data.user.name === '=이름');
ok('시트가 값을 바꿔 읽을 만한 쓰기가 한 번도 없었다', env.coercions.length === 0, env.coercions.slice(0, 5));
ok('잠금을 겹쳐 잡은 적이 없다', env.lock.nested === 0);
env.lock.busy = true;
ok('잠금을 못 잡으면 쉬운 말로 거절한다', refused('A', 'setName', '박 권사') === '지금 쓰는 사람이 많습니다. 잠시 뒤 다시 해 주세요' && call('A', 'listRooms').length === 1);
env.lock.busy = false;
ok('예상하지 못한 서버 오류는 한 번도 없었다', env.errors.length === 0, env.errors.slice(0, 3));
const sc = env.ctx.selfCheck();
ok('selfCheck 가 가짜 환경에서 끝까지 돈다 (실제 확인은 구글에서)', sc.length === 6 && sc.every(l => /^통과/.test(l)), sc);

console.log('\n결과: 통과 ' + pass + ' · 실패 ' + failed);
process.exit(failed ? 1 : 0);
