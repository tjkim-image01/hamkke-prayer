/**
 * 함께 기도해요 (c002) · 구글 앱스 스크립트 창구
 *
 * 화면(깃허브 페이지)과 구글 스프레드시트 사이에서 읽기와 쓰기를 대신한다.
 *   요청: POST, 본문은 글(text/plain)로 보낸 JSON  { action, token, args:[...] }
 *   응답: { ok:true, data }  또는  { ok:false, error:'사용자에게 보여 줄 문장', code? }
 * 메서드 이름과 모양은 app/API.md 가 기준이고, 화면 쪽 짝은 app/js/store-remote.js 이다.
 *
 * 직접 실행하는 함수는 둘뿐이다.
 *   setup()      처음 한 번. 탭과 머리줄, 음성 폴더를 만든다. 다시 실행해도 자료는 지우지 않는다.
 *   selfCheck()  구글 안에서만 확인할 수 있는 것들을 시험하고 결과를 실행 로그에 적는다.
 *
 * 스크립트 속성
 *   CHURCH_CODE      목사님 기능을 켜는 교회 코드 (직접 넣는다. 시트나 화면 코드에 두지 않는다)
 *   AUDIO_FOLDER_ID  음성 파일을 두는 드라이브 폴더 (setup 이 넣는다)
 *   SHEET_ID         스프레드시트 id (setup 이 넣는다)
 *   TIMEZONE         날짜 계산 기준 시간대. 없으면 Asia/Seoul
 */

// ---------- 정해 둔 값 ----------
var TZ_DEFAULT = 'Asia/Seoul';
var PEOPLE_WINDOW_MS = 30 * 1000;        // 이 시간 안에 heartbeat 가 온 사람을 "지금 함께하는 사람"으로 센다
var NO_READING_SEC = 8;                  // 낭독이 없는 항목이 머무는 가장 짧은 시간. 글이 길면 textSec_ 가 늘린다 (API.md)
var CHAT_KEEP = 200, CHAT_PAGE = 50;     // 방마다 남기는 채팅 수, 한 번에 주는 수
var RTC_MSG_TTL = 180;                   // 방장 음성의 연결 신호를 캐시에 두는 시간(초)
var RTC_STATE_TTL = 3 * 3600;            // '보내는 중' 표시를 두는 가장 긴 시간(초)
var RTC_HOST_QUIET_MS = 20000;           // 방장 쪽 소식이 이만큼 끊기면 보내기가 멈춘 것으로 본다
var RTC_SDP_MAX = 20000;                 // 신호 글 하나의 길이
var ROLL_AFTER_MS = 3 * 3600 * 1000;     // 반복 기도 시간을 시작하지 않고 이만큼 지나면 다음 회차로 넘겨 보여 준다
var STALE_LIVE_MS = 3 * 3600 * 1000;     // 낭독이 다 끝나고 이만큼 지나도 마치지 않았으면 저절로 마친다
var MAX_AUDIO_BYTES = 10 * 1024 * 1024;  // 음성 하나의 크기. 우리가 정한 값이다 (앱스 스크립트 쪽 실제 한도는 확인 필요)
var LOCK_WAIT_MS = 20 * 1000;
var MIN = 60000, DAY = 86400000;
var DOW = ['일', '월', '화', '수', '목', '금', '토'];
var UNITS = ['year', 'month', 'week'];

// 탭과 열. 글자는 값의 종류: s 글, n 숫자, b 참/거짓, j JSON
var SCHEMA = {
  Users:          'id:s token:s name:s isPastor:b createdAt:s',
  Rooms:          'id:s name:s intro:s joinMode:s inviteCode:s discordUrl:s acceptRequests:b ownerId:s schedule:s createdAt:s',
  Memberships:    'roomId:s userId:s role:s alarmOn:b alarmBeforeMin:n joinedAt:s',
  Requests:       'id:s kind:s text:s youtubeUrl:s anonymous:b authorId:s createdAt:s',
  RequestTargets: 'requestId:s roomId:s status:s sessionId:s prayedAt:s people:n removed:b',
  Sessions:       'id:s roomId:s startAt:s repeatDays:j alarmBeforeMin:n createdBy:s createdAt:s postedAt:s',
  Topics:         'id:s sessionId:s order:n title:s body:s requestIds:j readingKind:s audioId:s durationSec:n',
  Live:           'sessionId:s status:s beganAt:n index:n startedAt:n pausedAt:n amen:n people:n durations:j endedAt:n',
  Notices:        'id:s roomId:s title:s body:s pinned:b notify:b authorId:s createdAt:s',
  Gatherings:     'id:s type:s name:s days:j time:s alarmBeforeMin:n on:b',
  Sermons:        'id:s type:s title:s scripture:s text:s audioId:s durationSec:n youtubeUrl:s date:s authorId:s createdAt:s',
  Themes:         'id:s unit:s periodKey:s title:s body:s readingKind:s audioId:s durationSec:n updatedAt:s',
  Audio:          'id:s fileId:s mimeType:s durationSec:n size:n ownerId:s createdAt:s',
  Chat:           'id:s roomId:s userId:s userName:s text:s createdAt:s'
};
var MSG_SETUP = '스프레드시트 준비가 끝나지 않았습니다. 앱을 올린 분이 setup 을 실행해야 합니다';

var RUN = { tables: {}, ss: null, props: null, tz: null };

// ---------- 들어오는 문 ----------
function doGet() {
  var ready = false, code = false;
  RUN = { tables: {}, ss: null, props: null, tz: null };
  try { ready = !!ss_().getSheetByName('Users'); code = !!prop_('CHURCH_CODE'); } catch (e) {}
  var line = '함께 기도해요 창구가 켜져 있습니다' + (ready ? '' : ' · setup 을 아직 실행하지 않았습니다') + (code ? '' : ' · 교회 코드(CHURCH_CODE)가 아직 없습니다');
  return ContentService.createTextOutput(line).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  RUN = { tables: {}, ss: null, props: null, tz: null };
  var out;
  try {
    var req = null;
    try { req = JSON.parse(e.postData.contents); } catch (err) { req = null; }
    if (!req || typeof req !== 'object') fail_('요청을 읽지 못했습니다');
    out = { ok: true, data: dispatch_(req) };
  } catch (err) {
    if (err && err.isApp) { out = { ok: false, error: err.message }; if (err.code) out.code = err.code; }
    else {
      try { console.error('함께 기도해요 오류: ' + (err && err.stack ? err.stack : err)); } catch (e2) {}
      out = { ok: false, error: '서버에서 문제가 생겼습니다. 잠시 뒤 다시 해 주세요' };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// [처리 함수, 쓰기인가]. 쓰기는 잠금 안에서 한다.
var ACTIONS = {
  setName: [actSetName_, 1], setPastor: [actSetPastor_, 1],
  listRooms: [actListRooms_, 0], getRoom: [actGetRoom_, 0], createRoom: [actCreateRoom_, 1], updateRoom: [actUpdateRoom_, 1],
  joinRoom: [actJoinRoom_, 1], leaveRoom: [actLeaveRoom_, 1], setRoomAlarm: [actSetRoomAlarm_, 1],
  listNotices: [actListNotices_, 0], saveNotice: [actSaveNotice_, 1], deleteNotice: [actDeleteNotice_, 1],
  createRequest: [actCreateRequest_, 1], listMyRequests: [actListMyRequests_, 0], listInbox: [actListInbox_, 0],
  listRoomPosts: [actListRoomPosts_, 0], removePost: [actRemovePost_, 1],
  listSessions: [actListSessions_, 0], getSession: [actGetSession_, 0], saveSession: [actSaveSession_, 1], deleteSession: [actDeleteSession_, 1],
  saveAudio: [actSaveAudio_, 0], getAudio: [actGetAudio_, 0],
  getLive: [actGetLive_, 0], heartbeat: [actHeartbeat_, 0], liveAction: [actLiveAction_, 1], amen: [actAmen_, 1],
  getChurch: [actGetChurch_, 0], saveGathering: [actSaveGathering_, 1], saveSermon: [actSaveSermon_, 1], deleteSermon: [actDeleteSermon_, 1],
  saveTheme: [actSaveTheme_, 1], deleteTheme: [actDeleteTheme_, 1],
  listAlerts: [actListAlerts_, 0],
  listChat: [actListChat_, 0], sendChat: [actSendChat_, 1],
  rtcSend: [actRtcSend_, 1], rtcPoll: [actRtcPoll_, 0]
};

function dispatch_(req) {
  var action = String(req.action || ''), args = Array.isArray(req.args) ? req.args : [];
  if (action === 'init') return actInit_(req.token);
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) fail_('알 수 없는 요청입니다');
  var def = ACTIONS[action];
  var ctx = { user: auth_(req.token), now: Date.now() };
  if (!def[1]) return def[0](ctx, args[0], args[1]);
  return withLock_(function () {
    RUN.tables = {};                       // 잠금을 잡은 뒤에 새로 읽는다
    ctx.now = Date.now();
    var out = def[0](ctx, args[0], args[1]);
    SpreadsheetApp.flush();
    return out;
  });
}

function AppError_(message, code) { this.message = message; this.code = code || ''; this.isApp = true; }
function fail_(message, code) { throw new AppError_(message, code); }

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(LOCK_WAIT_MS); } catch (e) { fail_('지금 쓰는 사람이 많습니다. 잠시 뒤 다시 해 주세요'); }
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------- 속성, 캐시, 작은 도구 ----------
function prop_(key) {
  if (!RUN.props) RUN.props = PropertiesService.getScriptProperties().getProperties() || {};
  return RUN.props[key] || '';
}
function cache_() { return CacheService.getScriptCache(); }
function cget_(key) { try { var v = cache_().get(key); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function cput_(key, obj, ttlSec) { try { cache_().put(key, JSON.stringify(obj), ttlSec); } catch (e) {} }
function cdel_(key) { try { cache_().remove(key); } catch (e) {} }

function str_(x) { return String(x === null || x === undefined ? '' : x).trim(); }
function hasVal_(x) { return x !== null && x !== undefined && x !== ''; }
function two_(n) { return ('0' + n).slice(-2); }
function cap_(s, max, label) { if (s.length > max) fail_(label + '은(는) ' + max + '자까지 적을 수 있습니다'); return s; }
function num_(x, min, max, dflt) { var n = Number(x); if (!isFinite(n)) n = dflt; return Math.max(min, Math.min(max, n)); }
function newId_(prefix) { return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function days_(a) {
  var out = [];
  (Array.isArray(a) ? a : []).forEach(function (x) { var n = Number(x); if (n >= 0 && n <= 6 && n === Math.floor(n) && out.indexOf(n) < 0) out.push(n); });
  return out.sort();
}
function url_(x, label) {
  var u = str_(x); if (!u) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(u) || u.length > 500) fail_(label + '를 다시 확인해 주세요');
  return u;
}
function youtube_(x) {
  var u = str_(x); if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (!/^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be)\/[^\s"'<>]*$/i.test(u) || u.length > 500) fail_('유튜브 주소를 붙여 넣어 주세요');
  return u;
}

// ---------- 시각 (스크립트가 도는 곳의 시간대와 상관없이 TIMEZONE 기준으로 계산) ----------
function tz_() { if (!RUN.tz) RUN.tz = prop_('TIMEZONE') || TZ_DEFAULT; return RUN.tz; }
function fmt_(ms) { return Utilities.formatDate(new Date(ms), tz_(), "yyyy-MM-dd'T'HH:mm:ssZ"); }   // 2026-11-30T05:30:00+0900
function iso_(ms) { var s = fmt_(ms); return s.slice(0, 22) + ':' + s.slice(22); }
function parts_(ms) {
  var s = fmt_(ms), sign = s.charAt(19) === '-' ? -1 : 1;
  return { y: +s.slice(0, 4), mo: +s.slice(5, 7), d: +s.slice(8, 10), h: +s.slice(11, 13), mi: +s.slice(14, 16), s: +s.slice(17, 19),
    off: sign * (+s.slice(20, 22) * 60 + +s.slice(22, 24)) };
}
function localToMs_(y, mo, d, h, mi) {
  var guess = Date.UTC(y, mo - 1, d, h, mi);
  var t = guess - parts_(guess).off * MIN;
  return guess - parts_(t).off * MIN;
}
function shiftDay_(y, mo, d, k) { var x = new Date(Date.UTC(y, mo - 1, d + k)); return { y: x.getUTCFullYear(), mo: x.getUTCMonth() + 1, d: x.getUTCDate() }; }
function dow_(y, mo, d) { return new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); }
function ymd_(p) { return p.y + '-' + two_(p.mo) + '-' + two_(p.d); }
function timeMs_(x) {
  if (typeof x === 'number') return x;
  var s = str_(x), m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) return localToMs_(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0)) + (+(m[6] || 0)) * 1000;   // 시간대가 안 붙은 글은 TIMEZONE 기준
  return Date.parse(s);
}
// 그 시각이 속한 연, 월, 주(월요일 시작)
function periodKeys_(ms) {
  var p = parts_(ms), mon = shiftDay_(p.y, p.mo, p.d, -((dow_(p.y, p.mo, p.d) + 6) % 7));
  return { year: String(p.y), month: p.y + '-' + two_(p.mo), week: ymd_(mon) };
}
function hm_(ms) { var p = parts_(ms); return two_(p.h) + ':' + two_(p.mi); }
function mdhm_(ms) { var p = parts_(ms); return p.mo + '/' + p.d + ' ' + two_(p.h) + ':' + two_(p.mi); }

// ---------- 시트 읽고 쓰기 ----------
function ss_() {
  if (!RUN.ss) {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss && prop_('SHEET_ID')) ss = SpreadsheetApp.openById(prop_('SHEET_ID'));
    if (!ss) fail_(MSG_SETUP);
    RUN.ss = ss;
  }
  return RUN.ss;
}
function cols_(name) { return SCHEMA[name].split(' ').map(function (c) { return c.split(':'); }); }

