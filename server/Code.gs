/**
 * 이음제주 매출 앱 - 시트에 읽고 쓰는 부분
 * '이음제주 매출대장' 시트의 [확장 프로그램 > Apps Script]에 붙여 넣어 씁니다.
 * PIN은 이 코드에 적지 않습니다. 시트 메뉴 [매출 앱 > PIN 정하기]에서 정합니다.
 * @OnlyCurrentDoc
 */
const SHEET = '매출대장';
const LISTS = '목록';
const TRASH = '지운 매출';
const TOKEN_DAYS = 180;

// 매출대장의 칸 번호. 상태(13)와 월(16)은 자동 계산이라 절대 쓰지 않습니다.
const COL = {
  date: 1, client: 2, group: 3, item: 4, desc: 5, tax: 6, amount: 7, pay: 8,
  proof: 9, due: 10, paidOn: 11, paid: 12, check: 14, memo: 15
};
const KEYS = Object.keys(COL);
const DATES = ['date', 'due', 'paidOn'];
const NUMS = ['amount', 'paid'];
const TEXTS = { client: 60, desc: 100, memo: 300 };

/* ---------- 시트 메뉴 ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('매출 앱').addItem('PIN 정하기', 'setPin').addToUi();
}

function setPin() {
  const ui = SpreadsheetApp.getUi();
  const a = ui.prompt('매출 앱 PIN 정하기',
    '숫자 6자리 이상으로 적어 주세요.\n새로 정하면 쓰던 휴대폰도 모두 다시 로그인해야 합니다.', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const pin = a.getResponseText().trim();
  if (!/^\d{6,12}$/.test(pin) || /^(\d)\1+$/.test(pin) || '01234567890123'.indexOf(pin) >= 0 || '98765432109876'.indexOf(pin) >= 0) {
    ui.alert('바꾸지 않았습니다. 숫자 6~12자리로, 123456이나 000000처럼 쉬운 번호는 피해 주세요.');
    return;
  }
  const secret = Utilities.getUuid() + Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperties({ secret: secret, pin: hmac_('pin|' + pin, secret), fails: '' });
  ui.alert('PIN을 정했습니다. 앱에서 이 번호로 로그인하세요.');
}

/* ---------- 앱에서 오는 요청 ---------- */
function doGet() {
  return ContentService.createTextOutput('ok');
}

function doPost(e) {
  let out;
  try {
    out = { ok: true, data: handle_(JSON.parse(e.postData.contents)) };
  } catch (err) {
    if (!err.app) console.error(err.stack || err);
    out = { ok: false, error: err.app ? err.message : '잠시 문제가 생겼어요. 다시 해 주세요.', auth: !!err.auth };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(q) {
  if (q.action === 'login') return login_(q.pin);
  checkToken_(q.token);
  switch (q.action) {
    case 'load': return load_();
    case 'add': return locked_(function () { return add_(q.data, q.rid); });
    case 'update': return locked_(function () { return update_(q.row, q.ver, q.data); });
    case 'remove': return locked_(function () { return remove_(q.row, q.ver); });
  }
  fail_('알 수 없는 요청이에요.');
}

function fail_(msg, auth) {
  const e = new Error(msg);
  e.app = true;
  e.auth = !!auth;
  throw e;
}

function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('다른 사람이 저장하고 있어요. 잠시 뒤 다시 해 주세요.');
  try {
    const r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 로그인 ---------- */
function hmac_(text, secret) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret, Utilities.Charset.UTF_8));
}

function login_(pin) {
  return locked_(function () {
    const p = PropertiesService.getScriptProperties();
    const secret = p.getProperty('secret'), saved = p.getProperty('pin');
    if (!secret || !saved) fail_('아직 PIN이 없어요. 매출대장 시트의 [매출 앱 > PIN 정하기]에서 먼저 정해 주세요.');
    // 5번 틀릴 때마다 5분, 10분, 20분… 최대 1시간 기다리게 합니다.
    const f = JSON.parse(p.getProperty('fails') || '{"n":0,"until":0}');
    const wait = f.until - Date.now();
    if (wait > 0) fail_('여러 번 틀려서 잠겼어요. ' + Math.ceil(wait / 60000) + '분 뒤에 다시 해 주세요.');
    if (hmac_('pin|' + String(pin || '').trim(), secret) !== saved) {
      f.n++;
      if (f.n % 5 === 0) f.until = Date.now() + Math.min(60, 5 * Math.pow(2, f.n / 5 - 1)) * 60000;
      p.setProperty('fails', JSON.stringify(f));
      fail_('PIN이 맞지 않아요.');
    }
    if (f.n) p.setProperty('fails', '');
    const exp = String(Date.now() + TOKEN_DAYS * 86400000);
    return { token: exp + '.' + hmac_('token|' + exp + '|' + saved, secret) };
  });
}

