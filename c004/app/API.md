# 함께 기도해요 — 데이터 약속 (Store)

화면 코드는 `window.Store` 하나만 부른다. 구현은 셋이다.

| 구현 | 파일 | 언제 |
|---|---|---|
| FirebaseStore | `js/store-firebase.js` | 파이어베이스 설정이 있을 때. Firestore + 익명 로그인. 규칙은 `backend-firebase/firestore.rules` |
| RemoteStore | `js/store-remote.js` | 파이어베이스 설정이 없고 연결 주소가 있을 때(예전 방식). 구글 앱스 스크립트 웹앱(`backend/Code.gs`)을 부른다 |
| LocalStore | `js/store-local.js` | 둘 다 없을 때. 브라우저 안(localStorage + IndexedDB)에만 저장. 예시 데이터로 시작. **동작의 기준이 되는 참고 구현** |

`js/config.js` 가 `window.APP_CONFIG = { firebase: null, apiUrl: '', churchName: '...' }` 를 정의하고, `js/store.js` 가 위 순서로 하나를 골라 `window.Store` 에 넣는다. `window.STORE_KIND` 는 `'firebase' | 'remote' | 'local'`.

파이어베이스 설정은 이 기기의 설정 화면에서 넣은 것(localStorage `hamkke.c004.fb`)을 먼저 쓰고, 없으면 `APP_CONFIG.firebase` 를 쓴다. 설정 화면은 `window.FirebaseConfig` 를 쓴다.

```
FirebaseConfig.value        지금 쓰는 설정 { apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId } (없으면 null)
FirebaseConfig.fromDevice   true 면 이 기기의 설정에서 넣은 것
FirebaseConfig.builtIn      config.js 에 들어 있던 것 (없으면 null)
FirebaseConfig.parse(text)  → 설정 객체. 콘솔의 `const firebaseConfig = { … };` 글이나 JSON 을 읽는다. 못 읽으면 throw(한국어). 글을 코드로 돌리지 않는다
FirebaseConfig.test(cfg)    → Promise<{ok, note}>   익명 로그인, 자료 읽기, 규칙을 차례로 확인. 안 되면 무엇을 고칠지 적힌 Error 로 reject
FirebaseConfig.set(cfg)     설정을 이 기기에 적어 두고 화면을 새로 연다 (모양이 틀리면 throw)
FirebaseConfig.clear()      이 기기에 적어 둔 설정을 지우고 화면을 새로 연다
```
설정에 `emulator: { firestore: '127.0.0.1:8785', auth: 'http://127.0.0.1:9185' }` 가 있으면 이 컴퓨터의 에뮬레이터에 붙는다(시험용. 이 컴퓨터 주소일 때만 받는다).

구글 시트 연결 주소는 이 기기의 설정 화면에서 넣은 것(localStorage `hamkke.c004.api`)을 먼저 쓰고, 없으면 `APP_CONFIG.apiUrl` 을 쓴다. 설정 화면은 `window.StoreConfig` 를 쓴다.

```
StoreConfig.url          지금 쓰는 주소 ('' 이면 이 기기 안에만 저장)
StoreConfig.fromDevice   true 면 이 기기의 설정에서 넣은 주소
StoreConfig.builtIn      config.js 에 들어 있던 주소
StoreConfig.valid(u)     → boolean          주소 모양이 맞는가
StoreConfig.test(u)      → Promise<{ok, note, ready}>   그 주소가 함께 기도해요 창구인지 물어본다. ready=false 면 setup 전
StoreConfig.set(u)       주소를 이 기기에 적어 두고 화면을 새로 연다 (모양이 틀리면 throw)
StoreConfig.clear()      이 기기에 적어 둔 주소를 지우고 화면을 새로 연다
```
세 구현은 아래 메서드를 **같은 이름, 같은 모양**으로 제공한다. 모두 Promise 를 돌려준다. 실패는 `Error(message)` 로 reject 하고 message 는 사용자에게 그대로 보여 줄 수 있는 한국어 문장이다.

시각은 ISO 문자열(`2026-11-30T05:30:00+09:00`) 또는 ms 숫자(라이브 상태). 요일은 0=일 … 6=토.

## 자료 모양