function cellIn_(type, v) {
  if (type === 'b') return v === true || /^(true|1|y|yes|예)$/i.test(String(v).trim());
  if (type === 'n') { if (v === '' || v === null || v === undefined) return null; var n = Number(v); return isFinite(n) ? n : null; }
  if (type === 'j') { if (v === '' || v === null || v === undefined) return null; try { return JSON.parse(String(v)); } catch (e) { return null; } }
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return iso_(v.getTime());
  return String(v);
}
// 모든 칸은 글로 적는다. 시트가 숫자, 날짜, 수식으로 바꿔 읽지 않도록 칸 서식은 '일반 텍스트'로 두고,
// 수식처럼 보이는 글(=, +, -, @ 로 시작)은 앞에 작은따옴표를 붙여 글로 못 박는다.
function cellOut_(type, v) {
  if (v === null || v === undefined) return '';
  if (type === 'b') return v ? 'TRUE' : 'FALSE';
  if (type === 'n') return isFinite(Number(v)) && v !== '' ? String(Number(v)) : '';
  if (type === 'j') return JSON.stringify(v);
  var s = String(v);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}

// 탭 하나를 한 번에 읽는다. rows[i] 는 시트의 i+2 번째 줄이다.
function table_(name) {
  if (RUN.tables[name]) return RUN.tables[name];
  var sh = ss_().getSheetByName(name);
  if (!sh) fail_(MSG_SETUP);
  var values = sh.getDataRange().getValues(), header = values[0].map(function (x) { return String(x); });
  var cols = cols_(name), at = {};
  cols.forEach(function (c) { var i = header.indexOf(c[0]); if (i < 0) fail_(MSG_SETUP); at[c[0]] = i; });
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var o = { _raw: values[r] };
    for (var k = 0; k < cols.length; k++) o[cols[k][0]] = cellIn_(cols[k][1], values[r][at[cols[k][0]]]);
    rows.push(o);
  }
  var t = { name: name, sh: sh, width: header.length, cols: cols, at: at, rows: rows, ix: {}, gx: {} };
  RUN.tables[name] = t;
  return t;
}
function rows_(name) { return table_(name).rows; }
function find_(name, key, val) {
  if (!hasVal_(val)) return null;
  var t = table_(name);
  if (!t.ix[key]) { var ix = {}; t.rows.forEach(function (r) { var v = r[key]; if (hasVal_(v) && !Object.prototype.hasOwnProperty.call(ix, v)) ix[v] = r; }); t.ix[key] = ix; }
  return Object.prototype.hasOwnProperty.call(t.ix[key], val) ? t.ix[key][val] : null;
}
function group_(name, key, val) {
  var t = table_(name);
  if (!t.gx[key]) { var gx = {}; t.rows.forEach(function (r) { var v = r[key]; if (!hasVal_(v)) return; if (!Object.prototype.hasOwnProperty.call(gx, v)) gx[v] = []; gx[v].push(r); }); t.gx[key] = gx; }
  return Object.prototype.hasOwnProperty.call(t.gx[key], val) ? t.gx[key][val] : [];
}
function rowOut_(t, o) {
  var arr = [];
  for (var i = 0; i < t.width; i++) arr.push(o._raw && o._raw[i] !== undefined && o._raw[i] !== null ? cellOut_('s', cellIn_('s', o._raw[i])) : '');
  t.cols.forEach(function (c) { arr[t.at[c[0]]] = cellOut_(c[1], o[c[0]]); });
  return arr;
}
function insert_(name, objs) {
  if (!objs.length) return;
  var t = table_(name), start = t.rows.length + 2, need = start + objs.length - 1, max = t.sh.getMaxRows();
  if (need > max) t.sh.insertRowsAfter(max, need - max);
  var data = objs.map(function (o) { return rowOut_(t, o); });
  t.sh.getRange(start, 1, data.length, t.width).setNumberFormat('@').setValues(data);
  objs.forEach(function (o, i) { o._raw = data[i]; t.rows.push(o); });
  t.ix = {}; t.gx = {};
}
function update_(name, row, patch) {
  var t = table_(name), i = t.rows.indexOf(row);
  if (i < 0) throw new Error('update_: 줄을 찾지 못함 ' + name);
  for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) row[k] = patch[k];
  var data = rowOut_(t, row);
  t.sh.getRange(i + 2, 1, 1, t.width).setNumberFormat('@').setValues([data]);
  row._raw = data;
  t.ix = {}; t.gx = {};
}
function remove_(name, pred) {
  var t = table_(name), n = 0;
  for (var i = t.rows.length - 1; i >= 0; i--) if (pred(t.rows[i])) { t.sh.deleteRow(i + 2); t.rows.splice(i, 1); n++; }
  if (n) { t.ix = {}; t.gx = {}; }
  return n;
}

// ---------- 사용자 ----------
function userView_(u) { return { id: u.id, name: u.name || '', isPastor: !!u.isPastor }; }
function cacheUser_(u) { if (u.token) cput_('tok:' + u.token, userView_(u), 600); }
function lookupToken_(token) {
  token = typeof token === 'string' ? token : '';
  if (token.length < 20 || token.length > 100) return null;
  var c = cget_('tok:' + token);
  if (c && c.id) return c;
  var u = find_('Users', 'token', token);
  if (!u) return null;
  cacheUser_(u);
  return userView_(u);
}
function auth_(token) {
  var u = lookupToken_(token);
  if (!u) fail_('이 기기를 알아보지 못했습니다. 앱을 다시 열어 주세요', 'auth');
  return u;
}
function userName_(id) { var u = find_('Users', 'id', id); return u ? u.name || '' : ''; }
function userRow_(ctx) { var u = find_('Users', 'id', ctx.user.id); if (!u) fail_('이 기기를 알아보지 못했습니다. 앱을 다시 열어 주세요', 'auth'); return u; }

