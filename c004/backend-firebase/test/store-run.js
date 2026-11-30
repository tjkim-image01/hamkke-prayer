/* 저장소 시험: app/js/store-firebase.js (화면이 쓰는 그 파일)를 에뮬레이터에 붙여, 사람 여럿(익명 사용자 여럿)으로 한 바퀴 돌려 본다.
   실행 (backend-firebase 폴더에서):  npm run test:store
   이미 에뮬레이터를 켜 두었다면:      node test/store-run.js
   여기서 확인되지 않는 것: 실제 파이어베이스 프로젝트(속도, 사용 한도, 콘솔에 게시한 규칙), 브라우저에서 CDN 으로 SDK 를 불러오는 일,
   방장 음성의 실제 소리 연결(WebRTC). 신호가 오가는 것까지만 본다. */
'use strict';
const fs = require('fs'), path = require('path');
const firebase = require('firebase/compat/app');
require('firebase/compat/auth');
require('firebase/compat/firestore');
firebase.setLogLevel('silent');

const FS_HOST = '127.0.0.1:' + (process.env.FIRESTORE_PORT || 8785), AUTH_HOST = '127.0.0.1:' + (process.env.AUTH_PORT || 9185), PROJECT = 'demo-hamkke';
const CONFIG = { apiKey: 'demo-api-key-0000000000', projectId: PROJECT, appId: '1:1:web:demo', emulator: { firestore: FS_HOST, auth: 'http://' + AUTH_HOST } };
const APP = path.join(__dirname, '..', '..', 'app');
const SRC = fs.readFileSync(path.join(APP, 'js', 'store-firebase.js'), 'utf8');
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };   // 에뮬레이터에서만 통하는 관리자 표시 (콘솔에서 손으로 넣는 것과 같다)
const DOCS = 'http://' + FS_HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents/';

let pass = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  통과  ' + name); }
  else { failed++; console.log('  실패  ' + name + (detail !== undefined ? '\n        → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}
function msg(p) { return p.then(function () { return null; }, function (e) { return e && typeof e.message === 'string' ? e.message : '(Error 가 아님)'; }); }
const LONG = '주님, 우리의 기도를 들어 주시기를 구합니다. '.repeat(14);      // 300자를 넘는 글: 낭독이 없으면 60초 머문다
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { const v = await fn(); if (v) return Date.now() - t0; await sleep(15); } return -1; }

// 기기 하나 = 가짜 window 하나 + 따로 로그인한 파이어베이스 앱 하나
let seq = 0;
function device(storage) {
  const data = storage || {}, events = [];
  const win = { firebase, APP_CONFIG: {}, fetch, Blob, console, setTimeout, clearTimeout,
    localStorage: { getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; }, setItem(k, v) { data[k] = String(v); }, removeItem(k) { delete data[k]; } },
    CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; }, dispatchEvent(e) { events.push(e); } };
  new Function('window', SRC)(win);
  const S = win.FirebaseStore._make({ appName: 'device-' + (++seq), config: CONFIG });
  return { S, win, events, data, make: win.FirebaseStore._make, test: win.FirebaseStore._test };
}
async function adminSet(docPath, fields) { const r = await fetch(DOCS + docPath, { method: 'PATCH', headers: ADMIN, body: JSON.stringify({ fields }) }); if (!r.ok) throw new Error('adminSet ' + r.status); }
async function adminGet(docPath) { const r = await fetch(DOCS + docPath, { headers: ADMIN }); return r.ok ? r.json() : null; }
async function adminList(colPath) { const r = await fetch(DOCS + colPath + '?pageSize=100', { headers: ADMIN }); const j = await r.json(); return j.documents || []; }

