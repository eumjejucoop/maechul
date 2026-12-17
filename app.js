'use strict';
// 시트와 연결되는 주소(구글 Apps Script 배포 주소)
const API_URL = 'https://script.google.com/macros/s/AKfycbxcq8k_bdWkJKauYxoHqaLvIz8Z2PlcoCFOAjijVwFSC9isLaDstkztZA5HcCwBti45eA/exec';

const TOKEN = 'maechul_token';
const S = { token: read(TOKEN), rows: null, lists: null, month: ymd(new Date()).slice(0, 7), at: 0, seq: 0 };
const $home = document.getElementById('home');
const $layers = document.getElementById('layers');
const $toast = document.getElementById('toast');

/* ---------- 작은 도구 ---------- */
function read(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function keep(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* 저장 못 해도 이번엔 쓸 수 있음 */ } }
function pad(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function today(diff) { const d = new Date(); d.setDate(d.getDate() + (diff || 0)); return ymd(d); }
function won(n) { return Number(n).toLocaleString('ko-KR'); }
function sum(a, f) { return a.reduce((t, x) => t + f(x), 0); }
function dayName(s) { const [y, m, d] = s.split('-').map(Number); return m + '월 ' + d + '일 ' + '일월화수목금토'[new Date(y, m - 1, d).getDay()] + '요일'; }
function shortDay(s) { return Number(s.slice(5, 7)) + '/' + Number(s.slice(8)); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }

// 글자는 모두 글자로만 넣습니다(HTML로 해석하지 않음).
function h(tag, p, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(p || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
const PATHS = {
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', x: 'M6 6l12 12M18 6L6 18', down: 'M6 9l6 6 6-6',
  find: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4'
};
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[n]); s.append(p);
  return s;
}
function icBtn(n, label, fn, p) { return h('button', { className: 'ic', type: 'button', ariaLabel: label, onclick: fn, ...p }, icon(n)); }

let toastT;
function toast(msg, act, fn) {
  clearTimeout(toastT);
  $toast.replaceChildren(msg, act ? h('button', { type: 'button', onclick: () => { $toast.className = ''; fn(); } }, act) : '');
  $toast.className = 'on';
  toastT = setTimeout(() => { $toast.className = ''; }, act ? 6000 : 2400);
}

/* ---------- 시트와 주고받기 ---------- */
async function api(action, extra) {
  if (action !== 'load') S.seq++;
  let j;
  try {
    const res = await fetch(API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token: S.token, ...extra })
    });
    j = await res.json();
  } catch (e) {
    throw new Error('연결이 안 돼요. 인터넷을 확인하고 다시 눌러 주세요.');
  }
  if (!j.ok) {
    if (j.auth) { signOut(); throw new Error(''); }
    throw new Error(j.error);
  }
  return j.data;
}

function signOut() {
  S.token = ''; S.rows = null; draft = null; keep(TOKEN, '');
  $layers.replaceChildren();
  showLogin();
}

async function load(quiet) {
  const seq = ++S.seq;
  if (!quiet) $home.replaceChildren(h('div', { className: 'center' }, h('div', { className: 'spin' }), '불러오는 중'));
  try {
    const d = await api('load');
    if (seq !== S.seq) return; // 그 사이 저장했거나 다시 불렀으면 버림
    S.rows = d.rows; S.lists = d.lists; S.at = Date.now();
    render();
  } catch (e) {
    if (quiet || !S.token) return;
    $home.replaceChildren(h('div', { className: 'center' }, h('p', {}, e.message),
      h('button', { className: 'btn s', type: 'button', onclick: () => load() }, '다시 불러오기')));
  }
}

// 저장한 줄만 바꿔 끼우고, 뒤에서 시트를 다시 읽어 맞춥니다.
function put(old, row) {
  if (old) S.rows = S.rows.filter(r => r !== old);
  if (row) S.rows.push(row);
  render();
  load(true);
}