// init: 토큰이 맞으면 그 사용자, 아니면 새 사용자와 새 토큰
function actInit_(token) {
  var u = lookupToken_(token);
  if (u) return { user: u, token: token };
  return withLock_(function () {
    RUN.tables = {};
    var row = { id: newId_('u'), token: (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), name: '', isPastor: false, createdAt: iso_(Date.now()) };
    insert_('Users', [row]);
    SpreadsheetApp.flush();
    cacheUser_(row);
    return { user: userView_(row), token: row.token };
  });
}
function actSetName_(ctx, name) {
  name = str_(name).replace(/\s+/g, ' ');
  if (!name) fail_('이름을 적어 주세요');
  if (name.length > 20) fail_('이름은 20자까지 적을 수 있습니다');
  var u = userRow_(ctx);
  update_('Users', u, { name: name });
  cacheUser_(u);
  return userView_(u);
}
function actSetPastor_(ctx, code) {
  var real = str_(prop_('CHURCH_CODE'));
  if (!real) fail_('교회 코드가 아직 정해지지 않았습니다. 앱을 올린 분께 알려 주세요');
  var kMe = 'pc:' + ctx.user.id, kAll = 'pc:all', c = cache_();
  var nMe = Number(c.get(kMe)) || 0, nAll = Number(c.get(kAll)) || 0;
  if (nMe >= 5 || nAll >= 50) fail_('여러 번 틀렸습니다. 10분 뒤에 다시 해 주세요');
  if (str_(code) !== real) { c.put(kMe, String(nMe + 1), 600); c.put(kAll, String(nAll + 1), 600); fail_('교회 코드가 맞지 않습니다'); }
  var u = userRow_(ctx);
  if (!u.isPastor) update_('Users', u, { isPastor: true });
  cacheUser_(u);
  return userView_(u);
}

// ---------- 권한 ----------
function needRoom_(id) { var r = find_('Rooms', 'id', str_(id)); if (!r) fail_('없는 기도방입니다'); return r; }
function needSession_(id) { var s = find_('Sessions', 'id', str_(id)); if (!s) fail_('없는 기도 시간입니다'); return s; }
function membership_(roomId, userId) {
  var list = group_('Memberships', 'roomId', roomId);
  for (var i = 0; i < list.length; i++) if (list[i].userId === userId) return list[i];
  return null;
}
function needOwner_(ctx, room) { if (room.ownerId !== ctx.user.id) fail_('방장만 할 수 있습니다'); }
function needMember_(ctx, roomId) {
  if (!membership_(roomId, ctx.user.id)) fail_('이 방을 등록한 사람만 볼 수 있습니다');
  cache_().put('mem:' + roomId + ':' + ctx.user.id, '1', 600);
}
function needMemberFast_(ctx, roomId) { if (!cache_().get('mem:' + roomId + ':' + ctx.user.id)) needMember_(ctx, roomId); }
function needPastor_(ctx) { var u = find_('Users', 'id', ctx.user.id); if (!u || !u.isPastor) fail_('목사님만 할 수 있습니다'); }

// ---------- 기도방 ----------
function liveRow_(sessionId) { return find_('Live', 'sessionId', sessionId); }
function isRepeat_(s) { return !!(s.repeatDays && s.repeatDays.length); }
function startMs_(s) { return Date.parse(s.startAt); }
// 첫 회차 뒤에 오는, after 보다 늦은 첫 회차
function nextOccAfter_(startMs, days, after) {
  var a = parts_(startMs), b = parts_(Math.max(after, startMs));
  for (var k = 0; k <= 8; k++) {
    var d = shiftDay_(b.y, b.mo, b.d, k);
    if (days.indexOf(dow_(d.y, d.mo, d.d)) < 0) continue;
    var t = localToMs_(d.y, d.mo, d.d, a.h, a.mi);
    if (t > after && t > startMs) return t;
  }
  return startMs + 7 * DAY;
}
// 화면에 보여 줄 시작 시각. 반복 기도 시간을 시작하지 않은 채 3시간이 지나면 다음 회차로 넘겨 보여 준다.
function effStart_(s, L, now) {
  var t = startMs_(s);
  if (L || !isRepeat_(s) || now <= t + ROLL_AFTER_MS) return t;
  return nextOccAfter_(t, s.repeatDays, now);
}
function scheduleText_(room, now) {
  if (room.schedule) return room.schedule;      // 시트의 schedule 칸에 직접 적어 두면 그 글을 쓴다
  var rep = null, next = null, nextT = 0;
  group_('Sessions', 'roomId', room.id).forEach(function (s) {
    var L = liveRow_(s.id); if (L && L.status === 'ended') return;
    var t = effStart_(s, L, now);
    if (isRepeat_(s) && !rep) rep = s;
    if (!next || t < nextT) { next = s; nextT = t; }
  });
  if (rep) return (rep.repeatDays.length === 7 ? '매일' : rep.repeatDays.slice().sort().map(function (x) { return DOW[x]; }).join('·')) + ' ' + hm_(startMs_(rep));
  if (next) return mdhm_(nextT);
  return '기도 시간 없음';
}
function roomView_(ctx, r) {
  var m = membership_(r.id, ctx.user.id), joined = !!m;
  return { id: r.id, name: r.name, intro: r.intro, joinMode: r.joinMode === 'open' ? 'open' : 'code',
    inviteCode: joined ? r.inviteCode : '', discordUrl: joined ? r.discordUrl : '',       // 초대 코드와 디스코드 주소는 등록한 사람에게만
    acceptRequests: !!r.acceptRequests, ownerId: r.ownerId, ownerName: userName_(r.ownerId),
    memberCount: group_('Memberships', 'roomId', r.id).length, schedule: scheduleText_(r, ctx.now),
    joined: joined, isOwner: r.ownerId === ctx.user.id,
    alarm: { on: m ? !!m.alarmOn : true, beforeMin: m && m.alarmBeforeMin !== null ? m.alarmBeforeMin : 10 } };
}
function roomFields_(x, creating) {
  var p = {};
  if (creating || x.name !== undefined) { p.name = cap_(str_(x.name), 40, '방 이름'); if (!p.name) fail_('방 이름을 적어 주세요'); }
  if (creating || x.intro !== undefined) p.intro = cap_(str_(x.intro), 500, '소개');
  if (creating || x.joinMode !== undefined) p.joinMode = x.joinMode === 'open' ? 'open' : 'code';
  if (creating || x.discordUrl !== undefined) p.discordUrl = url_(x.discordUrl, '디스코드 초대 주소');
  if (creating || x.acceptRequests !== undefined) p.acceptRequests = x.acceptRequests !== false;
  return p;
}
function newInviteCode_() {
  var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (var n = 0; n < 30; n++) {
    var hex = Utilities.getUuid().replace(/-/g, ''), code = '';
    for (var i = 0; i < 6; i++) code += A.charAt(parseInt(hex.substr(i * 2, 2), 16) % 32);
    if (!find_('Rooms', 'inviteCode', code)) return code;
  }
  fail_('초대 코드를 만들지 못했습니다. 다시 해 주세요');
}
function actListRooms_(ctx) { return rows_('Rooms').filter(function (r) { return r.id; }).map(function (r) { return roomView_(ctx, r); }); }
function actGetRoom_(ctx, roomId) { return roomView_(ctx, needRoom_(roomId)); }
function actCreateRoom_(ctx, x) {
  var p = roomFields_(x || {}, true), now = iso_(ctx.now);
  p.id = newId_('r'); p.inviteCode = newInviteCode_(); p.ownerId = ctx.user.id; p.schedule = ''; p.createdAt = now;
  insert_('Rooms', [p]);
  insert_('Memberships', [{ roomId: p.id, userId: ctx.user.id, role: 'owner', alarmOn: true, alarmBeforeMin: 10, joinedAt: now }]);
  return roomView_(ctx, p);
}
function actUpdateRoom_(ctx, roomId, x) {
  var r = needRoom_(roomId); needOwner_(ctx, r);
  update_('Rooms', r, roomFields_(x || {}, false));
  return roomView_(ctx, r);
}
function actJoinRoom_(ctx, key) {
  key = str_(key);
  if (!key) fail_('방 이름이나 초대 코드를 넣어 주세요');
  var r = find_('Rooms', 'id', key), byCode = false;
  if (!r) { r = find_('Rooms', 'inviteCode', key.toUpperCase()); byCode = !!r; }
  if (!r) fail_('그 초대 코드로는 방을 찾지 못했습니다');
  if (membership_(r.id, ctx.user.id)) return roomView_(ctx, r);
  if (!byCode && r.joinMode !== 'open') fail_('이 방은 초대 코드를 넣어야 등록할 수 있습니다');
  insert_('Memberships', [{ roomId: r.id, userId: ctx.user.id, role: 'member', alarmOn: true, alarmBeforeMin: 10, joinedAt: iso_(ctx.now) }]);
  return roomView_(ctx, r);
}
function actLeaveRoom_(ctx, roomId) {
  var r = needRoom_(roomId);
  if (r.ownerId === ctx.user.id) fail_('방장은 자기 방을 해제할 수 없습니다');
  remove_('Memberships', function (m) { return m.roomId === r.id && m.userId === ctx.user.id; });
  cdel_('mem:' + r.id + ':' + ctx.user.id);
  return true;
}
function actSetRoomAlarm_(ctx, roomId, a) {
  var r = needRoom_(roomId), m = membership_(r.id, ctx.user.id);
  if (!m) fail_('등록한 방에서만 알람을 정할 수 있습니다');
  a = a || {};
  update_('Memberships', m, { alarmOn: !!a.on, alarmBeforeMin: Math.round(num_(a.beforeMin, 0, 180, 0)) });
  return roomView_(ctx, r);
}