(async function () {
  // 깨끗한 데서 시작한다
  await fetch('http://' + FS_HOST + '/emulator/v1/projects/' + PROJECT + '/databases/(default)/documents', { method: 'DELETE' });
  await adminSet('secret/church', { code: { stringValue: 'church-code-7' } });

  const H = device(), M = device(), O = device();      // 방장, 교인, 밖에 있는 사람
  const host = H.S, mem = M.S, out = O.S;

  console.log('\n[모양]');
  const api = fs.readFileSync(path.join(APP, 'API.md'), 'utf8').split('## 메서드')[1].split('## 규칙')[0];
  const names = []; api.split('\n').forEach(function (l) { const m = /^(\w+)\(/.exec(l); if (m && names.indexOf(m[1]) < 0) names.push(m[1]); });
  ok('API.md 의 메서드 ' + names.length + '개가 모두 있다', names.length >= 30 && names.every(n => typeof host[n] === 'function'), names.filter(n => typeof host[n] !== 'function'));
  const local = fs.readFileSync(path.join(APP, 'js', 'store-local.js'), 'utf8'), localNames = [];
  local.replace(/def\('(\w+)'/g, function (_, n) { localNames.push(n); }); local.replace(/\bS\.(\w+) = function/g, function (_, n) { localNames.push(n); });
  const lacking = localNames.filter(n => typeof host[n] !== 'function');
  ok('LocalStore 에 있는 메서드 가운데 없는 것은 _reset, _clearPastor 뿐', lacking.sort().join(',') === '_clearPastor,_reset', lacking);
  ok('바로 받기용 메서드 watchLive, watchChat 이 있다', typeof host.watchLive === 'function' && typeof host.watchChat === 'function');

  console.log('\n[나: 익명 로그인, 이름]');
  const meH = await host.init();
  ok('init 이 이름 없는 User 를 돌려준다', meH && typeof meH.id === 'string' && meH.id.length > 10 && meH.name === '' && meH.isPastor === false && Object.keys(meH).sort().join() === 'id,isPastor,name', meH);
  const off = host._serverOffset();
  ok('서버 시각과 기기 시각의 차이를 재어 둔다 (같은 컴퓨터라 1초 안쪽)', off.measuredAt > 0 && Math.abs(off.offset) < 1000, off);
  ok('이름이 비면 거절', (await msg(host.setName('  '))) === '이름을 적어 주세요' && (await msg(host.setName('가'.repeat(21)))) === '이름은 20자까지 적을 수 있습니다');
  const named = await host.setName(' 방장  테스트 ');
  ok('setName 이 User 를 돌려준다 (빈칸 정리)', named.id === meH.id && named.name === '방장 테스트', named);
  ok('init 을 다시 부르면 지금의 사용자', (await host.init()).name === '방장 테스트');
  const meM = await mem.init(); await mem.setName('교인 테스트');
  const meO = await out.init(); await out.setName('손님 테스트');
  ok('기기마다 다른 사람이다', meM.id !== meH.id && meO.id !== meM.id);
  ok('내 정보를 이 기기에 적어 둔다(다음에 바로 열리게)', JSON.parse(H.data['hamkke.c004.fbuser']).name === '방장 테스트');

  console.log('\n[기도방: 만들기, 초대 코드로 등록]');
  ok('처음에는 방이 없다', (await host.listRooms()).length === 0);
  ok('방 이름이 비면 거절', (await msg(host.createRoom({ name: ' ' }))) === '방 이름을 적어 주세요');
  let room = await host.createRoom({ name: '새벽기도방', intro: '함께 기도합니다', joinMode: 'code', discordUrl: 'discord.gg/test', acceptRequests: true });
  ok('만든 사람이 방장이고 초대 코드가 나온다', room.isOwner && room.joined && /^[A-Z2-9]{6}$/.test(room.inviteCode) && room.ownerName === '방장 테스트' && room.memberCount === 1 && room.discordUrl === 'https://discord.gg/test' && room.schedule === '기도 시간 없음' && room.alarm.on === true && room.alarm.beforeMin === 10, room);
  await until(async () => (await mem.listRooms()).length === 1);
  let seen = (await mem.listRooms())[0];
  ok('등록하지 않은 사람에게는 방 겉만 보인다 (초대 코드, 통화 주소는 빈칸)', seen && seen.id === room.id && seen.joined === false && seen.isOwner === false && seen.inviteCode === '' && seen.discordUrl === '' && seen.ownerName === '방장 테스트' && seen.memberCount === 1, seen);
  ok('코드 방을 방 id 로는 등록하지 못한다', (await msg(mem.joinRoom(room.id))) === '이 방은 초대 코드를 넣어야 등록할 수 있습니다');
  ok('틀린 코드는 찾지 못한다', (await msg(mem.joinRoom('ZZZZ99'))) === '그 초대 코드로는 방을 찾지 못했습니다' && (await msg(mem.joinRoom(''))) === '방 이름이나 초대 코드를 넣어 주세요');
  ok('등록 전에는 기도 시간, 채팅을 못 본다', (await mem.listSessions({ roomId: room.id })).length === 0 && (await msg(mem.listChat(room.id))) === '이 방을 등록한 사람만 채팅할 수 있습니다' && (await mem.listNotices(room.id)).length === 0);
  const joinedRoom = await mem.joinRoom(room.inviteCode.toLowerCase());
  ok('초대 코드(소문자로 넣어도)로 등록한다', joinedRoom.joined && !joinedRoom.isOwner && joinedRoom.inviteCode === room.inviteCode && joinedRoom.discordUrl === 'https://discord.gg/test' && joinedRoom.memberCount === 2, joinedRoom);
  ok('다시 등록해도 그대로다', (await mem.joinRoom(room.inviteCode)).memberCount === 2);
  const t1 = await until(async () => (await host.getRoom(room.id)).memberCount === 2);
  ok('방장 쪽에도 사람 수 2가 보인다', t1 >= 0);
  const open = await host.createRoom({ name: '열린 방', intro: '', joinMode: 'open', discordUrl: '', acceptRequests: false });
  await until(async () => (await out.listRooms()).length === 2);
  ok('"누구나" 방은 방 id 로 등록한다', (await out.joinRoom(open.id)).joined === true);
  ok('방장은 자기 방을 해제하지 못한다', (await msg(host.leaveRoom(room.id))) === '방장은 자기 방을 해제할 수 없습니다');
  ok('방 고치기는 방장만', (await msg(mem.updateRoom(room.id, { name: '내 방' }))) === '방장만 할 수 있습니다' && (await host.updateRoom(room.id, { intro: '매일 새벽에 기도합니다' })).intro === '매일 새벽에 기도합니다');
  ok('알람 정하기', (await mem.setRoomAlarm(room.id, { on: true, beforeMin: 30 })).alarm.beforeMin === 30 && (await msg(out.setRoomAlarm(room.id, { on: true, beforeMin: 5 }))) === '등록한 방에서만 알람을 정할 수 있습니다');
  ok('없는 방', (await msg(mem.getRoom('nope'))) === '없는 기도방입니다');

  console.log('\n[교회: 모임, 목사님, 주제, 설교]');
  let church = await mem.getChurch();
  ok('처음 쓰는 교회에도 모임 넷이 보인다', church.gatherings.length === 4 && church.gatherings.map(g => g.type).join() === 'daily,wed,fri,sun' && church.gatherings[1].name === '수요예배' && church.themes.length === 0 && church.sermons.length === 0, church.gatherings);
  ok('목사님이 아니면 못 쓴다', (await msg(host.saveSermon({ title: '말씀', text: '본문' }))) === '목사님만 할 수 있습니다' && (await msg(host.saveTheme({ unit: 'year', periodKey: '2026', title: '주제' }))) === '목사님만 할 수 있습니다' && (await msg(host.saveGathering({ id: 'g-wed', on: true }))) === '목사님만 할 수 있습니다');
  ok('교회 코드가 틀리면 거절', (await msg(host.setPastor('0000'))) === '교회 코드가 맞지 않습니다' && (await host.init()).isPastor === false);
  ok('교회 코드가 맞으면 목사님', (await host.setPastor(' church-code-7 ')).isPastor === true && (await host.init()).isPastor === true);
  const now = new Date(), two = n => ('0' + n).slice(-2), mon = new Date(now); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
  const weekKey = mon.getFullYear() + '-' + two(mon.getMonth() + 1) + '-' + two(mon.getDate()), todayKey = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
  const thY = await host.saveTheme({ unit: 'year', periodKey: String(now.getFullYear()), title: '말씀으로 새로워지는 교회', body: LONG });
  const thW = await host.saveTheme({ unit: 'week', periodKey: todayKey, title: '치료 중인 성도들의 회복', body: '' });
  ok('주제를 넣는다 (주간은 그 주 월요일로 맞춘다)', thY.state === 'now' && thW.periodKey === weekKey && thW.state === 'now', thW);
  await host.saveTheme({ unit: 'week', periodKey: weekKey, title: '병상에 있는 성도들', body: LONG });
  await until(async () => { const th = (await mem.getChurch()).themes; return th.length === 2 && th[1].title === '병상에 있는 성도들'; });
  church = await mem.getChurch();
  ok('같은 기간의 주제는 하나만 (덮어쓴다)', church.themes.length === 2 && church.themes[0].unit === 'year' && church.themes[1].title === '병상에 있는 성도들', church.themes);
  ok('주제 넣을 때 거절하는 것', (await msg(host.saveTheme({ unit: 'day', periodKey: '2026', title: 'x' }))) === '어느 기간의 주제인지 골라 주세요' && (await msg(host.saveTheme({ unit: 'year', periodKey: '2026', title: '' }))) === '주제를 적어 주세요');
  const g = await host.saveGathering({ id: 'g-wed', time: '20:00', on: true });
  await until(async () => (await mem.getChurch()).gatherings[1].time === '20:00');
  church = await mem.getChurch();
  ok('목사님이 모임을 고치면 그때 넷이 함께 저장된다', g.time === '20:00' && g.on === true && church.gatherings.length === 4 && church.gatherings[1].on === true && church.gatherings[0].on === false && (await adminList('gatherings')).length === 4, church.gatherings);
  ok('설교: 글, 음성, 유튜브 가운데 하나는 있어야', (await msg(host.saveSermon({ title: '감사' }))) === '글, 음성, 유튜브 가운데 하나는 넣어 주세요' && (await msg(host.saveSermon({ title: '', text: 'x' }))) === '설교 제목을 적어 주세요');
  const sm = await host.saveSermon({ type: 'wed', title: '감사로 여는 문', scripture: '시편 100:4', text: '감사함으로 그의 문에 들어가며', youtubeUrl: 'youtu.be/abc' });
  await until(async () => (await mem.getChurch()).sermons.length === 1);
  church = await mem.getChurch();
  ok('설교가 모두에게 보인다', church.sermons[0].id === sm.id && church.sermons[0].authorName === '방장 테스트' && church.sermons[0].youtubeUrl === 'https://youtu.be/abc' && Object.keys(church.sermons[0]).sort().join() === 'audioId,authorName,date,durationSec,id,scripture,text,title,type,youtubeUrl', church.sermons[0]);

  console.log('\n[기도 부탁: 이름 가림, 신청함]');
  ok('부탁할 때 거절하는 것', (await msg(mem.createRequest({ kind: 'text', text: '', roomIds: [room.id] }))) === '기도 부탁할 내용을 적어 주세요' && (await msg(mem.createRequest({ kind: 'text', text: '기도', roomIds: [] }))) === '함께 기도해 줄 방을 하나 이상 골라 주세요'
    && (await msg(out.createRequest({ kind: 'text', text: '기도', roomIds: [room.id] }))) === '새벽기도방은(는) 아직 등록하지 않은 방입니다' && (await msg(out.createRequest({ kind: 'text', text: '기도', roomIds: [open.id] }))) === '열린 방은(는) 지금 기도 신청을 받지 않습니다'
    && (await msg(mem.createRequest({ kind: 'youtube', youtubeUrl: 'https://example.com/x', roomIds: [room.id] }))) === '유튜브 주소를 붙여 넣어 주세요');
  const q1 = await mem.createRequest({ kind: 'text', text: '어머니의 수술과 회복을 위해 기도 부탁드립니다', youtubeUrl: '', anonymous: true, roomIds: [room.id] });
  ok('가린 신청: 본인에게는 자기 이름이 보인다', q1.anonymous === true && q1.authorName === '교인 테스트' && q1.targets.length === 1 && q1.targets[0].status === 'received' && q1.targets[0].roomName === '새벽기도방', q1);
  const q2 = await mem.createRequest({ kind: 'text', text: '면접을 앞두고 있습니다', anonymous: false, roomIds: [room.id] });
  const q3 = await mem.createRequest({ kind: 'youtube', text: '선교지 소식', youtubeUrl: 'https://youtu.be/xyz', anonymous: false, roomIds: [room.id] });
  ok('유튜브 부탁은 바로 올라간다', q3.targets[0].status === 'posted');
  ok('신청함은 방장만', (await msg(mem.listInbox(room.id))) === '방장만 할 수 있습니다');
  host._forget();
  let inbox = await host.listInbox(room.id);
  const in1 = inbox.filter(x => x.id === q1.id)[0], in2 = inbox.filter(x => x.id === q2.id)[0];
  ok('방장의 신청함: 가린 신청은 이름이 null, 밝힌 신청은 이름', inbox.length === 3 && in1.authorName === null && in1.authorId === null && in1.anonymous === true && in2.authorName === '교인 테스트' && in1.targets.length === 1 && in1.targets[0].roomId === room.id, inbox);
  const rawAsk = JSON.stringify(await adminGet('rooms/' + room.id + '/inbox/' + q1.id));
  ok('신청함 문서를 직접 열어도 작성자를 알 수 있는 값이 없다', rawAsk.indexOf(meM.id) < 0 && rawAsk.indexOf('교인') < 0 && rawAsk.indexOf('어머니') > 0, rawAsk);
  ok('올라온 영상: 등록한 사람에게 보이고 방장이 내린다', (await mem._listRoomPosts(room.id)).length === 1 && (await out._listRoomPosts(room.id)).length === 0 && (await msg(mem._removePost(room.id, q3.id))) === '방장만 할 수 있습니다' && (await host._removePost(room.id, q3.id)) === true && (mem._forget(), (await mem._listRoomPosts(room.id)).length === 0));
  ok('내린 영상은 내 기도에서도 그 방이 빠진다', (await mem.listMyRequests()).filter(x => x.id === q3.id)[0].targets.length === 0);

  console.log('\n[공지]');
  ok('공지는 방장만 쓴다', (await msg(mem.saveNotice(room.id, { title: '가짜' }))) === '방장만 할 수 있습니다' && (await msg(host.saveNotice(room.id, { title: '' }))) === '공지 제목을 적어 주세요');
  const n1 = await host.saveNotice(room.id, { title: '첫 공지', body: '내용', pinned: true, notify: true });
  await sleep(1100);
  const n2 = await host.saveNotice(room.id, { title: '둘째 공지', body: '', pinned: true, notify: false });
  mem._forget();
  let notices = await mem.listNotices(room.id);
  ok('고정은 방마다 하나, 고정된 것이 맨 앞', notices.length === 2 && notices[0].id === n2.id && notices[0].pinned === true && notices[1].pinned === false && notices[0].authorName === '방장 테스트' && Object.keys(notices[0]).sort().join() === 'authorName,body,createdAt,id,pinned,roomId,title', notices);
  const n1b = await host.saveNotice(room.id, { id: n1.id, title: '첫 공지(고침)', body: '내용', pinned: false, notify: true });
  ok('공지 고치기와 지우기', n1b.id === n1.id && n1b.createdAt === n1.createdAt && (await msg(mem.deleteNotice(n2.id))) === '방장만 할 수 있습니다' && (await host.deleteNotice(n2.id)) === true && (mem._forget(), (await mem.listNotices(room.id)).length === 1));

  console.log('\n[기도 시간: 올리기]');
  const startAt = new Date(Date.now() + 5 * 60000);
  ok('기도 시간은 방장만 올린다', (await msg(mem.saveSession(room.id, { startAt: startAt.toISOString(), topics: [] }))) === '방장만 할 수 있습니다' && (await msg(host.saveSession(room.id, { topics: [] }))) === '함께 기도할 날짜와 시간을 정해 주세요'
    && (await msg(host.saveSession(room.id, { startAt: startAt.toISOString(), topics: [{ title: '' }] }))) === '1번째 기도 제목에 제목이 없습니다');
  let sess = await host.saveSession(room.id, { startAt: startAt.toISOString(), repeatDays: [0, 1, 2, 3, 4, 5, 6], alarmBeforeMin: 10, topics: [
    { title: '수술을 앞둔 성도와 가족', body: '회복을 위해 기도합니다', requestIds: [q1.id], reading: null },
    { title: '다음 세대', body: '', requestIds: [], reading: null }] });
  ok('Session 모양: 교회 기도 주제가 기도 순서 맨 앞(연간 → 주간)', sess.roomId === room.id && sess.roomName === '새벽기도방' && sess.status === 'scheduled' && sess.themes.length === 2 && sess.themes[0].unit === 'year' && sess.themes[1].unit === 'week' && sess.topics.length === 2 && sess.topics[0].order === 0 && sess.topics[0].requestIds[0] === q1.id
    && sess.repeatDays.length === 7 && Object.keys(sess).sort().join() === 'alarmBeforeMin,amen,id,people,repeatDays,roomId,roomName,startAt,status,themes,topics', sess);
  const t2 = await until(async () => (await mem.listSessions()).length === 1);
  ok('교인의 목록에 바로 보인다 (' + t2 + 'ms)', t2 >= 0 && (await mem.getSession(sess.id)).topics[0].title === '수술을 앞둔 성도와 가족');
  ok('등록하지 않은 사람은 못 본다', (await msg(out.getSession(sess.id))) === '이 방을 등록한 사람만 볼 수 있습니다' && (await out.listSessions()).length === 0 && (await msg(mem.getSession(room.id + '_nope'))) === '없는 기도 시간입니다');
  mem._forget();
  let mine = await mem.listMyRequests();
  ok('담긴 신청은 "담김"(included)이 된다', mine.length === 3 && mine.filter(x => x.id === q1.id)[0].targets[0].status === 'included' && mine.filter(x => x.id === q1.id)[0].targets[0].sessionId === sess.id && mine.filter(x => x.id === q2.id)[0].targets[0].status === 'received', mine);
  ok('방의 시간표 글이 만들어진다', /^매일 \d\d:\d\d$/.test((await host.getRoom(room.id)).schedule) && (await until(async () => /^매일/.test((await out.listRooms()).filter(r => r.id === room.id)[0].schedule))) >= 0, (await host.getRoom(room.id)).schedule);
  sess = await host.saveSession(room.id, { id: sess.id, startAt: startAt.toISOString(), repeatDays: [0, 1, 2, 3, 4, 5, 6], alarmBeforeMin: 10, topics: [
    { id: sess.topics[0].id, title: '수술을 앞둔 성도와 가족', body: sess.topics[0].body, requestIds: [q1.id, q2.id], reading: null }, { id: sess.topics[1].id, title: '다음 세대', body: '', requestIds: [] }] });
  mem._forget();
  ok('고쳐서 신청을 더 담는다', (await mem.listMyRequests()).filter(x => x.id === q2.id)[0].targets[0].status === 'included');
  const alerts = await mem.listAlerts();
  ok('알림 목록: 새 기도 제목, 기도 시간, 공지, 설교', alerts.some(a => a.kind === 'topic' && a.sessionId === sess.id) && alerts.some(a => a.kind === 'session' && /^30분 전 알림 · 새벽기도방 기도/.test(a.title)) && alerts.some(a => a.kind === 'notice' && /첫 공지/.test(a.title)) && alerts.some(a => a.kind === 'sermon' && a.title === '수요예배 · 감사로 여는 문')
    && Object.keys(alerts[0]).sort().join() === 'at,body,id,kind,roomId,sermonId,sessionId,title', alerts.map(a => a.title));

  console.log('\n[기도 시간: 진행 (바로 전해지는지)]');
  const got = []; const stopLive = mem.watchLive(sess.id, function (l) { got.push({ l, at: Date.now() }); });
  let live = await mem.getLive(sess.id);
  ok('시작 전 LiveState', live.status === 'scheduled' && live.index === 0 && live.startedAt === null && live.voiceOn === false && Math.abs(live.serverNow - Date.now()) < 1000 && live.videoOn === false && Object.keys(live).sort().join() === 'amen,index,pausedAt,people,serverNow,startedAt,status,videoOn,voiceOn', live);
  ok('진행은 방장만', (await msg(mem.liveAction(sess.id, 'start'))) === '방장만 할 수 있습니다' && (await msg(host.liveAction(sess.id, 'next'))) === '먼저 기도를 시작해 주세요' && (await msg(host.liveAction(sess.id, 'jump'))) === '알 수 없는 진행 명령입니다');
  await mem.heartbeat(sess.id);
  let at0 = Date.now(); live = await host.liveAction(sess.id, 'start');
  const tStart = await until(() => got.some(x => x.l.status === 'live'), 5000);
  ok('방장이 시작하면 교인에게 바로 전해진다 (' + (got.filter(x => x.l.status === 'live')[0] || { at: 0 }).at + ' - ' + at0 + ' = ' + ((got.filter(x => x.l.status === 'live')[0] || { at: 0 }).at - at0) + 'ms)', live.status === 'live' && live.index === 0 && tStart >= 0 && (got.filter(x => x.l.status === 'live')[0].at - at0) < 1000);
  await host.heartbeat(sess.id);
  const tPeople = await until(async () => (await host.heartbeat(sess.id)).people === 2 && (await mem.heartbeat(sess.id)).people === 2, 20000);
  ok('참여 인원이 둘로 보인다 (' + tPeople + 'ms)', tPeople >= 0);
  ok('아직 첫 자리(연간 주제, 60초)에 있다', (await mem.getLive(sess.id)).index === 0);
  at0 = Date.now(); live = await host.liveAction(sess.id, 'next');
  await until(() => got.some(x => x.l.index === 1), 5000);
  const dNext = (got.filter(x => x.l.index === 1)[0] || { at: 1e15 }).at - at0;
  ok('방장이 다음을 누르면 교인에게 1초 안에 전해진다 (' + dNext + 'ms)', live.index === 1 && dNext < 1000 && (await mem.getLive(sess.id)).index === 1);
  live = await host.liveAction(sess.id, 'pause');
  await until(() => got.some(x => x.l.pausedAt), 3000);
  ok('멈춤과 이어서', !!live.pausedAt && !!(await mem.getLive(sess.id)).pausedAt && (await host.liveAction(sess.id, 'resume')).pausedAt === null);
  live = await host.liveAction(sess.id, 'prev');
  ok('이전', live.index === 0 && (await until(async () => (await mem.getLive(sess.id)).index === 0, 3000)) >= 0);
  // 셋째 자리(첫 기도 제목)는 글이 짧아 8초 머문다. 기다리면 기기에서 계산해 다음으로 넘어간다
  await host.liveAction(sess.id, 'next'); live = await host.liveAction(sess.id, 'next');
  ok('두 번 넘겨 셋째 자리', live.index === 2 && (await until(async () => (await mem.getLive(sess.id)).index === 2, 3000)) >= 0);
  await sleep(8300);
  live = await mem.getLive(sess.id);
  ok('머무는 시간이 지나면 기기에서 계산해 다음 자리로 넘어간다 (서버 없이)', live.index === 3 && live.status === 'live' && (await host.getLive(sess.id)).index === 3, live);
  ok('아멘', (await mem.amen(sess.id)).amen >= 1);

  console.log('\n[채팅 (바로 전해지는지)]');
  const chatH = []; const stopChatH = host.watchChat(room.id, function (l) { l.forEach(m => chatH.push({ m, at: Date.now() })); });
  ok('처음에는 비어 있다', (await host.listChat(room.id)).length === 0);
  ok('채팅 거절', (await msg(mem.sendChat(room.id, ' '))) === '보낼 글을 적어 주세요' && (await msg(mem.sendChat(room.id, 'ㄱ'.repeat(201)))) === '글은 200자까지 보낼 수 있습니다' && (await msg(out.sendChat(room.id, '안녕하세요'))) === '이 방을 등록한 사람만 채팅할 수 있습니다');
  at0 = Date.now(); const c1 = await mem.sendChat(room.id, '함께 기도합니다');
  await until(() => chatH.some(x => x.m.id === c1.id), 5000);
  const dChat = (chatH.filter(x => x.m.id === c1.id)[0] || { at: 1e15 }).at - at0;
  ok('교인의 글이 방장에게 바로 보인다 (' + dChat + 'ms)', c1.mine === true && c1.userName === '교인 테스트' && dChat < 1000 && chatH[0].m.mine === false && chatH[0].m.userName === '교인 테스트' && Object.keys(c1).sort().join() === 'createdAt,id,mine,roomId,text,userName', chatH);
  const c2 = await host.sendChat(room.id, '아멘'), c3 = await mem.sendChat(room.id, '감사합니다');
  await until(async () => (await mem.listChat(room.id)).length === 3);
  const all = await mem.listChat(room.id);
  ok('listChat: 오래된 것부터, after 뒤의 글만', all.map(m => m.id).join() === [c1.id, c2.id, c3.id].join() && all[1].mine === false && all[2].mine === true && (await mem.listChat(room.id, { after: c1.id })).length === 2 && (await mem.listChat(room.id, { after: c3.id })).length === 0 && (await mem.listChat(room.id, { after: 'gone' })).length === 3, all);
  stopChatH();

  console.log('\n[방장 음성 신호]');
  ok('음성 켜기는 방장만', (await msg(mem.rtcSend(sess.id, { type: 'on' }))) === '방장만 음성을 보낼 수 있습니다');
  const refuse = await mem.rtcSend(sess.id, { to: 'host', type: 'offer', tag: 'a1', data: 'v=0 offer' }).then(() => null, e => e);
  ok('방장이 보내는 중이 아니면 듣기 신청을 거절 (code voice-off)', refuse && refuse.code === 'voice-off' && refuse.message === '방장이 음성 보내기를 멈췄습니다', refuse && refuse.message);
  ok('방장이 음성을 켠다', (await host.rtcSend(sess.id, { type: 'on' })).voiceOn === true);
  const tVoice = await until(() => got.some(x => x.l.voiceOn === true), 3000);
  ok('교인에게 voiceOn 이 바로 전해진다 (' + tVoice + 'ms), 음성만이면 videoOn 은 false', tVoice >= 0 && (await mem.getLive(sess.id)).voiceOn === true && (await mem.getLive(sess.id)).videoOn === false);
  await host.rtcSend(sess.id, { type: 'on', video: true });
  ok('영상과 함께 보내면 videoOn 이 전해진다', (await until(async () => (await mem.getLive(sess.id)).videoOn === true, 3000)) >= 0 && (await mem.getLive(sess.id)).voiceOn === true);
  await host.rtcPoll(sess.id, { as: 'host', after: 0 }); await mem.rtcPoll(sess.id, { after: 0 });      // 듣기를 먼저 열어 둔다
  at0 = Date.now(); await mem.rtcSend(sess.id, { to: 'host', type: 'offer', tag: 'a1', data: 'v=0 offer-sdp' });
  let hostMsgs = [];
  const tOffer = await until(async () => { hostMsgs = (await host.rtcPoll(sess.id, { as: 'host', after: 0 })).msgs; return hostMsgs.length > 0; }, 5000);
  ok('듣기 신청(offer)이 방장에게 간다 (' + (Date.now() - at0) + 'ms)', tOffer >= 0 && hostMsgs[0].type === 'offer' && hostMsgs[0].from === meM.id && hostMsgs[0].fromName === '교인 테스트' && hostMsgs[0].tag === 'a1' && hostMsgs[0].data === 'v=0 offer-sdp' && hostMsgs[0].seq > 0, hostMsgs);
  ok('seq 뒤의 것만 준다', (await host.rtcPoll(sess.id, { as: 'host', after: hostMsgs[0].seq })).msgs.length === 0);
  ok('교인은 방장인 척 답하지 못한다', (await msg(mem.rtcSend(sess.id, { to: meH.id, type: 'answer', tag: 'a1', data: 'x' }))) === '방장만 할 수 있습니다');
  await host.rtcSend(sess.id, { to: meM.id, type: 'answer', tag: 'a1', data: 'v=0 answer-sdp' });
  let memMsgs = [];
  const tAns = await until(async () => { memMsgs = (await mem.rtcPoll(sess.id, { after: 0 })).msgs; return memMsgs.length > 0; }, 5000);
  ok('답(answer)이 그 교인에게 간다', tAns >= 0 && memMsgs[0].type === 'answer' && memMsgs[0].from === 'host' && memMsgs[0].tag === 'a1' && memMsgs[0].data === 'v=0 answer-sdp', memMsgs);
  ok('받은 신호는 지워진다', (await until(async () => (await adminList('rooms/' + room.id + '/sessions/' + sess.id.split('_')[1] + '/rtcHost')).length === 0, 3000)) >= 0);
  ok('방장이 음성을 끈다 (videoOn 도 꺼진다)', (await host.rtcSend(sess.id, { type: 'off' })).voiceOn === false && (await until(async () => (await mem.rtcPoll(sess.id, { after: 0 })).voiceOn === false, 3000)) >= 0 && (await mem.getLive(sess.id)).videoOn === false);

  console.log('\n[음성 (문서에 조각내어)]');
  ok('방장이나 목사님만 올린다', (await msg(mem.saveAudio(new Blob([new Uint8Array(10)], { type: 'audio/webm' }), { durationSec: 1 }))) === '방장이나 목사님만 음성을 올릴 수 있습니다');
  ok('너무 큰 음성, 빈 음성, 음성이 아닌 파일은 거절', (await msg(host.saveAudio(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'audio/webm' })))) === '음성이 너무 깁니다. 5MB 안쪽으로 올려 주세요' && (await msg(host.saveAudio(new Blob([], { type: 'audio/webm' })))) === '음성이 비어 있습니다. 다시 녹음해 주세요'
    && (await msg(host.saveAudio(new Blob([new Uint8Array(10)], { type: 'text/html' })))) === '음성 파일만 올릴 수 있습니다');
  const bytes = new Uint8Array(1600000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) % 256;
  at0 = Date.now();
  const saved = await host.saveAudio(new Blob([bytes], { type: 'audio/webm;codecs=opus' }), { durationSec: 12 });
  const upMs = Date.now() - at0;
  ok('1.6MB 음성을 올린다: { audioId } (' + upMs + 'ms, 조각 ' + (await adminList('audio/' + saved.audioId + '/chunks')).length + '개)', saved && typeof saved.audioId === 'string' && Object.keys(saved).join() === 'audioId' && (await adminList('audio/' + saved.audioId + '/chunks')).length === 3);
  at0 = Date.now();
  const back = await mem.getAudio(saved.audioId), backBytes = new Uint8Array(await back.arrayBuffer());
  let same = backBytes.length === bytes.length; for (let i = 0; same && i < bytes.length; i += 997) if (backBytes[i] !== bytes[i]) same = false;
  ok('다른 기기에서 그대로 내려받는다 (' + (Date.now() - at0) + 'ms)', same && back.type === 'audio/webm;codecs=opus' && back.size === 1600000);
  ok('없는 음성', (await msg(mem.getAudio('nope'))) === '음성을 찾지 못했습니다' && (await msg(mem.getAudio(''))) === '음성이 없습니다');
  const big = await host.saveAudio(new Blob([new Uint8Array(5 * 1024 * 1024)], { type: 'audio/mp4' }), { durationSec: 300 });
  ok('5MB 음성도 올라간다 (조각 8개)', (await adminList('audio/' + big.audioId + '/chunks')).length === 8 && (await mem.getAudio(big.audioId)).size === 5 * 1024 * 1024);

  console.log('\n[기도 시간: 마치기]');
  ok('교인은 마치지 못한다', (await msg(mem.liveAction(sess.id, 'end'))) === '방장만 할 수 있습니다');
  at0 = Date.now(); live = await host.liveAction(sess.id, 'end');
  await until(() => got.some(x => x.l.status === 'ended'), 5000);
  const dEnd = (got.filter(x => x.l.status === 'ended')[0] || { at: 1e15 }).at - at0;
  ok('방장이 마치면 교인에게 전해진다 (' + dEnd + 'ms), 함께한 사람 2명', live.status === 'ended' && live.people === 2 && live.voiceOn === false && dEnd < 3000 && (await mem.getLive(sess.id)).people === 2, live);
  ok('마친 뒤에는 고치거나 다시 시작하지 못한다', (await msg(host.liveAction(sess.id, 'start'))) === '이미 마친 기도 시간입니다' && (await msg(host.saveSession(room.id, { id: sess.id, startAt: startAt.toISOString(), topics: [] }))) === '이미 마친 기도 시간은 고칠 수 없습니다' && (await host.liveAction(sess.id, 'end')).status === 'ended');
  mem._forget();
  await until(async () => (await mem.listMyRequests()).filter(x => x.id === q1.id)[0].targets[0].status === 'prayed', 5000);
  mine = await mem.listMyRequests();
  const tg = mine.filter(x => x.id === q1.id)[0].targets[0];
  ok('내 기도에 "2명이 함께 기도"가 전해진다 (prayed, people, prayedAt)', tg.status === 'prayed' && tg.people === 2 && !!tg.prayedAt && tg.sessionId === sess.id && mine.filter(x => x.id === q2.id)[0].targets[0].status === 'prayed', tg);
  await until(async () => (await mem.listSessions({ roomId: room.id })).length === 2, 5000);
  const list = await mem.listSessions({ roomId: room.id });
  const next = list.filter(s => s.status === 'scheduled')[0], done = list.filter(s => s.status === 'ended')[0];
  ok('반복 기도 시간: 방장 기기가 다음 회차를 만든다 (제목은 이어 가고 신청은 떼어 낸다)', list.length === 2 && done && done.id === sess.id && done.people === 2 && next && next.id !== sess.id && new Date(next.startAt).getTime() > new Date(sess.startAt).getTime()
    && new Date(next.startAt).getHours() === startAt.getHours() && next.topics.length === 2 && next.topics[0].title === '수술을 앞둔 성도와 가족' && next.topics[0].requestIds.length === 0 && next.topics[0].id !== sess.topics[0].id, list.map(s => [s.id, s.status, s.startAt]));
  ok('신청함에도 기도함으로 보인다', (host._forget(), (await host.listInbox(room.id)).filter(x => x.id === q1.id)[0].targets[0].status === 'prayed'));
  ok('마친 소식이 알림 목록에 있다', (await mem.listAlerts()).some(a => a.kind === 'session' && a.title === '새벽기도방 기도를 마쳤습니다' && a.body === '2명이 함께 기도했습니다'));
  stopLive();
  const single = await host.saveSession(room.id, { startAt: new Date(Date.now() + 86400000).toISOString(), repeatDays: [], topics: [{ title: '한 번만', requestIds: [] }] });
  ok('기도 시간 지우기는 방장만', (await until(async () => (await mem.listSessions({ roomId: room.id })).length === 3)) >= 0 && (await msg(mem.deleteSession(single.id))) === '방장만 할 수 있습니다' && (await host.deleteSession(single.id)) === true && (await until(async () => (await mem.listSessions({ roomId: room.id })).length === 2)) >= 0);

  console.log('\n[화면을 새로 열었을 때, 해제]');
  const M2 = device(M.data);
  ok('이 기기에 적어 둔 내 정보로 바로 시작한다', (await M2.S.init()).name === '교인 테스트');
  await mem.setName('교인 새이름');
  ok('이름을 바꾸면 방에 보이는 이름도 바뀐다', JSON.stringify(await adminGet('rooms/' + room.id + '/members/' + meM.id)).indexOf('교인 새이름') > 0);
  await host.setName('방장 새이름');
  ok('방장 이름을 바꾸면 방의 방장 이름도 바뀐다', (await until(async () => (await out.listRooms()).filter(r => r.id === room.id)[0].ownerName === '방장 새이름')) >= 0);
  ok('등록을 해제한다', (await mem.leaveRoom(room.id)) === true && (await until(async () => (await host.getRoom(room.id)).memberCount === 1)) >= 0 && (await mem.getRoom(room.id)).joined === false && (await mem.listSessions()).length === 0);
  ok('해제한 뒤에는 채팅을 못 본다', (await msg(mem.listChat(room.id))) === '이 방을 등록한 사람만 채팅할 수 있습니다');
  ok('해제해도 내 기도는 남는다 (마지막으로 본 상태)', (await mem.listMyRequests()).filter(x => x.id === q1.id)[0].targets[0].status === 'prayed');

  console.log('\n[설정값 읽기와 연결 확인]');
  const store = {}, cfgWin = { APP_CONFIG: { apiUrl: 'https://script.google.com/macros/s/abc/exec' }, LocalStore: { k: 'local' }, RemoteStore: { k: 'remote' }, FirebaseStore: { k: 'firebase', _test: H.test } };
  const storeSrc = fs.readFileSync(path.join(APP, 'js', 'store.js'), 'utf8');
  function runStore(win, data) { new Function('window', 'localStorage', 'location', 'fetch', storeSrc)(win, { getItem(k) { return k in data ? data[k] : null; }, setItem(k, v) { data[k] = String(v); }, removeItem(k) { delete data[k]; } }, { reload() { win.reloaded = (win.reloaded || 0) + 1; } }, fetch); return win; }
  runStore(cfgWin, store);
  const FC = cfgWin.FirebaseConfig;
  ok('파이어베이스 설정이 없고 주소가 있으면 예전 방식(remote)', cfgWin.STORE_KIND === 'remote' && cfgWin.Store.k === 'remote' && FC.value === null && cfgWin.APP_CONFIG.apiUrl.indexOf('script.google.com') > 0);
  const snippet = '// Your web app\'s Firebase configuration\nconst firebaseConfig = {\n  apiKey: "AIzaSyD-demo_KEY-1234567890abcdefghij",\n  authDomain: "hamkke-demo.firebaseapp.com",\n  projectId: "hamkke-demo",\n  storageBucket: "hamkke-demo.firebasestorage.app",\n  messagingSenderId: "123456789012",\n  appId: "1:123456789012:web:abcdef0123456789",\n  measurementId: "G-ABCDEF"\n};\n\n// Initialize Firebase\nconst app = initializeApp(firebaseConfig);';
  const parsed = FC.parse(snippet);
  ok('콘솔의 글을 통째로 붙여 넣어도 읽는다 (필요한 여섯 가지만)', parsed.apiKey === 'AIzaSyD-demo_KEY-1234567890abcdefghij' && parsed.projectId === 'hamkke-demo' && parsed.appId === '1:123456789012:web:abcdef0123456789' && parsed.authDomain === 'hamkke-demo.firebaseapp.com' && Object.keys(parsed).sort().join() === 'apiKey,appId,authDomain,messagingSenderId,projectId,storageBucket', parsed);
  ok('JSON 으로 넣어도 읽는다', FC.parse(JSON.stringify(parsed)).projectId === 'hamkke-demo' && FC.parse("{ apiKey: 'AIzaSyD-demo_KEY-1234567890abcdefghij', projectId: 'hamkke-demo', appId: '1:1:web:abc' }").appId === '1:1:web:abc');
  function bad(t) { try { FC.parse(t); return null; } catch (e) { return e.message; } }
  ok('모자란 글은 한국어로 거절', bad('') === '파이어베이스 설정값을 붙여 넣어 주세요' && /apiKey, projectId, appId/.test(bad('안녕하세요')) && /appId/.test(bad('{ apiKey: "AIzaSyD-demo_KEY-1234567890", projectId: "abc" }')) && /모양/.test(bad('{ apiKey: "x y", projectId: "hamkke-demo", appId: "1:1:web:abc" }')));
  const evil = FC.parse('const firebaseConfig = { apiKey: "AIzaSyD-demo_KEY-1234567890abcdefghij", projectId: "hamkke-demo", appId: "1:1:web:abc" }; window.hacked = 1; alert(1)');
  ok('붙여 넣은 글을 코드로 돌리지 않는다', evil.projectId === 'hamkke-demo' && cfgWin.hacked === undefined && global.hacked === undefined && !/eval\(|new Function/.test(storeSrc));
  ok('에뮬레이터 항목은 이 컴퓨터 주소일 때만 받는다', FC.parse(JSON.stringify(Object.assign({}, parsed, { emulator: { firestore: 'evil.example.com:8080', auth: 'http://evil.example.com:9099' } }))).emulator === undefined && FC.parse(JSON.stringify(Object.assign({}, parsed, { emulator: CONFIG.emulator }))).emulator.firestore === FS_HOST);
  FC.set(parsed);
  ok('set 은 이 기기에 적고 화면을 새로 연다', cfgWin.reloaded === 1 && JSON.parse(store['hamkke.c004.fb']).projectId === 'hamkke-demo');
  const w2 = runStore({ APP_CONFIG: { apiUrl: 'https://script.google.com/macros/s/abc/exec' }, LocalStore: { k: 'local' }, RemoteStore: { k: 'remote' }, FirebaseStore: { k: 'firebase' } }, store);
  ok('파이어베이스 설정이 있으면 그것을 먼저 쓴다 (firebase)', w2.STORE_KIND === 'firebase' && w2.Store.k === 'firebase' && w2.FirebaseConfig.fromDevice === true && w2.FirebaseConfig.value.projectId === 'hamkke-demo' && w2.APP_CONFIG.firebase.projectId === 'hamkke-demo' && w2.StoreConfig.url.indexOf('script.google.com') > 0);
  w2.FirebaseConfig.clear();
  const w3 = runStore({ APP_CONFIG: { firebase: parsed }, LocalStore: { k: 'local' }, FirebaseStore: { k: 'firebase' } }, {});
  const w4 = runStore({ APP_CONFIG: {}, LocalStore: { k: 'local' }, RemoteStore: { k: 'remote' }, FirebaseStore: { k: 'firebase' } }, {});
  ok('clear 로 지우면 돌아가고, config.js 의 설정도 쓰고, 둘 다 없으면 이 기기 안 저장', w2.reloaded === 1 && store['hamkke.c004.fb'] === undefined && w3.STORE_KIND === 'firebase' && w3.FirebaseConfig.fromDevice === false && w3.FirebaseConfig.builtIn.projectId === 'hamkke-demo' && w4.STORE_KIND === 'local' && w4.Store.k === 'local' && w4.APP_CONFIG.firebase === null);
  const tested = await FC.test(CONFIG).then(r => r, e => ({ ok: false, note: e.message }));
  ok('연결 확인: 익명 로그인, 읽기, 규칙을 본다', tested.ok === true && /demo-hamkke/.test(tested.note), tested);
  const wrong = await FC.test(Object.assign({}, CONFIG, { projectId: 'demo-nowhere', apiKey: 'demo-api-key-1111111111', emulator: { firestore: '127.0.0.1:1', auth: 'http://127.0.0.1:1' } })).then(r => r, e => ({ ok: false, note: e.message }));
  ok('닿지 못하면 한국어로 알려 준다', wrong.ok === false && /[가-힣]/.test(wrong.note), wrong);

  [H, M, O, M2].forEach(function (d) { d.S._stop(); });
  await Promise.all(firebase.apps.map(function (a) { return a.delete().catch(function () {}); }));
  console.log('\n저장소 시험: 통과 ' + pass + ' · 실패 ' + failed);
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
