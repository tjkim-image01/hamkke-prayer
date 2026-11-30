/* 구글 앱스 스크립트를 Node 로 흉내 내는 최소한의 가짜 환경.
   Code.gs 를 그대로 읽어 들여 doPost / setup 을 돌린다. 모든 자료는 메모리에만 있다.
   일부러 실제보다 엄하게 만든 곳:
     - 시트 범위가 줄·열 수를 넘으면 오류
     - 잠금을 잡은 채 또 잡으면 오류
     - '일반 텍스트' 서식이 아닌 칸에 글을 쓰거나, 수식처럼 보이는 글을 따옴표 없이 쓰면 coercions 에 기록
   여기서 통과했다고 실제 구글에서 그대로 된다는 뜻은 아니다. */
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path'), crypto = require('crypto');

function createEnv(opts) {
  opts = opts || {};
  const clock = { now: opts.now || Date.parse('2026-11-30T05:00:00+09:00') };
  const stats = { reads: 0, writes: 0 };
  const coercions = [];

  // ----- 시트 -----
  class Sheet {
    constructor(name) { this.name = name; this.cells = []; this.fmt = []; this.maxRows = 1000; this.maxCols = 26; this.frozen = 0; }
    getName() { return this.name; }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    getLastRow() { for (let r = this.cells.length - 1; r >= 0; r--) if ((this.cells[r] || []).some(v => v !== '' && v !== undefined)) return r + 1; return 0; }
    getLastColumn() { let m = 0; this.cells.forEach(row => (row || []).forEach((v, i) => { if (v !== '' && v !== undefined && i + 1 > m) m = i + 1; })); return m; }
    getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getRange(r, c, nr, nc) {
      nr = nr === undefined ? 1 : nr; nc = nc === undefined ? 1 : nc;
      if (!(r >= 1 && c >= 1 && nr >= 1 && nc >= 1) || r + nr - 1 > this.maxRows || c + nc - 1 > this.maxCols) throw new Error('범위가 시트 크기를 벗어남: ' + this.name + ' ' + [r, c, nr, nc].join(','));
      return new Range(this, r, c, nr, nc);
    }
    insertRowsAfter(after, n) { if (after !== this.maxRows) throw new Error('가짜 시트는 맨 끝에만 줄을 더한다'); this.maxRows += n; }
    insertColumnsAfter(after, n) { if (after !== this.maxCols) throw new Error('가짜 시트는 맨 끝에만 열을 더한다'); this.maxCols += n; }
    deleteRow(r) { if (r < 1 || r > this.maxRows) throw new Error('없는 줄'); this.cells.splice(r - 1, 1); this.fmt.splice(r - 1, 1); this.maxRows--; stats.writes++; }
    setFrozenRows(n) { this.frozen = n; }
  }
  class Range {
    constructor(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    getValues() {
      stats.reads++;
      const out = [];
      for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.sh.cells[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); }
      return out;
    }
    setNumberFormat(f) {
      for (let i = 0; i < this.nr; i++) { const row = this.sh.fmt[this.r - 1 + i] || (this.sh.fmt[this.r - 1 + i] = []); for (let j = 0; j < this.nc; j++) row[this.c - 1 + j] = f; }
      return this;
    }
    setFontWeight() { return this; }
    setValue(v) { return this.setValues([[v]]); }
    setValues(vals) {
      if (!Array.isArray(vals) || vals.length !== this.nr || vals.some(row => !Array.isArray(row) || row.length !== this.nc)) throw new Error('setValues: 범위와 자료의 크기가 다름 (' + this.sh.name + ')');
      stats.writes++;
      for (let i = 0; i < this.nr; i++) {
        const row = this.sh.cells[this.r - 1 + i] || (this.sh.cells[this.r - 1 + i] = []);
        for (let j = 0; j < this.nc; j++) row[this.c - 1 + j] = this.coerce(vals[i][j], (this.sh.fmt[this.r - 1 + i] || [])[this.c - 1 + j]);
      }
      return this;
    }
    coerce(v, fmt) {
      if (typeof v !== 'string') { if (v !== '' && v !== null && v !== undefined) coercions.push({ sheet: this.sh.name, why: '글이 아닌 값을 씀', value: v }); return v; }
      if (v.charAt(0) === "'") return v.slice(1);                       // 작은따옴표로 시작하면 그대로 글
      if (v === '') return '';
      if (/^[=+\-@]/.test(v)) { coercions.push({ sheet: this.sh.name, why: '수식처럼 보이는 글을 그대로 씀', value: v }); return '#ERROR!'; }
      if (fmt === '@') return v;
      coercions.push({ sheet: this.sh.name, why: '일반 텍스트 서식이 아닌 칸에 씀', value: v });
      if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
      if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
      if (/^\d{4}-\d{1,2}(-\d{1,2})?$/.test(v) || /^\d{1,2}:\d{2}$/.test(v)) return new Date(0);
      return v;
    }
  }
  const sheets = {};
  const ss = {
    getId() { return 'SHEET_MOCK_ID'; },
    getSheetByName(n) { return Object.prototype.hasOwnProperty.call(sheets, n) ? sheets[n] : null; },
    insertSheet(n) { if (sheets[n]) throw new Error('이미 있는 탭'); sheets[n] = new Sheet(n); return sheets[n]; },
    deleteSheet(sh) { delete sheets[sh.name]; }
  };
  const SpreadsheetApp = { getActiveSpreadsheet() { return opts.noActive ? null : ss; }, openById(id) { if (id !== ss.getId()) throw new Error('없는 시트'); return ss; }, flush() {} };

  // ----- 속성, 잠금, 캐시 -----
  const props = {};
  const scriptProps = { getProperties() { return Object.assign({}, props); }, getProperty(k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; }, setProperty(k, v) { props[k] = String(v); return scriptProps; } };
  const PropertiesService = { getScriptProperties() { return scriptProps; } };

  const lock = { held: false, busy: false, nested: 0,
    waitLock() { if (this.busy) throw new Error('잠금 시간 초과'); if (this.held) { this.nested++; throw new Error('잠금을 잡은 채 또 잡음'); } this.held = true; },
    tryLock() { if (this.busy) return false; if (this.held) { this.nested++; throw new Error('잠금을 잡은 채 또 잡음'); } this.held = true; return true; },
    releaseLock() { this.held = false; } };
  const LockService = { getScriptLock() { return lock; } };

  const cacheData = {};
  const cache = {
    get(k) { chk(k); const e = cacheData[k]; if (!e) return null; if (e.exp <= clock.now) { delete cacheData[k]; return null; } return e.v; },
    put(k, v, ttl) { chk(k); if (typeof v !== 'string') throw new Error('캐시 값은 글이어야 함'); if (opts.noCache) return; cacheData[k] = { v: v, exp: clock.now + (ttl === undefined ? 600 : ttl) * 1000 }; },
    remove(k) { chk(k); delete cacheData[k]; },
    getAll(keys) { const out = {}; keys.forEach(k => { const v = cache.get(k); if (v !== null) out[k] = v; }); return out; },
    clear() { Object.keys(cacheData).forEach(k => delete cacheData[k]); }
  };
  function chk(k) { if (typeof k !== 'string' || !k || k.length > 250) throw new Error('캐시 키가 잘못됨'); }
  const CacheService = { getScriptCache() { return cache; } };

  // ----- 도구 -----
  function signed(buf) { return Array.from(buf, b => (b > 127 ? b - 256 : b)); }      // 앱스 스크립트의 바이트는 -128..127
  function unsigned(bytes) { return Buffer.from(Array.from(bytes, b => (b + 256) % 256)); }
  const Utilities = {
    getUuid() { return crypto.randomUUID(); },
    base64Decode(s) { if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('base64 아님'); return signed(Buffer.from(s, 'base64')); },
    base64Encode(bytes) { return unsigned(bytes).toString('base64'); },
    newBlob(bytes, type, name) { return { getBytes() { return bytes.slice(); }, getContentType() { return type; }, getName() { return name; } }; },
    formatDate(date, tz, pattern) {
      if (pattern !== "yyyy-MM-dd'T'HH:mm:ssZ") throw new Error('가짜 formatDate 는 이 모양만 안다: ' + pattern);
      const ms = date.getTime(), p = {};
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        .formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
      const off = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60000);
      const a = Math.abs(off), two = n => ('0' + n).slice(-2);
      return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second + (off < 0 ? '-' : '+') + two(Math.floor(a / 60)) + two(a % 60);
    }
  };
  const files = {}, folders = {};
  function mkFile(blob) { const id = 'file_' + crypto.randomUUID(); const f = { id, blob, trashed: false, getId() { return id; }, getBlob() { return blob; }, setTrashed(t) { f.trashed = t; return f; } }; files[id] = f; return f; }
  const DriveApp = {
    createFolder(name) { const id = 'folder_' + crypto.randomUUID(); folders[id] = { name, files: [] }; return { getId() { return id; } }; },
    getFolderById(id) { const fo = folders[id]; if (!fo) throw new Error('없는 폴더'); return { createFile(blob) { const f = mkFile(blob); fo.files.push(f.id); return f; } }; },
    getFileById(id) { if (!files[id]) throw new Error('없는 파일'); return files[id]; }
  };
  const ContentService = { MimeType: { JSON: 'JSON', TEXT: 'TEXT' }, createTextOutput(s) { const o = { content: String(s), mime: 'TEXT', setMimeType(m) { o.mime = m; return o; }, getContent() { return o.content; } }; return o; } };
  const logs = [];
  const Logger = { log(x) { logs.push(String(x)); } };
  const errors = [];

  const ctx = vm.createContext({ SpreadsheetApp, PropertiesService, LockService, CacheService, Utilities, DriveApp, ContentService, Logger,
    console: { log() {}, error(x) { errors.push(String(x)); }, warn() {} }, __clock: clock });
  vm.runInContext('Date.now = function () { return __clock.now; };', ctx);
  const file = opts.codePath || path.join(__dirname, '..', 'Code.gs');
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: 'Code.gs' });

  // 화면이 보내는 것과 같은 모양으로 doPost 를 부른다
  function post(action, token, args) {
    const out = ctx.doPost({ postData: { contents: JSON.stringify({ action: action, token: token, args: args || [] }), type: 'text/plain' } });
    if (lock.held) throw new Error('요청이 끝났는데 잠금이 풀리지 않음: ' + action);
    if (out.mime !== 'JSON') throw new Error('응답이 JSON 이 아님');
    return JSON.parse(out.getContent());
  }
  function postRaw(body) { const out = ctx.doPost({ postData: { contents: body } }); return JSON.parse(out.getContent()); }

  return { ctx, clock, stats, coercions, sheets, props, lock, cache, cacheData, files, folders, logs, errors, post, postRaw,
    tick(ms) { clock.now += ms; },
    rows(name) { const sh = sheets[name]; if (!sh) return []; const v = sh.getDataRange().getValues(), h = v[0]; return v.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; }); } };
}

module.exports = { createEnv };