/* ---------- 화면 쌓기(휴대폰 뒤로 가기로 닫힘) ---------- */
function open(el) {
  $layers.append(el);
  history.pushState({ n: $layers.children.length }, '');
  document.body.style.overflow = 'hidden';
}
function close() { history.back(); }
addEventListener('popstate', () => {
  if ($layers.lastElementChild) $layers.lastElementChild.remove();
  if (!$layers.children.length) document.body.style.overflow = '';
});
function page(title, ...body) {
  return h('section', { className: 'layer', role: 'dialog', ariaLabel: title },
    h('div', { className: 'head' }, h('div', { className: 'bar' }, icBtn('left', '뒤로', close), h('h1', {}, title))),
    h('div', { className: 'in' }, body));
}
function pop(title, ...body) {
  const el = h('section', { className: 'layer pop', role: 'dialog', ariaLabel: title, onclick: e => { if (e.target === el) close(); } },
    h('div', { className: 'box' }, h('h2', {}, title), body));
  return el;
}

// 누르면 기다리는 동안 잠기고, 안 되면 이유를 보여 주는 단추
function action(label, busy, err, fn, cls) {
  const b = h('button', { className: 'btn' + (cls || ''), type: 'button' }, label);
  b.onclick = async () => {
    err.hidden = true; b.disabled = true; b.textContent = busy;
    try { await fn(); } catch (e) { err.textContent = e.message; err.hidden = !e.message; }
    b.disabled = false; b.textContent = label;
  };
  return b;
}
function errLine() { return h('p', { className: 'err', role: 'alert', hidden: true }); }

/* ---------- 로그인 ---------- */
function showLogin() {
  const err = errLine();
  const pin = h('input', { className: 'inp', type: 'password', inputMode: 'numeric', autocomplete: 'current-password', placeholder: 'PIN 번호', ariaLabel: 'PIN 번호' });
  const go = action('들어가기', '확인하는 중', err, async () => {
    if (!pin.value.trim()) throw new Error('PIN 번호를 적어 주세요.');
    S.token = (await api('login', { pin: pin.value.trim() })).token;
    keep(TOKEN, S.token);
    load();
  });
  pin.onkeydown = e => { if (e.key === 'Enter' && !go.disabled) go.click(); };
  $home.replaceChildren(h('div', { className: 'center' }, h('div', { className: 'login' },
    h('img', { src: 'icon-192.png', alt: '' }), h('h1', {}, '이음제주 매출'), pin, go, err)));
}

/* ---------- 첫 화면 ---------- */
// 아직 못 받은 돈. 카드는 카드사가 나중에 보내 주므로 빼고 셉니다.
function owed(r) {
  if (r.pay === '카드' || r.amount <= 0) return 0;
  return Math.max(0, r.paidOn ? r.amount - (r.paid || 0) : r.amount);
}
function newest(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.row - a.row; }

function rowBtn(r, withDay) {
  const o = owed(r);
  const what = r.desc && r.desc !== r.item ? r.item + ' · ' + r.desc : r.item;
  return h('button', { className: 'row', type: 'button', onclick: () => openForm(r) },
    h('span', { className: 'l' }, h('div', { className: 'n' }, r.client),
      h('div', { className: 'd' }, (withDay ? r.date.slice(2).replaceAll('-', '.') + ' · ' : '') + what + ' · ' + r.pay)),
    h('span', { className: 'r num' }, won(r.amount) + '원',
      o ? h('span', { className: 'tag' }, o === r.amount ? '아직 못 받음' : won(o) + '원 남음') : null));
}

function moveMonth(n) {
  const [y, m] = S.month.split('-').map(Number);
  S.month = ymd(new Date(y, m - 1 + n, 1)).slice(0, 7);
  render(); scrollTo(0, 0);
}

