/* app/js/store-remote.js (화면 쪽 어댑터)를 가짜 브라우저에 올리고, 가짜 fetch 로 Code.gs 의 doPost 까지 이어서 돌려 보는 시험.
   실행:  node backend/test/adapter-run.js
   실제 fetch, CORS, 구글의 주소 넘김(302)은 여기서 확인되지 않는다. */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const { createEnv } = require('./mock-gas.js');

let pass = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  통과  ' + name); }
  else { failed++; console.log('  실패  ' + name + (detail !== undefined ? '\n        → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}
const APP = path.join(__dirname, '..', '..', 'app');
const SRC = fs.readFileSync(path.join(APP, 'js', 'store-remote.js'), 'utf8');
const env = createEnv();
env.ctx.setup();
env.props.CHURCH_CODE = 'code-1234';

// 기기 하나 = localStorage 하나. 화면을 새로 여는 것 = 같은 localStorage 로 스크립트를 다시 올리는 것.
function device() { const data = {}; return { data, getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; }, setItem(k, v) { data[k] = String(v); }, removeItem(k) { delete data[k]; } }; }
const net = { calls: [], mode: 'ok' };
function fakeFetch(url, opt) {
  net.calls.push({ url, opt });
  if (net.mode === 'down') return Promise.reject(new TypeError('Failed to fetch'));
  if (net.mode === 'html') return Promise.resolve({ text() { return Promise.resolve('<html>Google 오류 페이지</html>'); } });
  if (net.mode === 'hang') return new Promise(function (res, rej) { opt.signal.addEventListener('abort', function () { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }); });
  const body = JSON.parse(opt.body);
  return Promise.resolve({ text() { return Promise.resolve(JSON.stringify(env.post(body.action, body.token, body.args))); } });
}
function open(storage, opts) {
  opts = opts || {};
  const win = { APP_CONFIG: { apiUrl: 'https://script.example/exec' }, localStorage: storage, fetch: fakeFetch, Blob, atob, btoa, Uint8Array, Promise, AbortController, console,
    setTimeout: opts.fastTimers ? function (fn) { return setTimeout(fn, 5); } : setTimeout, clearTimeout };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SRC, win, { filename: 'store-remote.js' });
  return win.RemoteStore;
}
function msg(p) { return p.then(function () { return null; }, function (e) { return e && typeof e.message === 'string' ? e.message : '(Error 가 아님)'; }); }

(async function () {
  console.log('\n[어댑터 모양]');
  const phone = device();
  let S = open(phone);
  const api = fs.readFileSync(path.join(APP, 'API.md'), 'utf8').split('## 메서드')[1].split('## 규칙')[0];
  const names = []; api.split('\n').forEach(function (l) { const m = /^(\w+)\(/.exec(l); if (m) names.push(m[1]); });
  ok('API.md 의 메서드 ' + names.length + '개가 모두 있다', names.length >= 30 && names.every(n => typeof S[n] === 'function'), names.filter(n => typeof S[n] !== 'function'));
  const local = fs.readFileSync(path.join(APP, 'js', 'store-local.js'), 'utf8'), localNames = [];
  local.replace(/def\('(\w+)'/g, function (_, n) { localNames.push(n); }); local.replace(/\bS\.(\w+) = function/g, function (_, n) { localNames.push(n); });
  const lacking = localNames.filter(n => typeof S[n] !== 'function');
  ok('LocalStore 에 있는 메서드 가운데 없는 것은 _reset, _clearPastor 뿐', lacking.sort().join(',') === '_clearPastor,_reset', lacking);

  console.log('\n[init, 토큰]');
  const me = await S.init();
  ok('init 이 이름 없는 User 를 돌려준다', me && me.id && me.name === '' && me.isPastor === false, me);
  ok('토큰과 내 정보를 localStorage 의 hamkke.c004.token, hamkke.c004.user 에 둔다', Object.keys(phone.data).sort().join() === 'hamkke.c004.token,hamkke.c004.user' && phone.data['hamkke.c004.token'].length === 64 && JSON.parse(phone.data['hamkke.c004.user']).id === me.id);
  const first = net.calls[0];
  ok('요청 모양: POST, text/plain, { action, token, args }', first.url === 'https://script.example/exec' && first.opt.method === 'POST' && first.opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && Object.keys(first.opt.headers).length === 1 && Object.keys(JSON.parse(first.opt.body)).sort().join() === 'action,args,token');
  const named = await S.setName('박 권사');
  ok('setName 이 User 를 돌려준다', named.id === me.id && named.name === '박 권사');
  ok('init 을 다시 부르면 지금의 사용자', (await S.init()).name === '박 권사');
  S = open(phone);
  ok('화면을 새로 열어도 같은 사람', (await S.init()).id === me.id && env.rows('Users').length === 1);
  const tablet = device(); let S2 = open(tablet);
  const both = await Promise.all([S2.listRooms(), S2.getChurch(), S2.listAlerts()]);
  ok('init 없이 여러 요청이 한꺼번에 나가도 사용자는 한 명만 생긴다', Array.isArray(both[0]) && env.rows('Users').length === 2 && !!tablet.data['hamkke.c004.token']);
  await S2.setName('김 집사');

  console.log('\n[한 바퀴]');
  const room = await S.createRoom({ name: '새벽기도방', intro: '', joinMode: 'code', discordUrl: '', acceptRequests: true });
  ok('실패는 Error(message) 로 reject 한다', (await msg(S2.joinRoom(room.id))) === '이 방은 초대 코드를 넣어야 등록할 수 있습니다' && (await msg(S2.listInbox(room.id))) === '방장만 할 수 있습니다');
  await S2.joinRoom(room.inviteCode);
  const q = await S2.createRequest({ kind: 'text', text: '기도 부탁드립니다', youtubeUrl: '', anonymous: true, roomIds: [room.id] });
  await S2.createRequest({ kind: 'youtube', text: '영상', youtubeUrl: 'https://youtu.be/x', anonymous: false, roomIds: [room.id] });
  ok('가린 이름은 방장에게 null', (await S.listInbox(room.id)).filter(x => x.id === q.id)[0].authorName === null);
  ok('_listRoomPosts, _removePost', (await S2._listRoomPosts(room.id)).length === 1 && (await S._removePost(room.id, (await S2._listRoomPosts(room.id))[0].id)) === true && (S2._forget(), (await S2._listRoomPosts(room.id)).length === 0));   // 다른 기기가 바꾼 것은 기억이 낡을 때까지(15초) 안 보이므로, 여기서는 기억을 버리고 읽는다
  const bytes = new Uint8Array(70000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) % 256;
  const saved = await S.saveAudio(new Blob([bytes], { type: 'audio/webm;codecs=opus' }), { durationSec: 12 });
  ok('saveAudio 가 { audioId } 를 돌려준다', saved && typeof saved.audioId === 'string' && Object.keys(saved).join() === 'audioId');
  const before = net.calls.length, mineBlob = await S.getAudio(saved.audioId);
  ok('방금 올린 음성은 다시 받지 않는다', net.calls.length === before && mineBlob.size === 70000);
  const theirs = await S2.getAudio(saved.audioId);
  const back = new Uint8Array(await theirs.arrayBuffer());
  ok('getAudio 가 Blob 을 돌려주고 내용과 종류가 같다', theirs instanceof Blob && theirs.type === 'audio/webm;codecs=opus' && back.length === 70000 && back.every((b, i) => b === bytes[i]));
  const twice = net.calls.length; await Promise.all([S2.getAudio(saved.audioId), S2.getAudio(saved.audioId)]);
  ok('한 번 받은 음성은 기억해 둔다', net.calls.length === twice);
  ok('종류가 비어 있는 파일은 이름에서 알아낸다', await (async function () { const f = new Blob([bytes.slice(0, 100)]); f.name = '낭독.mp3'; const r = await S.saveAudio(f, { durationSec: 3 }); return (await S2.getAudio(r.audioId)).type === 'audio/mpeg'; })());
  ok('빈 음성, 너무 큰 음성은 보내기 전에 거절', (await msg(S.saveAudio(new Blob([]), {}))) !== null && /10MB/.test(await msg(S.saveAudio({ size: 11 * 1024 * 1024, type: 'audio/webm' }, {}))));
  const sess = await S.saveSession(room.id, { startAt: '2026-11-30T05:30:00+09:00', repeatDays: [], alarmBeforeMin: 10, topics: [{ title: '제목', body: '내용', requestIds: [q.id], reading: { kind: 'record', audioId: saved.audioId, durationSec: 12 } }] });
  ok('listSessions 를 인자 없이 불러도 된다', (await S2.listSessions()).length === 1 && (await S2.listSessions({ roomId: room.id }))[0].id === sess.id);
  let live = await S.liveAction(sess.id, 'start'); await S2.heartbeat(sess.id); live = await S2.amen(sess.id);
  ok('진행: start → heartbeat → amen', live.status === 'live' && live.amen === 1 && live.people === 1 && typeof live.serverNow === 'number');
  await S.liveAction(sess.id, 'end');
  const t = (await S2.listMyRequests()).filter(x => x.id === q.id)[0].targets[0];
  ok("마치면 내 신청이 prayed", t.status === 'prayed' && t.people === 1);
  ok('setPastor: 틀리면 reject, 맞으면 User', (await msg(S2.setPastor('nope'))) === '교회 코드가 맞지 않습니다' && (await S.setPastor('code-1234')).isPastor === true);

  console.log('\n[읽은 것 기억해 두기]');
  S._forget();
  let n0 = net.calls.length;
  const r1 = await S.listRooms(), r2 = await S.listRooms();
  ok('같은 것을 다시 읽으면 서버에 묻지 않는다', net.calls.length === n0 + 1 && r1.length === r2.length);
  r1[0].name = '고친 이름';
  ok('돌려받은 것을 고쳐도 기억은 바뀌지 않는다', (await S.listRooms())[0].name !== '고친 이름');
  ok('인자가 다르면 따로 기억한다', (await S.listSessions({ roomId: room.id })) && (await S.listSessions({})) && net.calls.length === n0 + 3);
  n0 = net.calls.length;
  const up = await S.updateRoom(room.id, { intro: '새 소개' });
  const afterGet = await S.getRoom(room.id), sent1 = net.calls.length - n0;
  ok('방을 고친 답으로 그 방의 기억을 바로 채운다 (다시 묻지 않음)', up.intro === '새 소개' && afterGet.intro === '새 소개' && sent1 === 1, sent1);
  ok('쓰고 나면 얽힌 목록은 새로 받는다', (await S.listRooms()).filter(x => x.id === room.id)[0].intro === '새 소개' && net.calls.length === n0 + 2);
  n0 = net.calls.length; await S.listSessions({});
  ok('얽히지 않은 것은 그대로 기억한다', net.calls.length === n0);
  n0 = net.calls.length; await S.getLive(sess.id); await S.getLive(sess.id);
  ok('기도 시간 진행은 기억하지 않고 매번 묻는다', net.calls.length === n0 + 2);
  const S4 = open(phone); n0 = net.calls.length;
  const me4 = await S4.init();
  ok('앱을 다시 열면 지난번 내 정보로 바로 시작한다', me4.id === me.id && me4.name === JSON.parse(phone.data['hamkke.c004.user']).name);
  await S4.listRooms();
  ok('다시 연 뒤에도 서버가 같은 사람으로 본다', env.rows('Users').filter(u => u.id === me.id).length === 1 && (await S4.getRoom(room.id)).isOwner === true);

  console.log('\n[잘못되는 경우]');
  net.mode = 'down';
  await S.listRooms();
  ok('인터넷이 끊겨도 방금 읽은 것은 그대로 보여 준다', (await S.listRooms()).length === 1);
  S._forget();
  ok('인터넷이 끊기면 쉬운 말로 reject', (await msg(S.listRooms())) === '서버에 닿지 못했습니다. 인터넷 연결을 확인해 주세요');
  net.mode = 'html';
  ok('JSON 이 아닌 답(구글 오류 화면 등)도 쉬운 말로 reject', (await msg(S.listRooms())) === '서버의 답을 읽지 못했습니다. 잠시 뒤 다시 해 주세요');
  net.mode = 'hang';
  const quick = open(phone, { fastTimers: true });
  ok('답이 없으면 기다리다 그만둔다', (await msg(quick.listRooms())) === '서버가 답하지 않습니다. 잠시 뒤 다시 해 주세요');
  net.mode = 'ok';
  ok('연결이 돌아오면 다시 된다', (await S.listRooms()).length === 1);
  const lost = device(); lost.data['hamkke.c004.token'] = 'f'.repeat(64);
  const S3 = open(lost);
  const rooms3 = await S3.listRooms();
  ok('서버가 모르는 토큰이면 새로 등록하고 이어 간다', rooms3.length === 1 && rooms3[0].joined === false && lost.data['hamkke.c004.token'] !== 'f'.repeat(64) && env.rows('Users').length === 3);
  const noLs = open({ getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); }, removeItem() { throw new Error('막힘'); } });
  ok('localStorage 를 못 써도 화면이 열려 있는 동안은 된다', !!(await noLs.init()).id && (await noLs.setName('임시')).name === '임시');
  ok('가짜 서버에 예상하지 못한 오류가 없었다', env.errors.length === 0 && env.coercions.length === 0 && env.lock.nested === 0, env.errors.concat(env.coercions));

  console.log('\n결과: 통과 ' + pass + ' · 실패 ' + failed);
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