```
User      { id, name, isPastor }
Room      { id, name, intro, joinMode:'code'|'open', inviteCode, discordUrl, acceptRequests,
            ownerId, ownerName, memberCount, schedule,            // schedule: 표시용 글 ("매일 05:30")
            joined, isOwner, alarm:{ on, beforeMin } }            // joined/isOwner/alarm 은 나 기준
Notice    { id, roomId, title, body, pinned, createdAt, authorName }
Request   { id, kind:'text'|'youtube', text, youtubeUrl, anonymous, authorId,
            authorName,                                           // 가린 신청은 본인에게만 이름, 남에게는 null
            createdAt,
            targets:[{ roomId, roomName, status:'received'|'included'|'prayed'|'posted',
                       sessionId, prayedAt, people }] }           // posted = 유튜브라 바로 올라감
Reading   { kind:'record'|'tts', audioId, durationSec }           // 없으면 null
Topic     { id, title, body, order, requestIds:[], reading }
Theme     { id, unit:'year'|'month'|'week', periodKey, title, body, reading,
            state:'now'|'upcoming'|'past' }                       // periodKey: '2026' | '2026-12' | '2026-11-30'(그 주 월요일)
Session   { id, roomId, roomName, startAt, repeatDays:[], alarmBeforeMin,
            status:'scheduled'|'live'|'ended',
            themes:[Theme],                                       // startAt 에 '지금'인 교회 주제. 연간→월간→주간 순
            topics:[Topic], people, amen }
Gathering { id, type, name, days:[], time:'HH:MM', alarmBeforeMin, on }   // type: 'daily'|'wed'|'fri'|'sun'|그 밖의 글
Sermon    { id, type, title, scripture, text, audioId, durationSec, youtubeUrl, date, authorName }
LiveState { serverNow, status, startedAt, pausedAt, index, people, amen, voiceOn, videoOn }
            // index: 재생 목록(themes 다음 topics)에서 지금 읽는 자리. startedAt: 그 자리를 읽기 시작한 ms
            // voiceOn: 방장이 지금 자기 목소리를 보내고 있는가 (아래 "방장 음성")
            // videoOn: 방장이 영상도 함께 보내고 있는가. voiceOn 이 false 면 false. RemoteStore(구글 시트)에는 없다 → 화면은 undefined 를 false 로 본다
RtcMsg    { seq, from, fromName, type:'offer'|'answer'|'bye', tag, data }      // from: 사용자 id 또는 'host'
Alert     { id, kind:'session'|'topic'|'notice'|'sermon', title, body, at, roomId, sessionId, sermonId }
ChatMsg   { id, roomId, userName, text, createdAt, mine }      // mine: 내가 쓴 글인가
```

## 메서드