// ---------- 공지 ----------
function noticeView_(n) { return { id: n.id, roomId: n.roomId, title: n.title, body: n.body, pinned: !!n.pinned, createdAt: n.createdAt, authorName: userName_(n.authorId) }; }
function actListNotices_(ctx, roomId) {
  var r = needRoom_(roomId);
  if (!membership_(r.id, ctx.user.id)) return [];          // 그 방을 등록한 사람에게만 보인다
  return group_('Notices', 'roomId', r.id).slice()
    .sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt); }).map(noticeView_);
}
function actSaveNotice_(ctx, roomId, x) {
  var r = needRoom_(roomId); needOwner_(ctx, r); x = x || {};
  var title = cap_(str_(x.title), 100, '공지 제목'), body = cap_(str_(x.body), 5000, '공지 내용');
  if (!title) fail_('공지 제목을 적어 주세요');
  var n = x.id ? find_('Notices', 'id', str_(x.id)) : null;
  if (n && n.roomId !== r.id) n = null;
  var p = { title: title, body: body, pinned: !!x.pinned, notify: x.notify !== false };
  if (n) update_('Notices', n, p);
  else { n = p; n.id = newId_('n'); n.roomId = r.id; n.authorId = ctx.user.id; n.createdAt = iso_(ctx.now); insert_('Notices', [n]); }
  if (n.pinned) group_('Notices', 'roomId', r.id).forEach(function (o) { if (o !== n && o.pinned) update_('Notices', o, { pinned: false }); });   // 고정은 방마다 하나
  return noticeView_(n);
}
function actDeleteNotice_(ctx, noticeId) {
  var n = find_('Notices', 'id', str_(noticeId));
  if (!n) return true;
  needOwner_(ctx, needRoom_(n.roomId));
  remove_('Notices', function (o) { return o === n; });
  return true;
}

// ---------- 기도 신청 ----------
// onlyRoomId 가 있으면 그 방의 target 만 내려 준다(방장은 다른 방으로 간 것을 알 필요가 없다).
function requestView_(ctx, q, onlyRoomId) {
  var mine = q.authorId === ctx.user.id, hide = q.anonymous && !mine;
  return { id: q.id, kind: q.kind === 'youtube' ? 'youtube' : 'text', text: q.text, youtubeUrl: q.youtubeUrl, anonymous: !!q.anonymous,
    authorId: hide ? null : q.authorId, authorName: hide ? null : userName_(q.authorId),     // 가린 신청은 본인 말고는 누구에게도(방장에게도) 이름을 내려 주지 않는다
    createdAt: q.createdAt,
    targets: group_('RequestTargets', 'requestId', q.id).filter(function (t) { return !t.removed && (!onlyRoomId || t.roomId === onlyRoomId); }).map(function (t) {
      var r = find_('Rooms', 'id', t.roomId);
      return { roomId: t.roomId, roomName: r ? r.name : '', status: t.status, sessionId: t.sessionId || null, prayedAt: t.prayedAt || null, people: t.people || 0 };
    }) };
}
function byNewest_(a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); }
function actCreateRequest_(ctx, x) {
  x = x || {};
  var kind = x.kind === 'youtube' ? 'youtube' : 'text', text = cap_(str_(x.text), 2000, '기도 부탁'), url = '';
  if (kind === 'text' && !text) fail_('기도 부탁할 내용을 적어 주세요');
  if (kind === 'youtube') { url = youtube_(x.youtubeUrl); if (!url) fail_('유튜브 주소를 붙여 넣어 주세요'); }
  var ids = [];
  (Array.isArray(x.roomIds) ? x.roomIds : []).forEach(function (id) { id = str_(id); if (id && ids.indexOf(id) < 0) ids.push(id); });
  if (!ids.length) fail_('함께 기도해 줄 방을 하나 이상 골라 주세요');
  if (ids.length > 20) fail_('한 번에 20곳까지 부탁할 수 있습니다');
  ids.forEach(function (id) {
    var r = needRoom_(id);
    if (!membership_(r.id, ctx.user.id)) fail_(r.name + '은(는) 아직 등록하지 않은 방입니다');
    if (!r.acceptRequests) fail_(r.name + '은(는) 지금 기도 신청을 받지 않습니다');
  });
  var q = { id: newId_('q'), kind: kind, text: text, youtubeUrl: url, anonymous: !!x.anonymous, authorId: ctx.user.id, createdAt: iso_(ctx.now) };
  insert_('Requests', [q]);
  insert_('RequestTargets', ids.map(function (id) { return { requestId: q.id, roomId: id, status: kind === 'youtube' ? 'posted' : 'received', sessionId: '', prayedAt: '', people: 0, removed: false }; }));
  return requestView_(ctx, q);
}
function actListMyRequests_(ctx) {
  return group_('Requests', 'authorId', ctx.user.id).slice().reverse().sort(byNewest_).map(function (q) { return requestView_(ctx, q); });   // 같은 초에 온 것은 나중 것이 앞
}
function roomRequests_(ctx, roomId, pick) {
  var out = [];
  group_('RequestTargets', 'roomId', roomId).forEach(function (t) {
    if (t.removed) return;
    var q = find_('Requests', 'id', t.requestId);
    if (q && (!pick || pick(q, t))) out.push(q);
  });
  return out.reverse().sort(byNewest_).map(function (q) { return requestView_(ctx, q, roomId); });
}
function actListInbox_(ctx, roomId) {
  var r = needRoom_(roomId); needOwner_(ctx, r);
  return roomRequests_(ctx, r.id, null);
}
// API.md 에는 없지만 화면이 쓰는 보조 메서드(LocalStore 의 _listRoomPosts, _removePost 와 같은 뜻): 방에 바로 올라간 유튜브 영상
function actListRoomPosts_(ctx, roomId) {
  var r = needRoom_(roomId);
  if (!membership_(r.id, ctx.user.id)) return [];
  return roomRequests_(ctx, r.id, function (q, t) { return q.kind === 'youtube' && t.status === 'posted'; });
}
function actRemovePost_(ctx, roomId, requestId) {
  var r = needRoom_(roomId); needOwner_(ctx, r);
  group_('RequestTargets', 'requestId', str_(requestId)).forEach(function (t) { if (t.roomId === r.id && !t.removed) update_('RequestTargets', t, { removed: true }); });
  return true;
}

// ---------- 교회 기도 주제 ----------
function readingIn_(x) {
  if (!x || !x.audioId) return { readingKind: '', audioId: '', durationSec: null };
  return { readingKind: x.kind === 'tts' ? 'tts' : 'record', audioId: str_(x.audioId), durationSec: num_(x.durationSec, 0, 86400, 0) };
}
function readingView_(o) { return o.audioId ? { kind: o.readingKind === 'tts' ? 'tts' : 'record', audioId: o.audioId, durationSec: o.durationSec || 0 } : null; }
function themeView_(th, now) {
  var k = periodKeys_(now)[th.unit];
  return { id: th.id, unit: th.unit, periodKey: th.periodKey, title: th.title, body: th.body, reading: readingView_(th),
    state: th.periodKey === k ? 'now' : (th.periodKey > k ? 'upcoming' : 'past') };
}
// 그 시각이 속한 연, 월, 주의 주제를 연간 → 월간 → 주간 순으로. 저장하지 않고 읽을 때마다 계산한다.
function themesAt_(ms, now) {
  var k = periodKeys_(ms), out = [];
  UNITS.forEach(function (u) { rows_('Themes').forEach(function (th) { if (th.id && th.unit === u && th.periodKey === k[u]) out.push(themeView_(th, now)); }); });
  return out;
}

