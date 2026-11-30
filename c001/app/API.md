# 함께 기도해요 — 데이터 약속 (Store)

화면 코드는 `window.Store` 하나만 부른다. 구현은 둘이다.

| 구현 | 파일 | 언제 |
|---|---|---|
| LocalStore | `js/store-local.js` | `APP_CONFIG.apiUrl` 이 비어 있을 때. 브라우저 안(localStorage + IndexedDB)에만 저장. 예시 데이터로 시작 |
| RemoteStore | `js/store-remote.js` | `APP_CONFIG.apiUrl` 이 있을 때. 구글 앱스 스크립트 웹앱(`backend/Code.gs`)을 부른다 |

`js/config.js` 가 `window.APP_CONFIG = { apiUrl: '', churchName: '...' }` 를 정의하고, `js/store.js` 가 둘 중 하나를 골라 `window.Store` 에 넣는다.
두 구현은 아래 메서드를 **같은 이름, 같은 모양**으로 제공한다. 모두 Promise 를 돌려준다. 실패는 `Error(message)` 로 reject 하고 message 는 사용자에게 그대로 보여 줄 수 있는 한국어 문장이다.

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
LiveState { serverNow, status, startedAt, pausedAt, index, people, amen }
            // index: 재생 목록(themes 다음 topics)에서 지금 읽는 자리. startedAt: 그 자리를 읽기 시작한 ms
Alert     { id, kind:'session'|'topic'|'notice'|'sermon', title, body, at, roomId, sessionId, sermonId }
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

// 교회 전체 (목사님만 쓰기, 읽기는 모두)
getChurch()                          → { gatherings:[Gathering], themes:[Theme], sermons:[Sermon] }
saveGathering({id?,...})             → Gathering
saveSermon({id?,type,title,scripture,text,audioId,durationSec,youtubeUrl,date}) → Sermon
deleteSermon(sermonId)               → true
saveTheme({id?,unit,periodKey,title,body,reading}) → Theme     같은 unit+periodKey 는 하나만 (있으면 덮어씀)
deleteTheme(themeId)                 → true

// 알림 목록 (화면의 "알림" 탭)
listAlerts()                         → [Alert]         최신순. 내 방의 기도 시간·공지, 교회 설교
```

## 규칙

- 권한은 구현이 검사한다. 화면은 버튼을 숨기기만 한다.
- `Session.themes` 는 저장하지 않고 읽을 때 계산한다: `startAt` 날짜가 속한 연·월·주(월요일 시작)의 Theme 를 연간→월간→주간 순으로.
- 재생 목록 = `themes` 다음 `topics(order 순)`. `reading` 이 없는 항목은 글만 보여 주고 `durationSec` 대신 8초로 넘긴다.
- 같이 듣기: 화면은 `getLive` 의 `serverNow` 와 자기 시계의 차이를 구해 두고, `startedAt` 기준으로 재생 위치를 맞춘다. `status==='live'` 이고 `pausedAt` 이 없을 때만 재생한다.
- LocalStore 는 기기 하나에서 도는 것이라 `people` 은 예시 값을 쓴다.