```
// 나
init()                               → User            앱 시작 때 한 번. 저장된 사용자가 없으면 이름 없는 User
setName(name)                        → User
setPastor(code)                      → User            교회 코드가 맞으면 isPastor=true, 틀리면 reject

// 기도방
listRooms()                          → [Room]          모든 방 (joined 로 내 방 구분)
getRoom(roomId)                      → Room
createRoom({name,intro,joinMode,discordUrl,acceptRequests}) → Room   만든 사람이 방장
updateRoom(roomId, 일부)              → Room            방장만
joinRoom(codeOrRoomId)               → Room
leaveRoom(roomId)                    → true
setRoomAlarm(roomId, {on,beforeMin}) → Room

// 공지 (방장만 쓰기)
listNotices(roomId)                  → [Notice]        고정된 것이 맨 앞, 그다음 최신순
saveNotice(roomId, {id?,title,body,pinned,notify}) → Notice    pinned 는 방마다 하나만
deleteNotice(noticeId)               → true

// 기도 신청
createRequest({kind,text,youtubeUrl,anonymous,roomIds}) → Request
listMyRequests()                     → [Request]       최신순
listInbox(roomId)                    → [Request]       방장만. 그 방으로 온 신청

// 기도 시간 (방장만 쓰기)
listSessions({roomId?,from?,to?})    → [Session]       roomId 가 없으면 내가 등록한 방 전체. startAt 순
getSession(sessionId)                → Session
saveSession(roomId, {id?,startAt,repeatDays,alarmBeforeMin,
                     topics:[{id?,title,body,requestIds,reading}]}) → Session
                                     // topics 에 담긴 requestIds 의 그 방 target 은 'included' 가 된다
deleteSession(sessionId)             → true

// 음성
saveAudio(blob, {durationSec})       → { audioId }
getAudio(audioId)                    → Blob

// 기도 시간 진행
getLive(sessionId)                   → LiveState
liveAction(sessionId, 'start'|'pause'|'resume'|'next'|'prev'|'end') → LiveState   방장만
                                     // 'end' 는 status 를 ended 로, 담긴 신청의 target 을 'prayed'(+people, prayedAt) 로
amen(sessionId)                      → LiveState
heartbeat(sessionId)                 → LiveState       참여 인원 집계용. 화면이 열려 있는 동안 주기적으로

// 채팅 (방마다 하나. 그 방을 등록한 사람만 읽고 쓴다)
listChat(roomId, {after?})           → [ChatMsg]       오래된 것부터. after(ChatMsg.id)가 있으면 그 뒤의 글만, 없으면 최근 50개
                                     // after 의 글이 이미 밀려나 찾지 못하면 최근 50개를 준다. 화면은 id 로 겹친 글을 거른다
sendChat(roomId, text)               → ChatMsg         1~200자

// 방장 음성 (WebRTC 연결 신호. 화면은 js/rtc.js 의 Rtc 를 쓰고, 이 둘을 직접 부르지 않는다)
rtcSend(sessionId, {type, to?, tag?, data?, video?}) → { voiceOn }
                                     // 'on' | 'off'            방장만. 진행 중인 기도 시간에서만 켤 수 있다. 'on' 의 video:true 는 영상도 보낸다는 표시(LiveState.videoOn)
                                     // 'offer' (to:'host')     교인이 방장에게. 방장이 보내는 중이 아니면 거절(code 'voice-off')
                                     // 'answer' (to: 사용자 id) 방장이 그 교인에게
                                     // 'bye'                   듣기를 그만둘 때(교인 → 방장), 연결을 끊을 때(방장 → 교인)
rtcPoll(sessionId, {after?, as?})    → { voiceOn, msgs:[RtcMsg] }     내 앞으로 온 신호 중 seq > after 인 것. 방장은 as:'host'

// 교회 전체 (목사님만 쓰기, 읽기는 모두)
getChurch()                          → { gatherings:[Gathering], themes:[Theme], sermons:[Sermon] }
saveGathering({id?,...})             → Gathering
saveSermon({id?,type,title,scripture,text,audioId,durationSec,youtubeUrl,date}) → Sermon
deleteSermon(sermonId)               → true
saveTheme({id?,unit,periodKey,title,body,reading}) → Theme     같은 unit+periodKey 는 하나만 (있으면 덮어씀)
deleteTheme(themeId)                 → true

// 알림 목록 (화면의 "알림" 탭)
listAlerts()                         → [Alert]         최신순. 내 방의 기도 시간·공지, 교회 설교

// 바로 받기 (없어도 되는 메서드. FirebaseStore 에만 있다. 화면은 있으면 쓰고, 없으면 지금처럼 몇 초마다 묻는다)
watchLive(sessionId, cb)             → 멈추는 함수     기도 시간의 상태가 바뀌는 대로 cb(LiveState). heartbeat 는 따로 계속 부른다(함께하는 사람 알리기)
watchChat(roomId, cb)                → 멈추는 함수     새 글이 오는 대로 cb([ChatMsg]). 처음에는 받아 둔 최근 글을 한 번 준다. 화면은 id 로 겹친 글을 거른다
```

## 규칙