// ---------- 기도 시간 ----------
function topicsOf_(sessionId) { return group_('Topics', 'sessionId', sessionId).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); }); }
function topicView_(t) { return { id: t.id, title: t.title, body: t.body, order: t.order || 0, requestIds: t.requestIds || [], reading: readingView_(t) }; }
// 낭독이 없는 항목은 글 길이에 맞춰 머문다 (음성 안내가 읽을 시간)
function textSec_(o) { return Math.min(60, Math.max(NO_READING_SEC, Math.ceil((String(o.title || '').length + String(o.body || '').length) * 0.2))); }
function durOf_(o) { return o.durationSec > 0 && o.audioId ? o.durationSec : textSec_(o); }
// 재생 목록(주제 다음 기도 제목)의 항목별 길이(초)
function durations_(s, startMs, now) {
  return themesAt_(startMs, now).map(function (th) { return th.reading && th.reading.durationSec > 0 ? th.reading.durationSec : textSec_(th); })
    .concat(topicsOf_(s.id).map(durOf_));
}
function sessionView_(s, L, startMs, now, counts) {
  var room = find_('Rooms', 'id', s.roomId), status = L ? L.status : 'scheduled';
  return { id: s.id, roomId: s.roomId, roomName: room ? room.name : '', startAt: iso_(startMs), repeatDays: s.repeatDays || [], alarmBeforeMin: s.alarmBeforeMin || 0,
    status: status, themes: themesAt_(startMs, now), topics: topicsOf_(s.id).map(topicView_),
    people: status === 'ended' ? (L.people || 1) : (counts ? counts[s.id] || 0 : hbCount_(s.id, now)), amen: L ? L.amen || 0 : 0 };
}
function actListSessions_(ctx, o) {
  o = o || {};
  var now = ctx.now;
  sweepStale_(now);
  var from = hasVal_(o.from) ? timeMs_(o.from) : null, to = hasVal_(o.to) ? timeMs_(o.to) : null, roomId = str_(o.roomId);
  if (from !== null && isNaN(from)) from = null;
  if (to !== null && isNaN(to)) to = null;
  var mine = {}, list = [];
  group_('Memberships', 'userId', ctx.user.id).forEach(function (m) { mine[m.roomId] = 1; });
  rows_('Sessions').forEach(function (s) {
    if (!s.id || !mine[s.roomId] || (roomId && s.roomId !== roomId)) return;      // 등록하지 않은 방의 기도 시간은 내려 주지 않는다
    var L = liveRow_(s.id), t = effStart_(s, L, now);
    if (!(L && L.status === 'live')) {                                             // 진행 중인 것은 범위와 상관없이 보여 준다
      if (from !== null && t < from) return;
      if (to !== null && t > to) return;
      if (from === null && L && L.status === 'ended' && t < now - 14 * DAY) return;   // 범위를 주지 않으면 마친 지 오래된 것은 뺀다
    }
    list.push({ s: s, L: L, t: t });
  });
  list.sort(function (a, b) { return a.t - b.t; });
  var counts = hbCounts_(list.filter(function (x) { return !(x.L && x.L.status === 'ended'); }).map(function (x) { return x.s.id; }), now);
  return list.map(function (x) { return sessionView_(x.s, x.L, x.t, now, counts); });
}
function actGetSession_(ctx, sessionId) {
  sweepStale_(ctx.now);
  var s = needSession_(sessionId); needMember_(ctx, s.roomId);
  var L = liveRow_(s.id);
  return sessionView_(s, L, effStart_(s, L, ctx.now), ctx.now, null);
}
function reqIdSet_(sessionId) {
  var ids = {};
  group_('Topics', 'sessionId', sessionId).forEach(function (t) { (t.requestIds || []).forEach(function (id) { ids[id] = 1; }); });
  return ids;
}
function actSaveSession_(ctx, roomId, x) {
  var r = needRoom_(roomId); needOwner_(ctx, r); x = x || {};
  var now = ctx.now, t = hasVal_(x.startAt) ? timeMs_(x.startAt) : NaN;
  if (!t || isNaN(t)) fail_('함께 기도할 날짜와 시간을 정해 주세요');
  var s = null, L = null;
  if (x.id) {
    s = needSession_(x.id);
    if (s.roomId !== r.id) fail_('다른 방의 기도 시간입니다');
    L = liveRow_(s.id);
    if (L && L.status === 'ended') fail_('이미 마친 기도 시간은 고칠 수 없습니다');
  }
  var list = Array.isArray(x.topics) ? x.topics : [];
  if (list.length > 50) fail_('기도 제목은 50개까지 담을 수 있습니다');
  var old = s ? reqIdSet_(s.id) : {}, oldTopics = {};
  if (s) group_('Topics', 'sessionId', s.id).forEach(function (tp) { oldTopics[tp.id] = 1; });
  var sid = s ? s.id : newId_('s'), used = {}, neu = {};
  var topics = list.map(function (tp, i) {
    tp = tp || {};
    var title = cap_(str_(tp.title), 100, '기도 제목');
    if (!title) fail_((i + 1) + '번째 기도 제목에 제목이 없습니다');
    var id = str_(tp.id), rd = readingIn_(tp.reading), reqs = [];
    if (!id || !oldTopics[id] || used[id]) id = newId_('t');
    used[id] = 1;
    (Array.isArray(tp.requestIds) ? tp.requestIds : []).slice(0, 100).forEach(function (q) { q = str_(q); if (q && reqs.indexOf(q) < 0) { reqs.push(q); neu[q] = 1; } });
    return { id: id, sessionId: sid, order: i, title: title, body: cap_(str_(tp.body), 5000, '읽을 내용'), requestIds: reqs,
      readingKind: rd.readingKind, audioId: rd.audioId, durationSec: rd.durationSec };
  });
  var p = { roomId: r.id, startAt: iso_(t), repeatDays: days_(x.repeatDays), alarmBeforeMin: Math.round(num_(x.alarmBeforeMin, 0, 1440, 0)) };
  if (topics.length) p.postedAt = iso_(now);
  if (s) update_('Sessions', s, p);
  else { s = p; s.id = sid; s.createdBy = ctx.user.id; s.createdAt = iso_(now); if (!s.postedAt) s.postedAt = ''; insert_('Sessions', [s]); }
  remove_('Topics', function (tp) { return tp.sessionId === sid; });
  insert_('Topics', topics);
  // 담긴 신청은 'included', 빠진 신청은 다시 'received'
  group_('RequestTargets', 'roomId', r.id).forEach(function (tg) {
    if (neu[tg.requestId]) { if ((tg.status === 'received' || tg.status === 'included') && (tg.status !== 'included' || tg.sessionId !== sid)) update_('RequestTargets', tg, { status: 'included', sessionId: sid }); }
    else if (old[tg.requestId] && tg.status === 'included' && tg.sessionId === sid) update_('RequestTargets', tg, { status: 'received', sessionId: '' });
  });
  if (L && L.status === 'live') {          // 진행 중에 고치면 재생 목록 길이를 다시 잡는다
    var n = normLive_(L, now), durs = durations_(s, startMs_(s), now);
    update_('Live', L, { durations: durs, index: Math.min(n.index, Math.max(0, durs.length - 1)), startedAt: n.startedAt });
    liveCache_(s.roomId, L);
  }
  return sessionView_(s, L, effStart_(s, L, now), now, null);
}
function actDeleteSession_(ctx, sessionId) {
  var s = needSession_(sessionId); needOwner_(ctx, needRoom_(s.roomId));
  var L = liveRow_(s.id);
  if (!(L && L.status === 'ended')) {
    var ids = reqIdSet_(s.id);
    group_('RequestTargets', 'roomId', s.roomId).forEach(function (tg) { if (ids[tg.requestId] && tg.status === 'included' && tg.sessionId === s.id) update_('RequestTargets', tg, { status: 'received', sessionId: '' }); });
  }
  remove_('Topics', function (tp) { return tp.sessionId === s.id; });
  remove_('Live', function (o) { return o.sessionId === s.id; });
  remove_('Sessions', function (o) { return o === s; });
  cdel_('live:' + s.id); cdel_('hb:' + s.id); cdel_('wait:' + s.id);
  return true;
}

// ---------- 참여 인원 (CacheService) ----------
// 기도 시간마다 { 사용자 id: 마지막으로 온 ms } 를 캐시에 둔다. 캐시는 구글이 비울 수 있어 마친 뒤의 인원은 Live 탭에도 적는다.
function hbMap_(sessionId) { return cget_('hb:' + sessionId) || {}; }
function countRecent_(map, now) { var n = 0; for (var k in map) if (now - map[k] <= PEOPLE_WINDOW_MS) n++; return n; }
function hbCount_(sessionId, now) { return countRecent_(hbMap_(sessionId), now); }
function hbTotal_(sessionId) { var n = 0, m = hbMap_(sessionId); for (var k in m) n++; return n; }
function hbCounts_(ids, now) {
  var out = {};
  if (!ids.length) return out;
  var all = {};
  try { all = cache_().getAll(ids.map(function (id) { return 'hb:' + id; })) || {}; } catch (e) { all = {}; }
  ids.forEach(function (id) { var m = {}; try { m = JSON.parse(all['hb:' + id] || '{}'); } catch (e) {} out[id] = countRecent_(m, now); });
  return out;
}
// 잠그지 않는다. 두 사람의 소식이 겹치면 한쪽이 잠깐 빠질 수 있지만 몇 초 뒤 다음 heartbeat 로 되돌아온다.
// (몇 초마다 오는 요청마다 잠그면 시트에 쓰는 요청과 서로 기다리게 된다.)
function hbWrite_(sessionId, change) { var m = hbMap_(sessionId); change(m); cput_('hb:' + sessionId, m, 21600); }
function hbTouch_(sessionId, userId, now) { hbWrite_(sessionId, function (m) { m[userId] = now; }); }