function checkToken_(token) {
  const p = PropertiesService.getScriptProperties().getProperties();
  const t = String(token || '').split('.');
  const good = p.secret && p.pin && t.length === 2 && Number(t[0]) > Date.now() &&
    t[1] === hmac_('token|' + t[0] + '|' + p.pin, p.secret);
  if (!good) fail_('다시 로그인해 주세요.', true);
}

/* ---------- 읽기 ---------- */
function book_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_() {
  const s = book_().getSheetByName(SHEET);
  if (!s) fail_("'" + SHEET + "' 탭을 찾을 수 없어요.");
  return s;
}

function readAll_(sh) {
  const tz = book_().getSpreadsheetTimeZone();
  return sh.getRange(2, 1, sh.getMaxRows() - 1, 15).getValues().map(function (v, i) { return toRow_(v, i + 2, tz); });
}

// 구글 쪽 기능을 줄마다 부르면 몇 초씩 걸려서, 되도록 여기서 바로 계산합니다.
let sameTz_ = null;
const dayCache_ = {};
function day_(d, tz) {
  const t = d.getTime();
  if (dayCache_[t]) return dayCache_[t];
  if (sameTz_ === null) sameTz_ = Session.getScriptTimeZone() === tz;
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return dayCache_[t] = sameTz_ ? d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
    : Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}

function mark_(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(36) + '-' + (a >>> 0).toString(36);
}

function toRow_(v, rowNo, tz) {
  const o = {};
  KEYS.forEach(function (k) {
    let x = v[COL[k] - 1];
    if (x instanceof Date) x = day_(x, tz);
    o[k] = NUMS.indexOf(k) >= 0 ? (typeof x === 'number' ? x : '') : String(x);
  });
  const all = KEYS.map(function (k) { return o[k]; });
  const empty = all.every(function (x) { return x === ''; });
  // ver: 이 줄의 내용 지문. 고치거나 지울 때 다른 줄을 건드리지 않도록 확인하는 데 씁니다.
  const ver = empty ? '' : mark_(JSON.stringify(all));
  return Object.assign({ row: rowNo, ver: ver }, o);
}

function lists_() {
  const v = book_().getSheetByName(LISTS).getRange(2, 1, 11, 9).getValues();
  const col = function (i, n) {
    return v.slice(0, n).map(function (r) { return String(r[i]).trim(); }).filter(String);
  };
  return {
    items: v.filter(function (r) { return r[0]; }).map(function (r) { return { name: String(r[0]), tax: String(r[1]) }; }),
    groups: col(4, 3), pays: col(5, 5), proofs: col(6, 5), checks: col(7, 7), taxes: col(8, 2)
  };
}

function load_() {
  return {
    rows: readAll_(sheet_()).filter(function (r) { return r.date !== '' && r.amount !== ''; }),
    lists: lists_()
  };
}

/* ---------- 쓰기 ---------- */
function clean_(d, isNew) {
  const L = lists_(), o = {};
  const pick = {
    item: L.items.map(function (i) { return i.name; }), pay: L.pays,
    group: L.groups, tax: L.taxes, proof: L.proofs.concat(''), check: L.checks.concat('')
  };
  Object.keys(d || {}).forEach(function (k) {
    const x = d[k];
    if (!COL[k]) return;
    if (DATES.indexOf(k) >= 0) {
      const s = String(x || '');
      if (s === '' && k !== 'date') { o[k] = ''; return; }
      const m = /^(20\d\d)-(\d\d)-(\d\d)$/.exec(s);
      const t = m && new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
      if (!t || t.toISOString().slice(0, 10) !== s) fail_('날짜를 다시 확인해 주세요.');
      o[k] = s;
    } else if (NUMS.indexOf(k) >= 0) {
      if (k === 'paid' && (x === '' || x === null)) { o[k] = ''; return; }
      if (typeof x !== 'number' || Math.round(x) !== x || Math.abs(x) > 1e9 || (k === 'amount' && x === 0)) fail_('금액을 다시 확인해 주세요.');
      o[k] = x;
    } else if (TEXTS[k]) {
      o[k] = String(x || '').replace(/\s+/g, ' ').trim().slice(0, TEXTS[k]);
    } else {
      if (pick[k].indexOf(x) < 0) fail_('고를 수 없는 값이에요: ' + String(x).slice(0, 20));
      o[k] = x;
    }
  });
  if (isNew) {
    ['date', 'item', 'amount', 'pay', 'group', 'tax'].forEach(function (k) {
      if (o[k] === undefined) fail_('빠진 내용이 있어요.');
    });
  }
  if (isNew || o.client !== undefined) o.client = o.client || '개인';
  return o;
}

