/* 보안 규칙(firestore.rules) 시험. 에뮬레이터에서만 돈다. 실제 프로젝트는 건드리지 않는다.
   실행 (backend-firebase 폴더에서):  npm run test:rules
   이미 에뮬레이터를 켜 두었다면:      node test/rules-run.js
   실제 프로젝트의 콘솔에 규칙이 제대로 게시됐는지는 여기서 확인되지 않는다. */
'use strict';
const fs = require('fs'), path = require('path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const firebase = require('firebase/compat/app');
require('firebase/compat/firestore');
firebase.setLogLevel('silent');

const HOST = '127.0.0.1', PORT = Number(process.env.FIRESTORE_PORT || 8785), PROJECT = 'demo-hamkke';
const NOW = firebase.firestore.FieldValue.serverTimestamp;
let pass = 0, failed = 0;
function mark(name, good, detail) {
  if (good) { pass++; console.log('  통과  ' + name); }
  else { failed++; console.log('  실패  ' + name + (detail ? '\n        → ' + detail : '')); }
}
async function denied(name, p) { try { await assertFails(p); mark(name, true); } catch (e) { mark(name, false, '막혀야 하는데 됐습니다'); } }
async function allowed(name, p) { try { await assertSucceeds(p); mark(name, true); } catch (e) { mark(name, false, '되어야 하는데 막혔습니다: ' + (e && e.message ? String(e.message).split('\n')[0].slice(0, 300) : e)); } }

const ROOM = { name: '새벽기도방', intro: '', joinMode: 'code', acceptRequests: true, ownerId: 'host', ownerName: '방장', schedule: '', memberCount: 1, createdAt: '2026-11-30T05:00:00+09:00' };
const ASK = { kind: 'text', text: '기도 부탁드립니다', youtubeUrl: '', anonymous: true, authorName: null, status: 'received', sessionId: null, prayedAt: null, people: 0, removed: false, createdAt: '2026-11-30T06:00:00+09:00' };
const SESSION = { startAt: '2026-12-01T05:30:00+09:00', startMs: 1796070600000, repeatDays: [], alarmBeforeMin: 10, topics: [], status: 'scheduled', live: null, voice: { on: false, seen: null }, createdAt: '2026-11-30T05:00:00+09:00', postedAt: '' };

(async function () {
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: HOST, port: PORT, rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const as = uid => env.authenticatedContext(uid).firestore();
  const anon = env.unauthenticatedContext().firestore();
  const host = as('host'), mem = as('member'), out = as('outsider'), pastor = as('pastor');

  // 바탕 자료: 규칙을 끈 채로 넣는다 (콘솔에서 손으로 넣는 것과 같다)
  await env.withSecurityRulesDisabled(async function (ctx) {
    const db = ctx.firestore(), b = db.batch();
    b.set(db.doc('secret/church'), { code: 'church-code-7' });
    b.set(db.doc('rooms/r1'), Object.assign({}, ROOM, { memberCount: 2 }));
    b.set(db.doc('rooms/r1/private/info'), { inviteCode: 'ABC234', discordUrl: '' });
    b.set(db.doc('codes/ABC234'), { roomId: 'r1' });
    b.set(db.doc('rooms/r1/members/host'), { role: 'owner', name: '방장', joinedAt: 'x' });
    b.set(db.doc('rooms/r1/members/member'), { role: 'member', name: '교인', joinedAt: 'x', code: 'ABC234' });
    b.set(db.doc('rooms/open1'), Object.assign({}, ROOM, { name: '열린 방', joinMode: 'open' }));
    b.set(db.doc('rooms/open1/private/info'), { inviteCode: 'OPEN22', discordUrl: '' });
    b.set(db.doc('rooms/open1/members/host'), { role: 'owner', name: '방장', joinedAt: 'x' });
    b.set(db.doc('rooms/r1/inbox/q1'), ASK);
    b.set(db.doc('rooms/r1/posts/p1'), { kind: 'youtube', text: '', youtubeUrl: 'https://youtu.be/x', anonymous: false, authorName: '교인', createdAt: 'x' });
    b.set(db.doc('rooms/r1/notices/n1'), { title: '공지', body: '', pinned: false, notify: true, authorName: '방장', createdAt: 'x' });
    b.set(db.doc('rooms/r1/chat/c1'), { uid: 'host', userName: '방장', text: '안녕하세요', at: new Date() });
    b.set(db.doc('rooms/r1/sessions/s1'), SESSION);
    b.set(db.doc('rooms/r1/sessions/s1/rtcHost/m1'), { from: 'member', fromName: '교인', type: 'offer', tag: 't', data: 'sdp', at: new Date() });
    b.set(db.doc('rooms/r1/sessions/s1/rtcTo/member/msgs/m1'), { type: 'answer', tag: 't', data: 'sdp', at: new Date() });
    b.set(db.doc('users/member'), { name: '교인' });
    b.set(db.doc('users/member/requests/q1'), { text: '기도 부탁드립니다' });
    b.set(db.doc('pastors/pastor'), { code: 'church-code-7' });
    b.set(db.doc('gatherings/g1'), { name: '수요예배' });
    b.set(db.doc('sermons/sm1'), { title: '말씀' });
    b.set(db.doc('themes/year_2026'), { title: '주제' });
    b.set(db.doc('audio/a1'), { mimeType: 'audio/webm', durationSec: 1, size: 10, chunks: 1, ownerId: 'host', createdAt: 'x' });
    await b.commit();
  });

  console.log('\n[로그인 안 하면 아무것도 못 한다]');
  await denied('방 목록을 못 읽는다', anon.collection('rooms').get());
  await denied('교회 모임을 못 읽는다', anon.collection('gatherings').get());
  await denied('설교를 못 읽는다', anon.doc('sermons/sm1').get());
  await denied('초대 코드로 방을 못 찾는다', anon.doc('codes/ABC234').get());
  await denied('음성을 못 읽는다', anon.doc('audio/a1').get());
  await denied('사용자 문서를 못 만든다', anon.doc('users/x').set({ name: '아무개' }));
  await denied('방을 못 만든다', anon.doc('rooms/x').set(Object.assign({}, ROOM, { ownerId: 'x' })));

  console.log('\n[등록하지 않은 사람은 그 방의 속을 못 읽는다]');
  await allowed('방 겉(이름, 소개, 사람 수)은 로그인한 누구나 읽는다', out.doc('rooms/r1').get());
  await denied('초대 코드와 통화 주소(private)', out.doc('rooms/r1/private/info').get());
  await denied('신청함 문서 하나(inbox)', out.doc('rooms/r1/inbox/q1').get());
  await denied('신청함 목록(inbox)', out.collection('rooms/r1/inbox').get());
  await denied('공지(notices)', out.collection('rooms/r1/notices').get());
  await denied('채팅(chat)', out.collection('rooms/r1/chat').get());
  await denied('기도 시간(sessions)', out.doc('rooms/r1/sessions/s1').get());
  await denied('기도 시간 목록(sessions)', out.collection('rooms/r1/sessions').get());
  await denied('올라온 영상(posts)', out.collection('rooms/r1/posts').get());
  await denied('등록한 사람 목록(members)', out.collection('rooms/r1/members').get());
  await denied('지금 함께하는 사람(present)', out.collection('rooms/r1/sessions/s1/present').get());
  await denied('채팅을 못 쓴다', out.collection('rooms/r1/chat').add({ uid: 'outsider', userName: '밖', text: '안녕하세요', at: NOW() }));
  await denied('기도 신청을 못 넣는다', out.doc('rooms/r1/inbox/zz').set(ASK));
  await allowed('등록한 사람은 private 를 읽는다', mem.doc('rooms/r1/private/info').get());
  await allowed('등록한 사람은 공지를 읽는다', mem.collection('rooms/r1/notices').get());
  await allowed('등록한 사람은 채팅을 읽는다', mem.collection('rooms/r1/chat').get());
  await allowed('등록한 사람은 기도 시간을 읽는다', mem.collection('rooms/r1/sessions').get());
  await allowed('등록한 사람은 올라온 영상을 읽는다', mem.collection('rooms/r1/posts').get());

  console.log('\n[방장이 아닌 사람은 방, 기도 시간, 공지를 못 고치고 신청함 목록을 못 읽는다]');
  await denied('교인이 방 이름을 못 바꾼다', mem.doc('rooms/r1').update({ name: '내 방' }));
  await denied('교인이 방장을 자기로 못 바꾼다', mem.doc('rooms/r1').update({ ownerId: 'member' }));
  await denied('교인이 통화 주소를 못 바꾼다', mem.doc('rooms/r1/private/info').update({ discordUrl: 'https://example.com' }));
  await denied('교인이 기도 시간을 못 만든다', mem.doc('rooms/r1/sessions/s9').set(SESSION));
  await denied('교인이 기도 시간을 못 고친다(시작 못 함)', mem.doc('rooms/r1/sessions/s1').update({ status: 'live' }));
  await denied('교인이 기도 시간을 못 지운다', mem.doc('rooms/r1/sessions/s1').delete());
  await denied('교인이 공지를 못 쓴다', mem.doc('rooms/r1/notices/n9').set({ title: '가짜 공지', body: '' }));
  await denied('교인이 공지를 못 지운다', mem.doc('rooms/r1/notices/n1').delete());
  await denied('교인이 신청함 목록을 못 읽는다', mem.collection('rooms/r1/inbox').get());
  await denied('교인이 신청 상태를 못 바꾼다', mem.doc('rooms/r1/inbox/q1').update({ status: 'prayed' }));
  await denied('교인이 올라온 영상을 못 내린다', mem.doc('rooms/r1/posts/p1').delete());
  await allowed('교인은 자기가 아는 id 의 신청 하나는 읽는다(상태 보기)', mem.doc('rooms/r1/inbox/q1').get());
  await allowed('방장은 신청함 목록을 읽는다', host.collection('rooms/r1/inbox').get());
  await allowed('방장은 신청 상태를 바꾼다', host.doc('rooms/r1/inbox/q1').update({ status: 'included', sessionId: 'r1_s1' }));
  await denied('방장도 신청의 글은 못 바꾼다', host.doc('rooms/r1/inbox/q1').update({ text: '바꾼 글' }));
  await denied('방장도 신청에 작성자 이름을 써넣지 못한다', host.doc('rooms/r1/inbox/q1').update({ authorName: '교인' }));
  await allowed('방장은 방을 고친다', host.doc('rooms/r1').update({ intro: '함께 기도합니다' }));
  await denied('방장도 사람 수를 마음대로 못 바꾼다', host.doc('rooms/r1').update({ memberCount: 99 }));
  await denied('방장도 방장을 남에게 못 넘긴다', host.doc('rooms/r1').update({ ownerId: 'member' }));
  await allowed('방장은 기도 시간을 만든다', host.doc('rooms/r1/sessions/s2').set(SESSION));
  await allowed('방장은 기도 시간을 시작한다', host.doc('rooms/r1/sessions/s1').update({ status: 'live', live: { index: 0, startedAt: 1, pausedAt: null, durations: [8], beganAt: 1, endedAt: null, people: 0, amen: 0 } }));
  await allowed('방장은 공지를 쓴다', host.doc('rooms/r1/notices/n2').set({ title: '새 공지', body: '내용', pinned: false, notify: true, authorName: '방장', createdAt: 'x' }));
  await denied('다른 방의 방장은 이 방의 기도 시간을 못 고친다', out.doc('rooms/r1/sessions/s1').update({ status: 'ended' }));

  console.log('\n[등록: 초대 코드]');
  function join(db, uid, roomId, extra, noCount) {
    const b = db.batch();
    b.set(db.doc('rooms/' + roomId + '/members/' + uid), Object.assign({ role: 'member', name: '새 사람', joinedAt: 'x' }, extra || {}));
    if (!noCount) b.update(db.doc('rooms/' + roomId), { memberCount: firebase.firestore.FieldValue.increment(1) });
    return b.commit();
  }
  await denied('틀린 초대 코드로는 등록하지 못한다', join(as('u1'), 'u1', 'r1', { code: 'WRONG1' }));
  await denied('코드 방을 코드 없이 등록하지 못한다', join(as('u1'), 'u1', 'r1'));
  await denied('코드가 맞아도 남의 uid 로는 등록하지 못한다', join(as('u1'), 'u2', 'r1', { code: 'ABC234' }));
  await denied('코드가 맞아도 방장 자리로는 등록하지 못한다', join(as('u1'), 'u1', 'r1', { code: 'ABC234', role: 'owner' }));
  await denied('사람 수를 올리지 않고는 등록하지 못한다', join(as('u1'), 'u1', 'r1', { code: 'ABC234' }, true));
  await denied('등록하지 않고 사람 수만 올리지 못한다', as('u1').doc('rooms/r1').update({ memberCount: firebase.firestore.FieldValue.increment(1) }));
  await allowed('맞는 초대 코드로 등록한다', join(as('u1'), 'u1', 'r1', { code: 'ABC234' }));
  await denied('이미 등록한 사람이 사람 수를 또 올리지 못한다', as('u1').doc('rooms/r1').update({ memberCount: firebase.firestore.FieldValue.increment(1) }));
  await allowed('"누구나" 방은 코드 없이 등록한다', join(as('u1'), 'u1', 'open1'));
  await allowed('초대 코드를 정확히 알면 방을 찾는다', out.doc('codes/ABC234').get());
  await denied('초대 코드 목록은 아무도 못 읽는다', host.collection('codes').get());
  await denied('남의 초대 코드를 다른 방으로 못 돌린다', out.doc('codes/ABC234').set({ roomId: 'open1' }));
  {
    const db = as('u1'), b = db.batch();
    b.delete(db.doc('rooms/r1/members/u1'));
    b.update(db.doc('rooms/r1'), { memberCount: firebase.firestore.FieldValue.increment(-1) });
    await allowed('등록을 해제한다(사람 수 하나 내림)', b.commit());
    await denied('해제하지 않고 사람 수만 내리지 못한다', as('u1').doc('rooms/open1').update({ memberCount: firebase.firestore.FieldValue.increment(-1) }));
    await denied('남의 등록을 지우지 못한다', as('u1').doc('rooms/r1/members/member').delete());
  }
  {
    const db = as('maker'), b = db.batch();
    b.set(db.doc('rooms/new1'), Object.assign({}, ROOM, { ownerId: 'maker', ownerName: '만든이', name: '새 방' }));
    b.set(db.doc('rooms/new1/private/info'), { inviteCode: 'NEW234', discordUrl: '' });
    b.set(db.doc('codes/NEW234'), { roomId: 'new1' });
    b.set(db.doc('rooms/new1/members/maker'), { role: 'owner', name: '만든이', joinedAt: 'x' });
    b.set(db.doc('users/maker/rooms/new1'), { alarmOn: true, alarmBeforeMin: 10, joinedAt: 'x' });
    await allowed('방 만들기(방, 초대 코드, 방장 등록을 한 묶음으로)', b.commit());
    await denied('남을 방장으로 한 방은 못 만든다', as('maker').doc('rooms/new2').set(Object.assign({}, ROOM, { ownerId: 'host' })));
    await denied('이미 있는 방의 초대 코드 문서를 새로 못 만든다(남의 방)', as('maker').doc('codes/ZZZ234').set({ roomId: 'r1' }));
  }

  console.log('\n[남의 uid 로 채팅이나 신호를 쓰지 못한다]');
  await allowed('자기 uid 로 채팅을 쓴다', mem.collection('rooms/r1/chat').add({ uid: 'member', userName: '교인', text: '아멘', at: NOW() }));
  await denied('남의 uid 로 채팅을 못 쓴다', mem.collection('rooms/r1/chat').add({ uid: 'host', userName: '방장', text: '가짜', at: NOW() }));
  await denied('200자가 넘는 채팅은 못 쓴다', mem.collection('rooms/r1/chat').add({ uid: 'member', userName: '교인', text: 'ㄱ'.repeat(201), at: NOW() }));
  await denied('시각을 지어내어 채팅을 못 쓴다', mem.collection('rooms/r1/chat').add({ uid: 'member', userName: '교인', text: '옛 글', at: new Date(2020, 0, 1) }));
  await denied('남의 채팅을 못 고친다', mem.doc('rooms/r1/chat/c1').update({ text: '바꿈' }));
  await allowed('자기 uid 로 방장에게 신호를 보낸다', mem.collection('rooms/r1/sessions/s1/rtcHost').add({ from: 'member', fromName: '교인', type: 'offer', tag: 'a', data: 'sdp', at: NOW() }));
  await denied('남의 uid 로 신호를 못 보낸다', mem.collection('rooms/r1/sessions/s1/rtcHost').add({ from: 'host', fromName: '방장', type: 'offer', tag: 'a', data: 'sdp', at: NOW() }));
  await denied('교인은 방장 앞으로 온 신호를 못 읽는다', mem.collection('rooms/r1/sessions/s1/rtcHost').get());
  await denied('교인은 방장인 척 다른 교인에게 신호를 못 보낸다', mem.collection('rooms/r1/sessions/s1/rtcTo/u1/msgs').add({ type: 'answer', tag: 'a', data: 'sdp', at: NOW() }));
  await denied('남 앞으로 온 신호를 못 읽는다', out.collection('rooms/r1/sessions/s1/rtcTo/member/msgs').get());
  await allowed('방장은 교인에게 신호를 보낸다', host.collection('rooms/r1/sessions/s1/rtcTo/member/msgs').add({ type: 'answer', tag: 'a', data: 'sdp', at: NOW() }));
  await allowed('그 교인은 자기 앞으로 온 신호를 읽는다', mem.collection('rooms/r1/sessions/s1/rtcTo/member/msgs').get());
  await allowed('방장은 자기 앞으로 온 신호를 읽는다', host.collection('rooms/r1/sessions/s1/rtcHost').get());
  await allowed('함께하는 표시는 자기 것만 쓴다', mem.doc('rooms/r1/sessions/s1/present/member').set({ at: NOW() }));
  await denied('남의 함께하는 표시를 못 쓴다', mem.doc('rooms/r1/sessions/s1/present/host').set({ at: NOW() }));

  console.log('\n[교회 코드와 목사님]');
  await denied('교회 코드가 틀리면 목사님이 못 된다', mem.doc('pastors/member').set({ code: 'wrong' }));
  await denied('교회 코드 없이는 목사님이 못 된다', mem.doc('pastors/member').set({ at: 'x' }));
  await denied('남을 목사님으로 못 만든다', mem.doc('pastors/outsider').set({ code: 'church-code-7' }));
  await allowed('교회 코드가 맞으면 목사님이 된다', as('newpastor').doc('pastors/newpastor').set({ code: 'church-code-7' }));
  await denied('남의 목사님 문서(코드가 적혀 있다)를 못 읽는다', mem.doc('pastors/pastor').get());
  await denied('목사님 목록을 못 읽는다', pastor.collection('pastors').get());
  await denied('목사님이 아니면 설교를 못 쓴다', mem.doc('sermons/x').set({ title: '가짜 설교' }));
  await denied('목사님이 아니면 설교를 못 지운다', host.doc('sermons/sm1').delete());
  await denied('목사님이 아니면 교회 기도 주제를 못 쓴다', mem.doc('themes/week_2026-11-30').set({ title: '가짜 주제' }));
  await denied('목사님이 아니면 교회 모임을 못 쓴다', host.doc('gatherings/g1').update({ name: '바꿈' }));
  await allowed('목사님은 설교를 쓴다', pastor.doc('sermons/sm2').set({ title: '감사' }));
  await allowed('목사님은 교회 기도 주제를 쓴다', pastor.doc('themes/week_2026-11-30').set({ title: '회복' }));
  await allowed('목사님은 교회 모임을 고친다', pastor.doc('gatherings/g1').update({ name: '수요 저녁 예배' }));
  await allowed('로그인한 누구나 설교, 주제, 모임을 읽는다', Promise.all([out.collection('sermons').get(), out.collection('themes').get(), out.collection('gatherings').get()]));

  console.log('\n[secret 은 아무도 읽고 쓰지 못한다]');
  await denied('교인이 교회 코드를 못 읽는다', mem.doc('secret/church').get());
  await denied('방장이 교회 코드를 못 읽는다', host.doc('secret/church').get());
  await denied('목사님도 교회 코드를 못 읽는다', pastor.doc('secret/church').get());
  await denied('secret 목록을 못 읽는다', pastor.collection('secret').get());
  await denied('교회 코드를 못 바꾼다', pastor.doc('secret/church').set({ code: '0000' }));

  console.log('\n[이름을 가린 신청에는 작성자를 알 수 있는 값이 없다]');
  await denied('신청에 작성자 uid 를 담지 못한다', mem.doc('rooms/r1/inbox/q2').set(Object.assign({}, ASK, { uid: 'member' })));
  await denied('신청에 authorId 를 담지 못한다', mem.doc('rooms/r1/inbox/q2').set(Object.assign({}, ASK, { authorId: 'member' })));
  await denied('가린 신청에 이름을 담지 못한다', mem.doc('rooms/r1/inbox/q2').set(Object.assign({}, ASK, { authorName: '교인' })));
  await denied('처음부터 "기도함"으로 넣지 못한다', mem.doc('rooms/r1/inbox/q2').set(Object.assign({}, ASK, { status: 'prayed', people: 100 })));
  await allowed('가린 신청을 넣는다', mem.doc('rooms/r1/inbox/q2').set(ASK));
  await allowed('이름을 밝힌 신청을 넣는다', mem.doc('rooms/r1/inbox/q3').set(Object.assign({}, ASK, { anonymous: false, authorName: '교인' })));
  {
    const snap = await host.doc('rooms/r1/inbox/q2').get(), d = snap.data(), keys = Object.keys(d).sort();
    const leak = JSON.stringify(d).indexOf('member') >= 0 || JSON.stringify(d).indexOf('교인') >= 0 || keys.indexOf('uid') >= 0 || keys.indexOf('authorId') >= 0;
    mark('방장이 그 문서를 직접 열어도 작성자를 알 수 있는 값이 없다', !leak && d.authorName === null, JSON.stringify(d));
    mark('신청 문서의 칸은 정해진 11개뿐이다', keys.join() === 'anonymous,authorName,createdAt,kind,people,prayedAt,removed,sessionId,status,text,youtubeUrl', keys.join());
  }
  await denied('남이 넣은 신청을 덮어쓰지 못한다', as('u1').doc('rooms/open1/inbox/q1').set(ASK).then(function () { return mem.doc('rooms/r1/inbox/q2').set(Object.assign({}, ASK, { text: '덮어씀' })); }));
  await denied('가린 유튜브 글에도 이름을 담지 못한다', mem.doc('rooms/r1/posts/p2').set({ kind: 'youtube', text: '', youtubeUrl: 'https://youtu.be/x', anonymous: true, authorName: '교인', createdAt: 'x' }));

  console.log('\n[남의 사용자 문서를 못 읽는다]');
  await denied('남의 users 문서', host.doc('users/member').get());
  await denied('남이 등록한 방 목록', host.collection('users/member/rooms').get());
  await denied('남이 부탁한 기도 목록(누가 썼는지 알 수 있는 곳)', host.collection('users/member/requests').get());
  await denied('남이 부탁한 기도 하나', host.doc('users/member/requests/q1').get());
  await denied('사용자 목록', host.collection('users').get());
  await denied('남의 이름을 못 바꾼다', host.doc('users/member').set({ name: '바꿈' }));
  await allowed('자기 users 문서는 읽고 쓴다', mem.doc('users/member').set({ name: '교인' }, { merge: true }).then(function () { return mem.doc('users/member').get(); }));
  await allowed('자기가 부탁한 기도 목록은 읽는다', mem.collection('users/member/requests').get());

  console.log('\n[음성]');
  const AUDIO = { mimeType: 'audio/webm', durationSec: 3, size: 1000, chunks: 1, ownerId: 'member', createdAt: 'x' };
  await allowed('자기 이름으로 음성 머리 문서를 만든다', mem.doc('audio/a2').set(AUDIO));
  await denied('남의 이름으로는 못 만든다', mem.doc('audio/a3').set(Object.assign({}, AUDIO, { ownerId: 'host' })));
  await denied('5MB 가 넘는 음성은 못 만든다', mem.doc('audio/a3').set(Object.assign({}, AUDIO, { size: 5242881 })));
  await allowed('자기 음성에 조각을 넣는다', mem.doc('audio/a2/chunks/0').set({ data: firebase.firestore.Blob.fromUint8Array(new Uint8Array(1000)) }));
  await denied('남의 음성에 조각을 못 넣는다', mem.doc('audio/a1/chunks/0').set({ data: firebase.firestore.Blob.fromUint8Array(new Uint8Array(10)) }));
  await denied('조각 하나가 너무 크면 못 넣는다', mem.doc('audio/a2/chunks/1').set({ data: firebase.firestore.Blob.fromUint8Array(new Uint8Array(720001)) }));
  await denied('아홉 번째 조각은 못 넣는다', mem.doc('audio/a2/chunks/8').set({ data: firebase.firestore.Blob.fromUint8Array(new Uint8Array(10)) }));
  await allowed('로그인한 누구나 음성을 읽는다', out.doc('audio/a2/chunks/0').get());
  await denied('남의 음성을 못 지운다', out.doc('audio/a2').delete());

  await env.cleanup();
  console.log('\n규칙 시험: 통과 ' + pass + ' · 실패 ' + failed);
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