// ---------- 기도 시간 진행 ----------
// 낭독이 끝난 항목은 읽을 때 계산해서 다음으로 넘긴다(따로 도는 서버가 없으므로). 마지막 항목에서는 멈춘다.
function normLive_(L, now) {
  var durs = L.durations || [], i = L.index || 0, st = L.startedAt || now, ref = L.pausedAt || now;
  if (L.status === 'live') while (i < durs.length - 1 && ref - st >= durs[i] * 1000) { st += durs[i] * 1000; i++; }
  return { index: i, startedAt: st };
}
function liveState_(sessionId, L, now) {
  if (!L || !L.status) return { serverNow: Date.now(), status: 'scheduled', startedAt: null, pausedAt: null, index: 0, people: hbCount_(sessionId, now), amen: 0, voiceOn: false };
  if (L.status === 'ended') return { serverNow: Date.now(), status: 'ended', startedAt: L.startedAt || null, pausedAt: null, index: L.index || 0, people: L.people || 1, amen: L.amen || 0, voiceOn: false };
  var n = normLive_(L, now);
  return { serverNow: Date.now(), status: 'live', startedAt: n.startedAt, pausedAt: L.pausedAt || null, index: n.index, people: hbCount_(sessionId, now), amen: L.amen || 0, voiceOn: rtcOn_(sessionId, now) };
}
// 진행 중인 기도 시간은 캐시에도 둔다. 몇 초마다 오는 getLive / heartbeat 가 시트를 읽지 않게 하려는 것이다.
function liveCache_(roomId, L) {
  if (L && L.status === 'live') cput_('live:' + L.sessionId, { roomId: roomId, sessionId: L.sessionId, status: 'live', beganAt: L.beganAt, index: L.index, startedAt: L.startedAt, pausedAt: L.pausedAt, amen: L.amen, people: L.people, durations: L.durations }, 300);
  else if (L) cdel_('live:' + L.sessionId);
}
function finishAt_(L) {
  var total = 0; (L.durations || []).forEach(function (d) { total += Number(d) || 0; });
  return Math.max(L.beganAt || 0, L.startedAt || 0, L.pausedAt || 0) + total * 1000;
}
function isStale_(L, now) { return L.status === 'live' && now > finishAt_(L) + STALE_LIVE_MS; }
// 방장이 마치기를 잊은 기도 시간을 읽는 길에 마친다
function sweepStale_(now) {
  if (!rows_('Live').some(function (L) { return isStale_(L, now); })) return;
  try {
    withLock_(function () {
      RUN.tables = {};
      rows_('Live').slice().forEach(function (L) {
        if (!isStale_(L, now)) return;
        var s = find_('Sessions', 'id', L.sessionId);
        if (s) endSession_(s, L, finishAt_(L), now); else update_('Live', L, { status: 'ended', endedAt: now });
      });
      SpreadsheetApp.flush();
    });
  } catch (e) { if (!(e && e.isApp)) throw e; }      // 잠금을 못 잡았으면 다음에 읽는 사람이 마친다
  RUN.tables = {};
}
// 마침: 상태를 ended 로, 담긴 신청을 'prayed' 로, 반복이면 다음 회차를 새 줄로 만든다
function endSession_(s, L, at, now) {
  var people = Math.max(1, L.people || 0, hbTotal_(s.id)), n = normLive_(L, at);
  update_('Live', L, { status: 'ended', index: n.index, startedAt: n.startedAt, pausedAt: null, people: people, endedAt: at });
  cdel_('live:' + s.id);
  var ids = reqIdSet_(s.id);
  group_('RequestTargets', 'roomId', s.roomId).forEach(function (tg) {
    if (ids[tg.requestId] && tg.status === 'included') update_('RequestTargets', tg, { status: 'prayed', sessionId: s.id, prayedAt: iso_(at), people: people });
  });
  if (isRepeat_(s)) {
    var next = { id: newId_('s'), roomId: s.roomId, startAt: iso_(nextOccAfter_(startMs_(s), s.repeatDays, Math.max(now, startMs_(s)))), repeatDays: s.repeatDays,
      alarmBeforeMin: s.alarmBeforeMin, createdBy: s.createdBy, createdAt: iso_(now), postedAt: '' };
    var topics = topicsOf_(s.id).map(function (tp) {      // 기도 제목과 낭독은 이어 가고, 이미 기도한 신청은 떼어 낸다
      return { id: newId_('t'), sessionId: next.id, order: tp.order, title: tp.title, body: tp.body, requestIds: [], readingKind: tp.readingKind, audioId: tp.audioId, durationSec: tp.durationSec };
    });
    insert_('Sessions', [next]);
    insert_('Topics', topics);
  }
}
function liveRead_(ctx, sessionId, beat) {
  var sid = str_(sessionId), now = ctx.now;
  if (!sid || sid.length > 60) fail_('없는 기도 시간입니다');
  var c = cget_('live:' + sid);
  if (c && c.status === 'live' && !isStale_(c, now)) {      // 빠른 길: 시트를 읽지 않는다
    needMemberFast_(ctx, c.roomId);
    if (beat) hbTouch_(sid, ctx.user.id, now);
    return liveState_(sid, c, now);
  }
  var w = c ? null : cget_('wait:' + sid);
  if (w && w.roomId) {                                       // 시작을 기다리는 동안에도 시트를 읽지 않는다 (시작하면 이 표시를 지운다)
    needMemberFast_(ctx, w.roomId);
    if (beat) hbTouch_(sid, ctx.user.id, now);
    return liveState_(sid, null, now);
  }
  sweepStale_(now);
  var s = needSession_(sid); needMember_(ctx, s.roomId);
  var L = liveRow_(s.id);
  if (beat && !(L && L.status === 'ended')) hbTouch_(s.id, ctx.user.id, now);
  liveCache_(s.roomId, L);
  if (!L) cput_('wait:' + s.id, { roomId: s.roomId }, 20);
  return liveState_(s.id, L, now);
}
function actGetLive_(ctx, sessionId) { return liveRead_(ctx, sessionId, false); }
function actHeartbeat_(ctx, sessionId) { return liveRead_(ctx, sessionId, true); }
function actAmen_(ctx, sessionId) {
  var sid = str_(sessionId), now = ctx.now;
  if (!sid || sid.length > 60) fail_('없는 기도 시간입니다');
  var c = cget_('live:' + sid), roomId;
  if (c && c.status === 'live') { needMemberFast_(ctx, c.roomId); roomId = c.roomId; }
  else { var s = needSession_(sid); needMember_(ctx, s.roomId); roomId = s.roomId; }
  var L = liveRow_(sid);
  if (!L || L.status !== 'live') fail_('기도 시간이 열려 있을 때 누를 수 있습니다');
  update_('Live', L, { amen: (L.amen || 0) + 1 });
  liveCache_(roomId, L);
  return liveState_(sid, L, now);
}
function actLiveAction_(ctx, sessionId, action) {
  var s = needSession_(sessionId), now = ctx.now;
  needOwner_(ctx, needRoom_(s.roomId));
  action = str_(action);
  if (['start', 'pause', 'resume', 'next', 'prev', 'end'].indexOf(action) < 0) fail_('알 수 없는 진행 명령입니다');
  var L = liveRow_(s.id), status = L ? L.status : 'scheduled';
  if (action === 'start') {
    if (status === 'ended') fail_('이미 마친 기도 시간입니다');
    if (status !== 'live') {
      var t = effStart_(s, null, now);
      if (t !== startMs_(s)) update_('Sessions', s, { startAt: iso_(t) });
      L = { sessionId: s.id, status: 'live', beganAt: now, index: 0, startedAt: now, pausedAt: null, amen: 0, people: 0, durations: durations_(s, t, now), endedAt: null };
      insert_('Live', [L]);
      cdel_('wait:' + s.id);
      hbWrite_(s.id, function (m) { for (var k in m) if (now - m[k] > PEOPLE_WINDOW_MS) delete m[k]; });   // 기다리던 사람만 남기고 새로 센다
    }
    liveCache_(s.roomId, L);
    return liveState_(s.id, L, now);
  }
  if (action === 'end' && status === 'ended') return liveState_(s.id, L, now);
  if (status !== 'live') fail_('먼저 기도를 시작해 주세요');
  if (action === 'end') { endSession_(s, L, now, now); return liveState_(s.id, L, now); }
  var n = normLive_(L, now), last = Math.max(0, (L.durations || []).length - 1);
  var p = { index: n.index, startedAt: n.startedAt, people: Math.max(L.people || 0, hbCount_(s.id, now)) };
  if (action === 'pause') { if (!L.pausedAt) p.pausedAt = now; }
  else if (action === 'resume') { if (L.pausedAt) { p.startedAt = n.startedAt + (now - L.pausedAt); p.pausedAt = null; } }
  else if (action === 'next') { if (n.index < last) { p.index = n.index + 1; p.startedAt = now; if (L.pausedAt) p.pausedAt = now; } }
  else { if (n.index > 0) p.index = n.index - 1; p.startedAt = now; if (L.pausedAt) p.pausedAt = now; }
  update_('Live', L, p);
  liveCache_(s.roomId, L);
  return liveState_(s.id, L, now);
}

// ---------- 음성 (구글 드라이브) ----------
function actSaveAudio_(ctx, x) {
  x = x || {};
  var u = find_('Users', 'id', ctx.user.id);
  if (!(u && u.isPastor) && !group_('Rooms', 'ownerId', ctx.user.id).length) fail_('방장이나 목사님만 음성을 올릴 수 있습니다');
  var b64 = typeof x.base64 === 'string' ? x.base64 : '', type = str_(x.mimeType) || 'audio/webm';
  if (!b64) fail_('음성이 비어 있습니다. 다시 녹음해 주세요');
  if (!/^(audio\/[a-z0-9.+-]+|video\/(webm|mp4))(\s*;.*)?$/i.test(type) || type.length > 100) fail_('음성 파일만 올릴 수 있습니다');
  if (b64.length * 0.75 > MAX_AUDIO_BYTES) fail_('음성이 너무 깁니다. ' + Math.round(MAX_AUDIO_BYTES / 1048576) + 'MB 안쪽으로 올려 주세요');
  var folderId = prop_('AUDIO_FOLDER_ID');
  if (!folderId) fail_(MSG_SETUP);
  var bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { fail_('음성을 읽지 못했습니다. 다시 녹음해 주세요'); }
  var base = type.split(';')[0].trim().toLowerCase(), id = newId_('au');
  var ext = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/mp4': 'm4a', 'video/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav' }[base] || 'bin';
  var file = DriveApp.getFolderById(folderId).createFile(Utilities.newBlob(bytes, base, id + '.' + ext));   // 올리는 동안은 잠그지 않는다
  var row = { id: id, fileId: file.getId(), mimeType: type, durationSec: num_(x.durationSec, 0, 86400, 0), size: bytes.length, ownerId: ctx.user.id, createdAt: iso_(Date.now()) };
  withLock_(function () { RUN.tables = {}; insert_('Audio', [row]); SpreadsheetApp.flush(); });
  return { audioId: id };
}
function actGetAudio_(ctx, audioId) {
  var a = find_('Audio', 'id', str_(audioId));
  if (!a) fail_('음성을 찾지 못했습니다');
  var bytes;
  try { bytes = DriveApp.getFileById(a.fileId).getBlob().getBytes(); } catch (e) { fail_('음성 파일을 읽지 못했습니다'); }
  return { base64: Utilities.base64Encode(bytes), mimeType: a.mimeType || 'audio/webm', durationSec: a.durationSec || 0 };
}