// 글자가 수식이나 날짜로 바뀌지 않게 앞에 ' 를 붙입니다(시트에는 보이지 않음).
function cell_(k, x, tz) {
  if (x === '') return '';
  if (DATES.indexOf(k) >= 0) return Utilities.parseDate(x, tz, 'yyyy-MM-dd');
  if (TEXTS[k]) return "'" + x;
  return x;
}

function write_(sh, rowNo, o, isNew) {
  const tz = book_().getSpreadsheetTimeZone();
  if (isNew) {
    // 새 줄은 한 번에 적습니다(칸마다 적으면 느림). 상태(13)와 월(16)은 건너뜁니다.
    const v = Array(15).fill(''), f = Array(12).fill('@');
    KEYS.forEach(function (k) {
      if (o[k] !== undefined) v[COL[k] - 1] = cell_(k, o[k], tz);
      if (DATES.indexOf(k) >= 0) f[COL[k] - 1] = 'yyyy-mm-dd';
      else if (NUMS.indexOf(k) >= 0) f[COL[k] - 1] = '#,##0';
      else if (COL[k] <= 12) f[COL[k] - 1] = 'General';
    });
    sh.getRange(rowNo, 1, 1, 12).setNumberFormats([f]).setValues([v.slice(0, 12)]);
    sh.getRange(rowNo, 14, 1, 2).setValues([v.slice(13, 15)]);
  } else {
    Object.keys(o).forEach(function (k) {
      const c = sh.getRange(rowNo, COL[k]);
      if (DATES.indexOf(k) >= 0) c.setNumberFormat('yyyy-mm-dd');
      if (NUMS.indexOf(k) >= 0) c.setNumberFormat('#,##0');
      c.setValue(cell_(k, o[k], tz));
    });
  }
  return toRow_(sh.getRange(rowNo, 1, 1, 15).getValues()[0], rowNo, tz);
}

function add_(d, rid) {
  // 인터넷이 끊겨 같은 저장을 두 번 보내도 한 번만 적습니다.
  const cache = CacheService.getScriptCache();
  const key = 'rid_' + String(rid || '').slice(0, 60);
  const o = clean_(d, true), sh = sheet_(), rows = readAll_(sh);
  const done = rid && cache.get(key);
  if (done) {
    const old = rows.filter(function (r) { return r.ver === done; })[0];
    if (old) return old;
  }
  let last = 1;
  rows.forEach(function (r) { if (r.ver) last = r.row; });
  if (last >= sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
  const made = write_(sh, last + 1, o, true);
  if (rid) cache.put(key, made.ver, 21600);
  return made;
}

function find_(sh, rowNo, ver) {
  const rows = readAll_(sh);
  const at = rows[rowNo - 2];
  if (!ver) fail_('어느 매출인지 알 수 없어요. 새로 불러온 뒤 다시 해 주세요.');
  if (at && at.ver === ver) return at;
  // 시트에서 줄이 옮겨졌을 수 있으니 같은 내용의 줄을 찾습니다.
  return rows.filter(function (r) { return r.ver === ver; })[0] || null;
}

const CHANGED = '그 사이 다른 곳에서 바뀐 매출이에요. 뒤로 갔다가 다시 열어 주세요.';

function update_(rowNo, ver, d) {
  const sh = sheet_(), o = clean_(d, false);
  const r = find_(sh, rowNo, ver);
  if (!r) {
    // 앞서 저장은 됐는데 답만 못 받은 경우
    const now = readAll_(sh)[rowNo - 2];
    if (now && Object.keys(o).every(function (k) { return now[k] === o[k]; })) return now;
    fail_(CHANGED);
  }
  return write_(sh, r.row, o);
}

function remove_(rowNo, ver) {
  const sh = sheet_(), r = find_(sh, rowNo, ver);
  if (!r) fail_(CHANGED);
  // 잘못 지웠을 때 되살릴 수 있게 '지운 매출' 탭에 옮겨 둡니다.
  let t = book_().getSheetByName(TRASH);
  if (!t) {
    t = book_().insertSheet(TRASH, book_().getSheets().length);
    t.getRange(1, 1, 1, 17).setValues([['지운 날'].concat(sh.getRange(1, 1, 1, 16).getValues()[0])]);
    t.setFrozenRows(1);
  }
  const to = t.getLastRow() + 1;
  if (to > t.getMaxRows()) t.insertRowsAfter(t.getMaxRows(), 100);
  const src = sh.getRange(r.row, 1, 1, 16), dst = t.getRange(to, 2, 1, 16);
  src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_VALUES, false);
  src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  t.getRange(to, 1).setNumberFormat('yyyy-mm-dd hh:mm').setValue(new Date());
  SpreadsheetApp.flush();
  sh.deleteRow(r.row);
  return true;
}