function render() {
  if (!S.rows) return;
  const [y, m] = S.month.split('-').map(Number);
  const rows = S.rows.filter(r => r.date.startsWith(S.month)).sort(newest);
  const un = S.rows.filter(owed);
  const days = new Map();
  rows.forEach(r => { if (!days.has(r.date)) days.set(r.date, []); days.get(r.date).push(r); });
  const thisMonth = today().slice(0, 7);

  $home.replaceChildren(
    h('div', { className: 'bar' },
      icBtn('left', '지난달', () => moveMonth(-1)),
      h('h1', {}, (y !== new Date().getFullYear() ? y + '년 ' : '') + m + '월'),
      icBtn('right', '다음 달', () => moveMonth(1), { disabled: S.month >= thisMonth && !S.rows.some(r => r.date.slice(0, 7) > S.month) }),
      icBtn('find', '찾기', openFind, { className: 'ic push' })),
    h('div', { className: 'total num' }, won(sum(rows, r => r.amount)), h('small', {}, '원')),
    h('div', { className: 'sub' }, rows.length + '건 팔았어요'),
    un.length ? h('button', { className: 'owe', type: 'button', onclick: openUnpaid },
      '아직 못 받은 돈 ' + un.length + '건', h('b', { className: 'num' }, won(sum(un, owed)) + '원')) : '',
    ...(rows.length ? [...days].map(([d, list]) => h('section', {},
      h('div', { className: 'day' }, h('span', {}, d === today() ? '오늘' : dayName(d).replace(/^\d+월 /, '')), h('span', { className: 'num' }, won(sum(list, r => r.amount)) + '원')),
      h('div', { className: 'list' }, list.map(r => rowBtn(r))))) : [h('p', { className: 'empty' }, '아직 적은 매출이 없어요')]),
    h('button', { className: 'out', type: 'button', onclick: signOut }, '로그아웃'),
    h('div', { className: 'foot' }, h('div', { className: 'in' }, h('button', { className: 'btn', type: 'button', onclick: () => openForm() }, '매출 적기'))));
  const u = document.getElementById('unpaid');
  if (u) fillUnpaid(u);
  const f = document.getElementById('found');
  if (f) f.refresh();
}

/* ---------- 찾기 ---------- */
function openFind() {
  const out = h('div', { id: 'found' });
  const q = h('input', { className: 'inp', type: 'search', placeholder: '이름, 품목, 금액', ariaLabel: '찾을 말', enterKeyHint: 'search' });
  out.refresh = () => {
    const w = q.value.trim().toLowerCase().replaceAll(',', '');
    const hit = !w ? [] : S.rows.filter(r => [r.client, r.item, r.desc, r.memo, r.pay, r.amount, r.date].join(' ').toLowerCase().includes(w)).sort(newest);
    out.replaceChildren(...(!w ? [] : !hit.length ? [h('p', { className: 'empty' }, '찾는 매출이 없어요')] : [
      h('div', { className: 'day' }, h('span', {}, hit.length + '건'), h('span', { className: 'num' }, won(sum(hit, r => r.amount)) + '원')),
      h('div', { className: 'list' }, hit.slice(0, 100).map(r => rowBtn(r, true))),
      hit.length > 100 ? h('p', { className: 'hint' }, '최근 100건만 보여요') : '']));
  };
  q.oninput = out.refresh;
  open(page('찾기', q, out));
  q.focus();
}

/* ---------- 못 받은 돈 ---------- */
function openUnpaid() {
  const box = h('div', { id: 'unpaid' });
  fillUnpaid(box);
  open(page('아직 못 받은 돈', box));
}
function fillUnpaid(box) {
  const un = S.rows.filter(owed).sort((a, b) => -newest(a, b));
  box.replaceChildren(...(un.length ? [
    h('div', { className: 'total num' }, won(sum(un, owed)), h('small', {}, '원')),
    h('div', { className: 'list', style: 'margin-top:18px' }, un.map(r => h('div', { className: 'row' },
      h('button', { className: 'l', type: 'button', style: 'text-align:left', onclick: () => openForm(r) },
        h('div', { className: 'n' }, r.client), h('div', { className: 'num' }, won(owed(r)) + '원'),
        h('div', { className: 'd' }, shortDay(r.date) + ' ' + r.item + (r.due ? ' · ' + shortDay(r.due) + ' 받기로 함' : ''))),
      h('button', { className: 'btn s', type: 'button', onclick: () => openPaid(r) }, '받았어요'))))
  ] : [h('p', { className: 'empty' }, '모두 받았어요')]));
}
function openPaid(r) {
  const err = errLine(), left = owed(r);
  const amt = moneyInput(left), day = dateInput(today());
  open(pop(r.client + ' 입금', h('div', { className: 'big' }, amt, h('span', {}, '원')),
    h('label', { className: 'q' }, h('span', { className: 't' }, '받은 날'), day),
    h('p', { className: 'hint' }, '일부만 받았으면 금액을 고쳐 주세요.'),
    h('div', { className: 'two' }, h('button', { className: 'btn g', type: 'button', onclick: close }, '닫기'),
      action('저장', '저장하는 중', err, async () => {
        const n = money(amt);
        if (!n) throw new Error('받은 금액을 적어 주세요.');
        if (!day.value) throw new Error('받은 날을 골라 주세요.');
        const row = await api('update', { row: r.row, ver: r.ver, data: { paidOn: day.value, paid: (r.paid || 0) + n } });
        close(); put(r, row); toast('받은 돈으로 적었어요');
      })), err));
}