// ---------- 교회 전체 ----------
function gatheringView_(g) { return { id: g.id, type: g.type, name: g.name, days: g.days || [], time: g.time, alarmBeforeMin: g.alarmBeforeMin || 0, on: !!g.on }; }
function sermonView_(s) {
  return { id: s.id, type: s.type, title: s.title, scripture: s.scripture, text: s.text, audioId: s.audioId, durationSec: s.durationSec || 0, youtubeUrl: s.youtubeUrl, date: s.date, authorName: userName_(s.authorId) || '목사님' };
}
function actGetChurch_(ctx) {
  var now = ctx.now;
  return {
    gatherings: rows_('Gatherings').filter(function (g) { return g.id; }).map(gatheringView_),
    themes: rows_('Themes').filter(function (t) { return t.id; }).sort(function (a, b) { return UNITS.indexOf(a.unit) - UNITS.indexOf(b.unit) || (a.periodKey < b.periodKey ? -1 : 1); }).map(function (t) { return themeView_(t, now); }),
    sermons: rows_('Sermons').filter(function (s) { return s.id; }).sort(function (a, b) { return Date.parse(b.date) - Date.parse(a.date); }).map(sermonView_)
  };
}
function actSaveGathering_(ctx, x) {
  needPastor_(ctx); x = x || {};
  var g = x.id ? find_('Gatherings', 'id', str_(x.id)) : null;
  var name = cap_(str_(x.name !== undefined ? x.name : (g && g.name)), 40, '모임 이름');
  if (!name) fail_('모임 이름을 적어 주세요');
  var p = g ? { name: name } : { id: newId_('g'), type: cap_(str_(x.type), 40, '모임 종류') || name, name: name, days: [], time: '19:00', alarmBeforeMin: 30, on: true };
  if (x.days !== undefined) p.days = days_(x.days);
  if (x.time !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(str_(x.time))) fail_('시간을 정해 주세요'); p.time = str_(x.time); }
  if (x.alarmBeforeMin !== undefined) p.alarmBeforeMin = Math.round(num_(x.alarmBeforeMin, 0, 1440, 0));
  if (x.on !== undefined) p.on = !!x.on;
  if (g) update_('Gatherings', g, p); else { g = p; insert_('Gatherings', [g]); }
  return gatheringView_(g);
}
function actSaveSermon_(ctx, x) {
  needPastor_(ctx); x = x || {};
  var title = cap_(str_(x.title), 100, '설교 제목');
  if (!title) fail_('설교 제목을 적어 주세요');
  var url = youtube_(x.youtubeUrl), text = cap_(str_(x.text), 20000, '설교 글'), audioId = str_(x.audioId);
  if (!text && !audioId && !url) fail_('글, 음성, 유튜브 가운데 하나는 넣어 주세요');
  if (audioId && !find_('Audio', 'id', audioId)) fail_('음성을 찾지 못했습니다. 다시 녹음해 주세요');
  var dateMs = hasVal_(x.date) ? timeMs_(x.date) : ctx.now;
  if (isNaN(dateMs)) dateMs = ctx.now;
  var p = { type: cap_(str_(x.type), 40, '설교 종류') || 'daily', title: title, scripture: cap_(str_(x.scripture), 100, '본문 말씀'), text: text, audioId: audioId,
    durationSec: num_(x.durationSec, 0, 86400, 0), youtubeUrl: url, date: iso_(dateMs) };
  var s = x.id ? find_('Sermons', 'id', str_(x.id)) : null;
  if (s) update_('Sermons', s, p);
  else { s = p; s.id = newId_('sm'); s.authorId = ctx.user.id; s.createdAt = iso_(ctx.now); insert_('Sermons', [s]); }
  return sermonView_(s);
}
function actDeleteSermon_(ctx, sermonId) { needPastor_(ctx); remove_('Sermons', function (o) { return o.id === str_(sermonId) && !!o.id; }); return true; }
function actSaveTheme_(ctx, x) {
  needPastor_(ctx); x = x || {};
  var unit = str_(x.unit), key = str_(x.periodKey), title = cap_(str_(x.title), 100, '주제');
  if (UNITS.indexOf(unit) < 0 || !key) fail_('어느 기간의 주제인지 골라 주세요');
  var m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(key);
  if (!m || (unit === 'year' && m[2]) || (unit === 'month' && (!m[2] || m[3])) || (unit === 'week' && !m[3])) fail_('어느 기간의 주제인지 골라 주세요');
  if (unit === 'week') key = periodKeys_(localToMs_(+m[1], +m[2], +m[3], 12, 0)).week;       // 그 주 월요일로 맞춘다
  if (!title) fail_('주제를 적어 주세요');
  var same = null;
  rows_('Themes').forEach(function (o) { if (o.id && o.unit === unit && o.periodKey === key) same = o; });   // 같은 기간은 하나만: 있으면 덮어쓴다
  var th = same || (x.id ? find_('Themes', 'id', str_(x.id)) : null), rd = readingIn_(x.reading);
  var p = { unit: unit, periodKey: key, title: title, body: cap_(str_(x.body), 5000, '기도문'), readingKind: rd.readingKind, audioId: rd.audioId, durationSec: rd.durationSec, updatedAt: iso_(ctx.now) };
  if (th) update_('Themes', th, p); else { th = p; th.id = newId_('th'); insert_('Themes', [th]); }
  return themeView_(th, ctx.now);
}
function actDeleteTheme_(ctx, themeId) { needPastor_(ctx); remove_('Themes', function (o) { return o.id === str_(themeId) && !!o.id; }); return true; }

// ---------- 알림 목록 (저장하지 않고 읽을 때 만든다. 휴대폰으로 보내는 알람은 아직 없다) ----------
// ---------- 방장 음성 (WebRTC 신호) ----------
// 소리는 브라우저끼리 직접 흐른다. 여기는 연결을 맺는 짧은 글(신호)만 잠깐 맡아 둔다. 시트에는 적지 않고 캐시에만 둔다.
//   state      { on, hostId, seen }                 방장이 보내는 중인가. 방장이 rtcPoll 을 부를 때마다 seen 을 새로 적는다
//   box:<받는이> { seq, list:[{ seq, at }] }         받는이는 'host' 또는 사용자 id
//   m:<받는이>:<seq>  { seq, from, fromName, type, tag, data }
function rtcKey_(sid, part) { return 'rtc:' + sid + ':' + part; }
function rtcOn_(sid, now) { var st = cget_(rtcKey_(sid, 'state')); return !!(st && st.on && now - (st.seen || 0) < RTC_HOST_QUIET_MS); }
function rtcPut_(sid, who, msg, now) {
  var box = cget_(rtcKey_(sid, 'box:' + who)) || { seq: 0, list: [] };
  var seq = Math.max((box.seq || 0) + 1, now);          // 상자가 지워졌다 다시 생겨도 번호가 뒤로 가지 않게 시각을 쓴다
  msg.seq = seq;
  cput_(rtcKey_(sid, 'm:' + who + ':' + seq), msg, RTC_MSG_TTL);
  box.seq = seq;
  box.list = (box.list || []).filter(function (e) { return now - e.at < RTC_MSG_TTL * 1000; }).slice(-80);
  box.list.push({ seq: seq, at: now });
  cput_(rtcKey_(sid, 'box:' + who), box, RTC_MSG_TTL);
  return seq;
}
function rtcTake_(sid, who, after) {
  var box = cget_(rtcKey_(sid, 'box:' + who)), out = [];
  if (!box || !box.list) return out;
  box.list.forEach(function (e) { if (e.seq > after) { var m = cget_(rtcKey_(sid, 'm:' + who + ':' + e.seq)); if (m) out.push(m); } });
  return out;
}
function actRtcSend_(ctx, sessionId, p) {
  var s = needSession_(sessionId), room = needRoom_(s.roomId), owner = room.ownerId === ctx.user.id, now = ctx.now;
  if (!membership_(room.id, ctx.user.id)) fail_('이 방을 등록한 사람만 할 수 있습니다');
  p = p || {};
  var type = str_(p.type), to = str_(p.to), tag = str_(p.tag).slice(0, 16), data = typeof p.data === 'string' ? p.data : '';
  if (data.length > RTC_SDP_MAX) fail_('연결 신호가 너무 깁니다');
  if (type === 'on' || type === 'off') {
    if (!owner) fail_('방장만 음성을 보낼 수 있습니다');
    if (type === 'on') {
      var L = liveRow_(s.id);
      if (!L || L.status !== 'live') fail_('기도 시간이 진행 중일 때만 음성을 보낼 수 있습니다');
      cput_(rtcKey_(s.id, 'state'), { on: true, hostId: ctx.user.id, seen: now }, RTC_STATE_TTL);
    } else cdel_(rtcKey_(s.id, 'state'));
    return { voiceOn: type === 'on' };
  }
  if (type === 'offer' || (type === 'bye' && !owner)) {
    if (type === 'offer') {
      if (!rtcOn_(s.id, now)) fail_('방장이 음성 보내기를 멈췄습니다', 'voice-off');
      if (!data) fail_('연결 신호가 비어 있습니다');
    }
    rtcPut_(s.id, 'host', { from: ctx.user.id, fromName: ctx.user.name || '', type: type, tag: tag, data: data }, now);
    return { voiceOn: true };
  }
  if (type === 'answer' || type === 'bye') {
    if (!owner) fail_('방장만 할 수 있습니다');
    if (!to || !membership_(room.id, to)) fail_('받는 사람을 찾지 못했습니다');
    rtcPut_(s.id, to, { from: 'host', fromName: '', type: type, tag: tag, data: data }, now);
    return { voiceOn: true };
  }
  fail_('알 수 없는 신호입니다');
}
function actRtcPoll_(ctx, sessionId, o) {
  var s = needSession_(sessionId), room = needRoom_(s.roomId), now = ctx.now, after = Number(o && o.after) || 0;
  needMemberFast_(ctx, room.id);
  var asHost = !!(o && o.as === 'host') && room.ownerId === ctx.user.id;
  if (asHost) {                                          // 방장이 살아 있다는 표시를 새로 적는다
    var st = cget_(rtcKey_(s.id, 'state'));
    if (st && st.on) { st.seen = now; cput_(rtcKey_(s.id, 'state'), st, RTC_STATE_TTL); }
  }
  return { voiceOn: rtcOn_(s.id, now), msgs: rtcTake_(s.id, asHost ? 'host' : ctx.user.id, after) };
}

// ---------- 채팅 ----------
// 방마다 하나. 그 방을 등록한 사람만 읽고 쓴다. 밀어 주지 않으므로 화면이 몇 초마다 listChat 을 부른다.
// 자주 불리므로 방의 최근 글을 캐시에 두고, 캐시가 없을 때만 시트를 읽는다.
function chatRows_(roomId) { return group_('Chat', 'roomId', roomId).slice(-CHAT_PAGE).map(function (m) { return { id: m.id, userId: m.userId, userName: m.userName, text: m.text, createdAt: m.createdAt }; }); }
function chatRecent_(roomId) {
  var hit = cget_('chat:' + roomId);
  if (hit && Array.isArray(hit.list)) return hit.list;
  var list = chatRows_(roomId);
  cput_('chat:' + roomId, { list: list }, 21600);
  return list;
}
function chatView_(ctx, roomId, m) { return { id: m.id, roomId: roomId, userName: m.userName, text: m.text, createdAt: m.createdAt, mine: m.userId === ctx.user.id }; }
function chatMember_(ctx, roomId) {
  var r = needRoom_(roomId);
  if (cget_('mem:' + r.id + ':' + ctx.user.id) !== 1 && !membership_(r.id, ctx.user.id)) fail_('이 방을 등록한 사람만 채팅할 수 있습니다');
  cput_('mem:' + r.id + ':' + ctx.user.id, 1, 600);
  return r;
}
function actListChat_(ctx, roomId, o) {
  var r = chatMember_(ctx, roomId), list = chatRecent_(r.id), after = o && o.after ? str_(o.after) : '';
  if (after) { for (var i = 0; i < list.length; i++) if (list[i].id === after) { list = list.slice(i + 1); break; } }
  return list.map(function (m) { return chatView_(ctx, r.id, m); });
}
function actSendChat_(ctx, roomId, text) {
  var r = needRoom_(roomId);
  if (!membership_(r.id, ctx.user.id)) fail_('이 방을 등록한 사람만 채팅할 수 있습니다');
  text = str_(text);
  if (!text) fail_('보낼 글을 적어 주세요');
  cap_(text, 200, '글');
  var m = { id: newId_('ch'), roomId: r.id, userId: ctx.user.id, userName: ctx.user.name || '이름 없음', text: text, createdAt: iso_(ctx.now) };
  insert_('Chat', [m]);
  var all = group_('Chat', 'roomId', r.id);
  if (all.length > CHAT_KEEP + 50) {           // 넘칠 때만 한꺼번에 덜어 낸다
    var keep = {}; all.slice(-CHAT_KEEP).forEach(function (x) { keep[x.id] = 1; });
    remove_('Chat', function (x) { return x.roomId === r.id && !keep[x.id]; });
  }
  cput_('chat:' + r.id, { list: chatRows_(r.id) }, 21600);
  return chatView_(ctx, r.id, m);
}