- 권한은 구현이 검사한다. 화면은 버튼을 숨기기만 한다.
- `Session.themes` 는 저장하지 않고 읽을 때 계산한다: `startAt` 날짜가 속한 연·월·주(월요일 시작)의 Theme 를 연간→월간→주간 순으로.
- 재생 목록 = `themes` 다음 `topics(order 순)`. `reading` 이 없는 항목은 글만 보여 주고, `durationSec` 대신 `min(60, max(8, ceil((title 글자 수 + body 글자 수) * 0.2)))` 초 동안 머문다 (음성 안내가 읽을 시간).
- 같이 듣기: 화면은 `getLive` 의 `serverNow` 와 자기 시계의 차이를 구해 두고, `startedAt` 기준으로 재생 위치를 맞춘다. `status==='live'` 이고 `pausedAt` 이 없을 때만 재생한다.
- LocalStore 는 기기 하나에서 도는 것이라 `people` 은 예시 값을 쓴다.
- 방장 음성: 소리는 브라우저끼리 직접 흐르고(WebRTC), 저장소는 연결 신호만 3분쯤 맡아 둔다. 방장 쪽 `rtcPoll` 이 20초 넘게 끊기면 `voiceOn` 은 false 가 된다. LocalStore 에서는 쓸 수 없다(`rtcSend` 가 거절).
- 채팅: `Store.watchChat` 이 있으면 새 글을 바로 받는다. 없으면 화면이 채팅 창을 연 동안 `listChat(roomId, {after: 마지막 id})` 를 몇 초마다 불러 새 글을 받는다. 구글 시트 쪽은 방마다 최근 200개만 남긴다.
- 화면이 남의 변화를 알게 되는 길: 저장소가 `window` 에 `store:fresh`(읽어 둔 자료가 달라짐) 와 `store:user`(내 정보가 달라짐) 사건을 보낸다. `js/app.js` 가 받아, 읽기만 하는 화면을 조용히 고쳐 그린다.

## FirebaseStore 에서 다른 점

- 사용자 id 는 익명 로그인의 uid. 기도 시간 id 와 공지 id 는 `방id_문서id` (기도 시간과 공지가 방 아래에 놓이므로).
- 서버가 없어서 진행 자리(`index`)는 `startedAt`, 항목별 머무는 시간, 지금 시각으로 **기기에서 계산**한다(`backend/Code.gs` 의 `normLive_` 와 같은 식). `serverNow` 는 앱을 열 때 재어 둔 "서버 시각 − 기기 시각"으로 어림한 값이다.
- 시각 글(ISO)과 주간·월간 기간은 이 기기의 시간대로 계산한다(LocalStore 와 같다).
- `people`: 기도 시간에 들어와 있는 사람이 25초마다 적는 표시 가운데 45초 안의 것을 센다. 15초마다 다시 세므로 남이 들어오고 나간 것이 최대 15초(나간 것은 1분쯤) 늦게 보인다. 마친 뒤의 값은 방장 기기가 마칠 때 센 수.
- `voiceOn`: 방장 쪽 `rtcPoll` 이 **25초** 넘게 끊기면 false (구글 시트 쪽은 20초).
- `Request.authorId`: 신청함(`listInbox`)과 올라온 영상(`_listRoomPosts`)에서는 가리지 않은 신청도 `null` 이다. 방의 문서에 작성자 id 를 아예 적지 않기 때문이다. 이름(`authorName`)은 가리지 않은 신청에만 있다.
- `saveAudio`: 음성 하나 5MB 까지(구글 시트 쪽은 10MB). Firestore 문서에 700KB 씩 조각내어 담는다.
- `setPastor`: 틀린 횟수를 세지 못한다("여러 번 틀렸습니다"가 없다). 교회 코드가 아직 없는 것과 틀린 것을 구별하지 못해 둘 다 "교회 코드가 맞지 않습니다".
- 교회 모임: 저장된 것이 없으면 기본 넷(매일 묵상, 수요예배, 금요기도회, 주일예배 준비. 꺼 둔 채)을 보여 주고, 목사님이 처음 고칠 때 넷을 함께 저장한다.
- 교회 기도 주제는 지난해부터의 것만, 설교는 최근 40편만, 신청함은 최근 100건만, 공지는 최근 100건만 받는다.
- 반복 기도 시간의 다음 회차는 방장 기기가 마칠 때 만든다. 방장이 마치기를 잊은 것은 3시간 뒤부터 "마친 것"으로 보여 주고, 방장이 앱을 열면 그때 실제로 마친다.
- `listSessions` 는 열려 있는 것과 최근 15일 안의 것만 안다. 그보다 오래된 마친 기도 시간은 `getSession(id)` 로만 읽힌다.
- 채팅은 방장 기기가 채팅 창을 열 때 석 달 넘은 글을 지운다(한 번에 100개까지).