/* ---------- 입력 칸 ---------- */
function moneyInput(v) {
  const i = h('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: '0', ariaLabel: '금액', className: 'num', value: v ? won(Math.abs(v)) : '' });
  i.addEventListener('input', () => { const n = i.value.replace(/\D/g, '').slice(0, 9); i.value = n ? won(n) : ''; });
  return i;
}
function money(i) { return Number(i.value.replace(/\D/g, '')); }
function dateInput(v) { return h('input', { className: 'inp', type: 'date', value: v || '', ariaLabel: '날짜' }); }
function chips(list, get, set, cls) {
  const box = h('div', { className: 'chips' }, list.map(x => h('button', { className: 'chip' + (cls || ''), type: 'button', value: x, onclick: () => set(x) }, x)));
  box.paint = () => { for (const b of box.children) b.ariaPressed = String(b.value === get()); };
  return box;
}
function ask(title, ...body) { return h('div', { className: 'q' }, h('span', { className: 't' }, title), body); }

/* ---------- 매출 적기 / 고치기 ---------- */
let draft = null; // 적다가 닫아도 다시 열면 이어서 적게 합니다.
const PROOF = { '카드': '카드전표', '계좌이체': '없음', '현금': '없음', '바우처': '없음', '외상': '' };
const FIELDS = ['date', 'client', 'group', 'item', 'desc', 'tax', 'amount', 'pay', 'proof', 'due', 'paidOn', 'paid', 'memo'];

// 자주, 최근에 적은 거래처부터
function clients() {
  const m = new Map(), since = today(-120);
  S.rows.forEach(r => { if (r.client !== '개인' && r.group !== '바우처' && r.date >= since) m.set(r.client, (m.get(r.client) || 0) + 1 + (r.date >= today(-30) ? 2 : 0)); });
  return [...m].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function lastOf(name) { return S.rows.filter(r => r.client === name && r.amount > 0).sort(newest)[0]; }

function openForm(old) {
  const L = S.lists;
  const f = old ? { ...old, refund: old.amount < 0, set: {} }
    : draft || (draft = { rid: uid(), date: today(), client: '', group: '', item: '', desc: '', tax: '', amount: 0, pay: '', proof: '', due: '', paidOn: '', paid: '', memo: '', refund: false, set: {} });
  const err = errLine();
  const autoPaid = old && old.paidOn === old.date && old.paid === old.amount;

  // 사람이 직접 고르지 않은 칸은 알아서 채웁니다.
  function fill() {
    const last = f.client && lastOf(f.client);
    if (!old) {
      if (!f.set.item) f.item = last ? last.item : '';
      if (!f.set.pay) f.pay = last ? last.pay : '';
      if (!f.set.group) f.group = f.pay === '바우처' ? '바우처' : last ? last.group : '개인';
    }
    if (!f.set.tax && (!old || f.item !== old.item)) f.tax = (L.items.find(i => i.name === f.item) || {}).tax || '';
    if (!f.set.proof && (!old || f.pay !== old.pay)) f.proof = PROOF[f.pay] || '';
    if (!f.set.paid) {
      const now = f.pay === '계좌이체' || f.pay === '현금';
      const signed = f.refund ? -f.amount : f.amount;
      if (!old || f.pay !== old.pay ? now : autoPaid) { f.paidOn = f.date; f.paid = signed; }
      else if (!old || (autoPaid && f.pay !== old.pay)) { f.paidOn = ''; f.paid = ''; }
      else { f.paidOn = old.paidOn; f.paid = old.paid; }
    }
  }
  if (old) f.amount = Math.abs(old.amount);

  const amt = moneyInput(f.amount);
  amt.oninput = () => { f.amount = money(amt); paint(); };
  const who = h('input', { className: 'inp', type: 'text', value: f.client, maxLength: 60, autocomplete: 'off', placeholder: "이름 (비워 두면 '개인')", ariaLabel: '거래처' });
  const names = h('div', { className: 'chips' });
  const all = clients(), known = [...new Set(all.concat(S.rows.map(r => r.client)))];
  function paintNames() {
    const w = who.value.trim();
    const show = !w ? all.slice(0, 6) : known.filter(n => n !== w && n.includes(w)).slice(0, 6);
    names.replaceChildren(...show.map(n => h('button', { className: 'chip name', type: 'button', onclick: () => { who.value = f.client = n; names.replaceChildren(); paint(); } }, n)));
    names.hidden = !show.length;
  }
  who.oninput = () => { f.client = who.value.trim(); paintNames(); paint(); };

  const pick = (k, list, cls) => chips(list, () => f[k], x => { f[k] = x; f.set[k] = true; paint(); }, cls);
  const item = pick('item', L.items.map(i => i.name)), pay = pick('pay', L.pays);
  const group = pick('group', L.groups), tax = pick('tax', L.taxes), proof = pick('proof', L.proofs);
  const payHint = h('p', { className: 'hint' });

  const day = dateInput(f.date);
  day.onchange = () => { if (day.value) { f.date = day.value; paint(); } else day.value = f.date; };
  const DAY = { '오늘': today(), '어제': today(-1) };
  const days = chips(Object.keys(DAY), () => Object.keys(DAY).find(k => DAY[k] === f.date), x => { f.date = day.value = DAY[x]; paint(); });

  const due = dateInput(f.due); due.onchange = () => { f.due = due.value; };
  const dueQ = h('label', { className: 'q' }, h('span', { className: 't' }, '받기로 한 날 (몰라도 돼요)'), due);
  const paidOn = dateInput(f.paidOn), paid = moneyInput(f.paid);
  paid.className = 'inp num';
  paid.oninput = () => { f.set.paid = true; f.paid = paid.value ? (f.refund ? -1 : 1) * money(paid) : ''; };
  paidOn.onchange = () => { f.set.paid = true; f.paidOn = paidOn.value; };
  const paidQ = h('div', {}, ask('받은 날', paidOn), ask('받은 금액', paid));

  const desc = h('input', { className: 'inp', type: 'text', value: f.desc, maxLength: 100, autocomplete: 'off', ariaLabel: '내용' });
  desc.oninput = () => { f.desc = desc.value; };
  const memo = h('input', { className: 'inp', type: 'text', value: f.memo, maxLength: 300, autocomplete: 'off', ariaLabel: '메모' });
  memo.oninput = () => { f.memo = memo.value; };
  const refund = chips(['환불이에요'], () => (f.refund ? '환불이에요' : ''), () => { f.refund = !f.refund; paint(); });

  const more = h('div', { hidden: true }, ask('내용', desc), ask('메모', memo),
    ask('누구인가요', group), ask('증빙', proof), ask('과세·면세', tax), ask('돌려준 돈인가요', refund));
  const moreBtn = h('button', { className: 'more', type: 'button', ariaExpanded: 'false', onclick: () => { more.hidden = false; moreBtn.hidden = true; } }, '더 적기', icon('down'));

  function paint() {
    fill();
    [item, pay, group, tax, proof, days, refund].forEach(c => c.paint());
    if (document.activeElement !== paid) paid.value = f.paid ? won(Math.abs(f.paid)) : '';
    if (document.activeElement !== paidOn) paidOn.value = f.paidOn;
    desc.placeholder = f.item || '';
    dueQ.hidden = f.pay !== '외상' && !(old && old.due);
    paidQ.hidden = f.pay === '카드';
    payHint.textContent = old ? '' : { '계좌이체': '돈을 받은 것으로 적어요. 아직이면 외상을 눌러 주세요.', '외상': '아직 못 받은 돈에 넣어 둘게요.', '바우처': '아직 못 받은 돈에 넣어 둘게요.' }[f.pay] || '';
    payHint.hidden = !payHint.textContent;
  }

  async function save() {
    if (!f.amount) { amt.focus(); throw new Error('금액을 적어 주세요.'); }
    if (!f.item) throw new Error('무엇을 팔았는지 골라 주세요.');
    if (!f.pay) throw new Error('어떻게 받았는지 골라 주세요.');
    const d = {};
    FIELDS.forEach(k => { d[k] = f[k]; });
    d.amount = f.refund ? -f.amount : f.amount;
    d.client = f.client || '개인';
    d.desc = f.desc.trim() || f.item;
    d.memo = f.memo.trim() || (f.refund ? '환불' : '');
    if (f.pay !== '외상' && !old) d.due = '';
    if ((d.paidOn === '') !== (d.paid === '')) throw new Error('받은 날과 받은 금액을 같이 적어 주세요.');
    if (!old) {
      const row = await api('add', { rid: f.rid, data: d });
      draft = null; S.month = row.date.slice(0, 7);
      close(); put(null, row); scrollTo(0, 0); toast('저장했어요');
      return;
    }
    FIELDS.forEach(k => { if (d[k] === old[k] || (k === 'desc' && !f.desc.trim() && !old.desc)) delete d[k]; });
    if (!Object.keys(d).length) { close(); return; }
    let row;
    try { row = await api('update', { row: old.row, ver: old.ver, data: d }); } catch (e) { load(true); throw e; }
    close(); put(old, row); toast('고쳤어요');
  }

  paintNames(); if (old) names.hidden = true;
  paint();
  open(h('section', { className: 'layer', role: 'dialog', ariaLabel: old ? '매출 고치기' : '매출 적기' },
    h('div', { className: 'head' }, h('div', { className: 'bar' }, icBtn('left', '뒤로', close), h('h1', {}, old ? '매출 고치기' : '매출 적기'))),
    h('div', { className: 'in' },
      h('div', { className: 'big' }, amt, h('span', {}, '원')),
      ask('누구에게', who, names), ask('무엇을', item), ask('어떻게 받았나요', pay, payHint), old ? paidQ : null, dueQ,
      ask('언제', days, day), moreBtn, more,
      old ? h('button', { className: 'btn w', type: 'button', onclick: () => askRemove(old) }, '이 매출 지우기') : null),
    h('div', { className: 'foot' }, h('div', { className: 'in' }, err, action('저장', '저장하는 중', err, save)))));
  if (!old && !f.amount) amt.focus();
}

function askRemove(r) {
  const err = errLine();
  open(pop('이 매출을 지울까요?', h('p', { className: 'hint' }, r.client + ' · ' + won(r.amount) + '원'),
    h('div', { className: 'two' }, h('button', { className: 'btn g', type: 'button', onclick: close }, '아니요'),
      action('지우기', '지우는 중', err, async () => {
        await api('remove', { row: r.row, ver: r.ver });
        history.go(-2); $layers.replaceChildren(); document.body.style.overflow = '';
        put(r, null);
        toast('지웠어요', '되돌리기', async () => {
          const d = {}; FIELDS.concat('check').forEach(k => { d[k] = r[k]; });
          try { put(null, await api('add', { rid: uid(), data: d })); toast('되돌렸어요'); } catch (e) { toast(e.message); }
        });
      })), err));
}

/* ---------- 시작 ---------- */
// 다른 사람이 적은 것도 보이게, 앱으로 돌아오면 새로 읽습니다.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.rows && Date.now() - S.at > 60000) load(true);
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
if (S.token) load(); else showLogin();