function actListAlerts_(ctx) {
  var now = ctx.now, out = [];
  group_('Memberships', 'userId', ctx.user.id).forEach(function (m) {
    var r = find_('Rooms', 'id', m.roomId); if (!r) return;
    group_('Sessions', 'roomId', r.id).forEach(function (s) {
      var L = liveRow_(s.id), start = effStart_(s, L, now), topics = topicsOf_(s.id), n = topics.length;
      var what = n ? topics[0].title + (n > 1 ? ' 외 ' + (n - 1) + '개' : '') : '교회 기도 주제', when = mdhm_(start);
      var posted = s.postedAt ? Date.parse(s.postedAt) : NaN;
      if (n && posted <= now && posted > now - 7 * DAY) out.push({ id: 'a-t-' + s.id, kind: 'topic', title: r.name + '에 새 기도 제목이 올라왔습니다', body: when + '에 함께 기도합니다 · ' + what, at: s.postedAt, roomId: r.id, sessionId: s.id, sermonId: null });
      if (L && L.status === 'ended') {
        var endedAt = L.endedAt || start;
        if (endedAt > now - 14 * DAY) out.push({ id: 'a-e-' + s.id, kind: 'session', title: r.name + ' 기도를 마쳤습니다', body: (L.people || 1) + '명이 함께 기도했습니다', at: iso_(endedAt), roomId: r.id, sessionId: s.id, sermonId: null });
        return;
      }
      var before = m.alarmOn ? (m.alarmBeforeMin || 0) : (s.alarmBeforeMin || 0), fire = start - before * MIN;
      if (fire <= now + DAY) out.push({ id: 'a-s-' + s.id, kind: 'session', title: L && L.status === 'live' ? r.name + ' 기도가 열려 있습니다' : (before ? before + '분 전 알림 · ' : '') + r.name + ' 기도 ' + when, body: what, at: iso_(fire), roomId: r.id, sessionId: s.id, sermonId: null });
    });
    group_('Notices', 'roomId', r.id).forEach(function (nt) {
      if (nt.notify) out.push({ id: 'a-n-' + nt.id, kind: 'notice', title: r.name + ' 공지 · ' + nt.title, body: nt.body, at: nt.createdAt, roomId: r.id, sessionId: null, sermonId: null });
    });
  });
  rows_('Sermons').forEach(function (sm) {
    if (!sm.id) return;
    var g = find_('Gatherings', 'type', sm.type), who = userName_(sm.authorId) || '목사님';
    out.push({ id: 'a-m-' + sm.id, kind: 'sermon', title: (g ? g.name : sm.type) + ' · ' + sm.title, body: (sm.scripture ? sm.scripture + ' · ' : '') + who, at: sm.date, roomId: null, sessionId: null, sermonId: sm.id });
  });
  return out.sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); }).slice(0, 100);
}

// ---------- 처음 한 번: 탭과 머리줄, 음성 폴더 ----------
function setup() {
  RUN = { tables: {}, ss: null, props: null, tz: null };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트의 [확장 프로그램 > Apps Script] 로 연 편집기에서 실행해 주세요.');
  var props = PropertiesService.getScriptProperties(), log = [];
  props.setProperty('SHEET_ID', ss.getId());
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name), made = !sh;
    if (!sh) sh = ss.insertSheet(name);
    var want = cols_(name).map(function (c) { return c[0]; }), lastCol = sh.getLastColumn();
    var header = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (x) { return String(x); }) : [];
    var missing = want.filter(function (c) { return header.indexOf(c) < 0; });
    if (missing.length) {
      var need = header.length + missing.length, maxC = sh.getMaxColumns();
      if (need > maxC) sh.insertColumnsAfter(maxC, need - maxC);
      sh.getRange(1, header.length + 1, 1, missing.length).setNumberFormat('@').setValues([missing]);
    }
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@');     // 모든 칸을 '일반 텍스트'로
    sh.getRange(1, 1, 1, sh.getMaxColumns()).setFontWeight('bold');
    sh.setFrozenRows(1);
    log.push((made ? '만듦' : '확인') + ' · ' + name + (missing.length && !made ? ' (열 추가: ' + missing.join(', ') + ')' : ''));
  });
  if (!props.getProperty('AUDIO_FOLDER_ID')) {
    props.setProperty('AUDIO_FOLDER_ID', DriveApp.createFolder('함께 기도해요 음성').getId());
    log.push('만듦 · 드라이브 폴더 "함께 기도해요 음성"');
  }
  // 교회 모임 네 가지를 꺼 둔 채로 넣어 둔다. 요일과 시간은 기획서의 예시이니 목사님이 고친 뒤 켠다.
  RUN = { tables: {}, ss: ss, props: null, tz: null };
  if (!rows_('Gatherings').some(function (g) { return g.id; })) {
    insert_('Gatherings', [
      { id: newId_('g'), type: 'daily', name: '매일 묵상', days: [0, 1, 2, 3, 4, 5, 6], time: '06:00', alarmBeforeMin: 0, on: false },
      { id: newId_('g'), type: 'wed', name: '수요예배', days: [3], time: '19:30', alarmBeforeMin: 30, on: false },
      { id: newId_('g'), type: 'fri', name: '금요기도회', days: [5], time: '21:00', alarmBeforeMin: 30, on: false },
      { id: newId_('g'), type: 'sun', name: '주일예배 준비', days: [0], time: '10:20', alarmBeforeMin: 40, on: false }
    ]);
    log.push('넣음 · 교회 모임 네 가지 (꺼 둠)');
  }
  if (!props.getProperty('CHURCH_CODE')) log.push('남은 일 · 스크립트 속성에 CHURCH_CODE(교회 코드)를 넣어 주세요');
  SpreadsheetApp.flush();
  Logger.log('함께 기도해요 준비 끝\n' + log.join('\n'));
  return log;
}

// ---------- 구글 안에서만 확인할 수 있는 것들을 시험한다. 결과는 실행 로그에 나온다 ----------
function selfCheck() {
  RUN = { tables: {}, ss: null, props: null, tz: null };
  var out = [];
  function check(name, fn) {
    try { var r = fn(); out.push((r === true ? '통과' : '실패') + ' · ' + name + (r === true ? '' : ' · ' + r)); }
    catch (e) { out.push('실패 · ' + name + ' · ' + e); }
  }
  check('글이 바뀌지 않고 시트에 저장되는지 (=, +, -, 날짜, 시각, 숫자처럼 보이는 글)', function () {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('_check') || ss.insertSheet('_check');
    var samples = ['=1+1', '+82 10', '- 첫째', "'따옴표", '@이름', '2026-12', '2026', '05:30', '0012', 'TRUE', '2026-11-30T05:30:00+09:00', '[0,1,2]'];
    var data = samples.map(function (v) { return [cellOut_('s', v)]; });
    sh.getRange(1, 1, data.length, 1).setNumberFormat('@').setValues(data);
    SpreadsheetApp.flush();
    var back = sh.getRange(1, 1, data.length, 1).getValues().map(function (r) { return cellIn_('s', r[0]); });
    ss.deleteSheet(sh);
    return JSON.stringify(back) === JSON.stringify(samples) ? true : '돌아온 값 ' + JSON.stringify(back);
  });
  check('시각 계산 (시간대 ' + tz_() + ')', function () {
    var ms = Date.UTC(2026, 10, 29, 20, 30), k = periodKeys_(ms);
    if (tz_() !== 'Asia/Seoul') return iso_(ms).length === 25 ? true : iso_(ms);
    return iso_(ms) === '2026-11-30T05:30:00+09:00' && k.week === '2026-11-30' && k.month === '2026-11' && localToMs_(2026, 11, 30, 5, 30) === ms ? true : iso_(ms) + ' ' + JSON.stringify(k);
  });
  check('드라이브에 음성 저장하고 다시 읽기', function () {
    var id = prop_('AUDIO_FOLDER_ID'); if (!id) return 'AUDIO_FOLDER_ID 가 없습니다. setup 을 먼저 실행해 주세요';
    var bytes = Utilities.base64Decode('AAECAwQFBgcICQ==');
    var file = DriveApp.getFolderById(id).createFile(Utilities.newBlob(bytes, 'audio/webm', '_check.webm'));
    var back = Utilities.base64Encode(DriveApp.getFileById(file.getId()).getBlob().getBytes());
    file.setTrashed(true);
    return back === 'AAECAwQFBgcICQ==' ? true : '돌아온 값 ' + back;
  });
  check('캐시와 잠금', function () {
    var c = CacheService.getScriptCache(); c.put('_check', 'x', 60);
    var all = c.getAll(['_check']), lock = LockService.getScriptLock();
    lock.waitLock(5000); lock.releaseLock(); c.remove('_check');
    return all && all._check === 'x' ? true : '캐시 값이 돌아오지 않음';
  });
  check('탭과 머리줄', function () { Object.keys(SCHEMA).forEach(function (n) { table_(n); }); return true; });
  check('교회 코드(CHURCH_CODE)', function () { return prop_('CHURCH_CODE') ? true : '스크립트 속성에 아직 없습니다'; });
  Logger.log('함께 기도해요 확인 결과\n' + out.join('\n'));
  return out;
}
