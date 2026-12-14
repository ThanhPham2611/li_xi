// Trang quản lý: đơn hàng (Google Sheet "Đơn hàng"), bảng giá theo kênh (tab "Bảng giá"), kho (tab "Nhập kho"). Máy chủ: apps-script/Code.gs
import { parseProducts, parseShop, formatVnd, makeId, itemLine, parseItemLines, stripAccents, validPhone, variantKeys, stockLevels } from './parse.js';
import { xlsx } from './xlsx.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'lixi-admin-key';
const STATUSES = ['Chờ xác nhận', 'Đã xác nhận', 'Đã giao', 'Đã nhận tiền ✓', 'Hủy'];
const PAYS = ['Tiền mặt', 'Chuyển khoản trước', 'Thanh toán khi nhận hàng (COD)', 'Shopee'];
const isShopee = (ch) => /shopee/i.test(ch);
// <option> cho danh sách; giá trị hiện tại không có trong danh sách (dữ liệu cũ) vẫn được giữ
const opts = (list, cur) => [...new Set([...list, ...(cur ? [cur] : [])])]
  .map((v) => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
// Tick đã nhận tiền → trạng thái giống khi tick trong Sheet; bỏ tick thì quay về chờ xác nhận
const paidStatus = (paid, cur) => (paid ? 'Đã nhận tiền ✓' : cur === 'Đã nhận tiền ✓' ? 'Chờ xác nhận' : cur);
// Màu trạng thái (css/admin.css .st--*); trạng thái lạ (đơn web cũ) coi như đang chờ
const STATUS_CLS = { 'Chờ xác nhận': 'wait', 'Đã xác nhận': 'ok', 'Đã giao': 'ship', 'Đã nhận tiền ✓': 'paid', 'Hủy': 'off' };
const icon = (id) => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;

let url = '', key = localStorage.getItem(KEY) || '';
let products = [], channels = [], prices = new Map(), orders = [], editing = null;
let stockEntries = [], stockMin = {}, lowList = [];
const DEFAULT_MIN = 5; // mức báo sắp hết mặc định (set/cái), chỉnh riêng từng sản phẩm ở tab Kho

const today = () => new Date().toLocaleDateString('sv'); // 2026-12-14, dùng đặt tên file
function download(name, bytes) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

const form = $('#of');

// Thông báo nổi: báo thành công tự ẩn sau 4 giây, báo lỗi giữ tới khi bấm vào
let msgTimer;
function say(text, bad = false) {
  $('#msg').textContent = text; $('#msg').hidden = !text; $('#msg').classList.toggle('bad', bad);
  clearTimeout(msgTimer);
  if (text && !bad) msgTimer = setTimeout(() => { $('#msg').hidden = true; }, 4000);
}
$('#msg').addEventListener('click', () => say(''));

async function api(action, data = {}) {
  // text/plain để không bị CORS preflight (Apps Script không trả lời OPTIONS)
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, key, ...data }) });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error || 'Lỗi máy chủ');
  return out;
}

// Chạy 1 thao tác: khóa nút trong lúc chờ, báo lỗi lên đầu trang; sai mật khẩu → về màn đăng nhập
async function run(btn, fn) {
  if (btn) btn.disabled = true;
  try { await fn(); } catch (err) {
    console.error(err);
    if (err.message === 'Sai mật khẩu') { localStorage.removeItem(KEY); key = ''; showLogin(); }
    say(err.message === 'Failed to fetch' ? 'Lỗi mạng, thử lại sau.' : err.message, true);
  } finally { if (btn) btn.disabled = false; }
}

function showLogin() { $('#login').hidden = false; $('#app').hidden = true; }

/* ---------- Khởi động ---------- */
const load = (p) => fetch(p, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.text(); });
run(null, async () => {
  const [shopTxt, prodTxt] = await Promise.all([load('data/shop.txt'), load('data/san-pham.txt')]);
  const shop = parseShop(shopTxt);
  url = shop.orderUrl;
  if (shop.name) document.querySelectorAll('.js-shop').forEach((el) => { el.textContent = shop.name; });
  if (!url) throw new Error('Chưa có "Link lưu đơn" trong data/shop.txt');
  products = parseProducts(prodTxt);
  if (key) await start(); else showLogin();
});

$('#login').addEventListener('submit', (e) => {
  e.preventDefault();
  run(e.submitter, async () => {
    key = e.target.key.value;
    await api('login');
    localStorage.setItem(KEY, key);
    e.target.reset();
    await start();
  });
});
$('#logout').addEventListener('click', () => { localStorage.removeItem(KEY); location.reload(); });

async function start() {
  say('Đang tải…');
  await Promise.all([loadPrices(), loadOrders(), loadStock()]);
  $('#login').hidden = true; $('#app').hidden = false;
  newOrder();
  say('');
}

/* ---------- Tab ---------- */
function tab(name) {
  document.querySelectorAll('nav [data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === name));
  ['orders', 'form', 'prices', 'stock'].forEach((t) => { $(`#tab-${t}`).hidden = t !== name; });
}
document.querySelector('nav').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]')?.dataset.tab;
  if (!t) return;
  if (t === 'form' && editing) newOrder(); // bấm "+ Tạo đơn" khi đang sửa → form trống
  tab(t);
});

/* ---------- Bảng giá ---------- */
const findProduct = (name) => products.find((p) => name === p.name || name.startsWith(p.name + ' – ')); // tên kèm mẫu từ web
const unitOf = (name) => findProduct(name)?.sellUnit || 'set';
function priceOf(name, ch) {
  const r = prices.get(findProduct(name)?.name);
  return r ? r.prices[ch] || r.prices.Web || 0 : 0;
}

async function loadPrices() {
  const r = await api('prices');
  channels = r.channels.length ? r.channels : ['Web'];
  const by = new Map(r.rows.map((x) => [x.name, x]));
  // SP chưa có dòng trong Sheet → lấy giá web trong file. SP đã xóa khỏi file thì bỏ (lần lưu sau tự dọn)
  prices = new Map(products.map((p) => [p.name, by.get(p.name) || { name: p.name, show: true, prices: { Web: p.price } }]));
  renderPrices();
  $('#f-ch').innerHTML = '<option value="">Tất cả</option>' + opts(channels);
}

function renderPrices() {
  $('#p-head').innerHTML = `<tr><th>Sản phẩm</th><th>Hiện trên web</th>${channels.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>`;
  $('#p-rows').innerHTML = products.map((p) => {
    const r = prices.get(p.name);
    return `<tr data-name="${esc(p.name)}"><td>${esc(p.name)} <small>(đ/${esc(p.sellUnit)})</small></td>
      <td><input type="checkbox" ${r.show !== false ? 'checked' : ''} aria-label="Hiện ${esc(p.name)} trên web"></td>
      ${channels.map((c) => `<td><input type="number" min="0" data-ch="${esc(c)}" value="${r.prices[c] ?? ''}" aria-label="Giá ${esc(c)} của ${esc(p.name)}"></td>`).join('')}</tr>`;
  }).join('');
}

// Đọc lại ô đang gõ vào `prices` (trước khi thêm kênh / lưu)
function readPriceTable() {
  document.querySelectorAll('#p-rows tr').forEach((tr) => {
    const r = prices.get(tr.dataset.name);
    r.show = tr.querySelector('input[type=checkbox]').checked;
    tr.querySelectorAll('[data-ch]').forEach((i) => { r.prices[i.dataset.ch] = i.value === '' ? null : Number(i.value); });
  });
}

$('#p-addch').addEventListener('click', () => {
  const ch = $('#p-newch').value.trim();
  if (!ch) return say('Nhập tên kênh mới trước', true);
  if (channels.some((c) => c.toLowerCase() === ch.toLowerCase())) return say(`Đã có kênh "${ch}"`, true);
  readPriceTable();
  channels.push(ch);
  $('#p-newch').value = '';
  renderPrices();
  say(`Đã thêm cột "${ch}", nhập giá rồi bấm Lưu bảng giá.`);
});

$('#p-save').addEventListener('click', (e) => run(e.currentTarget, async () => {
  readPriceTable();
  await api('savePrices', { channels, rows: [...prices.values()] });
  $('#f-ch').innerHTML = '<option value="">Tất cả</option>' + opts(channels);
  form.channel.innerHTML = opts(channels, form.channel.value); // có kênh mới thì chọn được ngay, không xóa đơn đang nhập
  say('Đã lưu bảng giá. Khách tải lại trang web là thấy giá mới.');
}));

/* ---------- Danh sách đơn ---------- */
async function loadOrders() {
  orders = (await api('list')).orders.sort((a, b) => (b.time || 0) - (a.time || 0));
  ordersChanged();
}
// Đơn thêm / sửa / xóa → tồn kho đổi theo
const ordersChanged = () => { renderOrders(); renderStock(); };

function filteredOrders() {
  const ch = $('#f-ch').value, q = stripAccents($('#f-q').value.trim());
  const from = $('#f-from').value ? new Date($('#f-from').value + 'T00:00').getTime() : -Infinity;
  const to = $('#f-to').value ? new Date($('#f-to').value + 'T23:59:59.999').getTime() : Infinity;
  return orders.filter((o) => (!ch || o.channel === ch) && (o.time ?? 0) >= from && (o.time ?? 0) <= to
    && (!q || stripAccents(`${o.id} ${o.name} ${o.phone}`).includes(q)));
}

const fmtTime = (t) => (t ? new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');

function renderOrders() {
  const list = filteredOrders();
  const live = list.filter((o) => o.status !== 'Hủy');
  const sum = (a) => formatVnd(a.reduce((s, o) => s + o.total, 0));
  $('#k-count').textContent = live.length;
  $('#k-count-note').textContent = live.length < list.length ? `+ ${list.length - live.length} đơn Hủy` : 'theo bộ lọc';
  $('#k-total').textContent = sum(live);
  $('#k-paid').textContent = sum(live.filter((o) => o.paid));
  $('#k-unpaid').textContent = sum(live.filter((o) => !o.paid));
  $('#o-rows').innerHTML = list.map((o) => `
    <tr data-id="${esc(o.id)}" class="${o.status === 'Hủy' ? 'off' : o.paid ? 'paid' : ''}">
      <td class="c-time">${fmtTime(o.time)}</td>
      <td class="c-id"><b>${esc(o.id)}</b><span class="ch" data-ch="${esc(o.channel)}">${esc(o.channel)}</span></td>
      <td class="c-cus">${esc(o.name)}<small>${esc(o.phone)}</small></td>
      <td class="c-items"><span>${esc(o.items)}</span>${o.note ? `<small class="c-note">Ghi chú: ${esc(o.note)}</small>` : ''}</td>
      <td class="c-total"><b>${formatVnd(o.total)}</b><small>${esc(o.pay)}</small></td>
      <td class="c-status"><select class="st st--${STATUS_CLS[o.status] || 'wait'}" data-f="status" aria-label="Trạng thái đơn ${esc(o.id)}">${opts(STATUSES, o.status)}</select></td>
      <td class="c-paid"><label class="paid-toggle"><input type="checkbox" data-f="paid" ${o.paid ? 'checked' : ''} aria-label="Đơn ${esc(o.id)} đã nhận tiền"><span>Đã nhận tiền</span></label></td>
      <td class="c-act"><button type="button" class="btn btn--sm" data-act="edit" title="Sửa đơn" aria-label="Sửa đơn ${esc(o.id)}">${icon('edit')}<span>Sửa</span></button><button type="button" class="btn btn--sm btn--danger" data-act="del" title="Xóa đơn" aria-label="Xóa đơn ${esc(o.id)}">${icon('trash')}<span>Xóa</span></button></td>
    </tr>`).join('') || '<tr class="empty-row"><td colspan="8" class="empty">Không có đơn nào khớp bộ lọc.</td></tr>';
}

['#f-ch', '#f-from', '#f-to', '#f-q'].forEach((s) => $(s).addEventListener('input', renderOrders));
$('#o-reload').addEventListener('click', (e) => run(e.currentTarget, async () => { await loadOrders(); say('Đã tải lại.'); }));

const orderOf = (el) => orders.find((o) => o.id === el.closest('tr').dataset.id);

// Đổi trạng thái / tick đã nhận tiền ngay trong bảng
$('#o-rows').addEventListener('change', (e) => {
  const o = orderOf(e.target), f = e.target.dataset.f;
  if (!o || !f) return;
  const next = { ...o, ...(f === 'paid' ? { paid: e.target.checked, status: paidStatus(e.target.checked, o.status) } : { status: e.target.value }) };
  run(e.target, async () => {
    try { await api('save', { order: next, oldId: o.id }); } catch (err) { renderOrders(); throw err; } // lỗi → trả ô về như cũ
    Object.assign(o, next); ordersChanged();
    say(`Đã cập nhật đơn ${o.id}.`);
  });
});

$('#o-rows').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]'), o = btn && orderOf(btn);
  if (!o) return;
  if (btn.dataset.act === 'edit') return editOrder(o);
  if (!confirm(`Xóa đơn ${o.id} của ${o.name}? Không lấy lại được.`)) return;
  run(btn, async () => {
    await api('delete', { id: o.id });
    orders = orders.filter((x) => x !== o); ordersChanged();
    say(`Đã xóa đơn ${o.id}.`);
  });
});

// Xuất đúng các đơn đang hiện theo bộ lọc
$('#o-export').addEventListener('click', () => {
  const list = filteredOrders();
  if (!list.length) return say('Không có đơn nào để xuất', true);
  const rows = [['Thời gian', 'Mã đơn', 'Kênh bán', 'Họ tên', 'Số điện thoại', 'Sản phẩm', 'Tổng tiền', 'Thanh toán', 'Trạng thái', 'Đã nhận tiền', 'Ghi chú'],
    ...list.map((o) => [o.time ? new Date(o.time) : '', o.id, o.channel, o.name, o.phone, o.items, o.total, o.pay, o.status, o.paid, o.note])];
  download(`don-hang-${today()}.xlsx`, xlsx('Đơn hàng', rows, [17, 17, 11, 24, 14, 60, 13, 24, 24, 13, 30]));
  say(`Đã xuất ${list.length} đơn ra file Excel.`);
});

/* ---------- Tạo / sửa đơn ---------- */
// Chọn theo từng mẫu (kho tính theo mẫu), gom theo sản phẩm. Tên lạ (đơn cũ) vẫn giữ làm 1 lựa chọn
function itemOptions(cur) {
  const known = products.flatMap(variantKeys);
  const opt = (k, label = k) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(label)}</option>`;
  return (cur && !known.includes(cur) ? opt(cur) : '') + products.map((p) => {
    const ks = variantKeys(p);
    return ks.length === 1 && ks[0] === p.name ? opt(p.name) : `<optgroup label="${esc(p.name)}">${ks.map((k) => opt(k)).join('')}</optgroup>`;
  }).join('');
}

function lineRow({ name = products[0] ? variantKeys(products[0])[0] : '', qty = 1, u = unitOf(name), price = priceOf(name, form.channel.value) } = {}) {
  const tr = document.createElement('tr');
  tr.dataset.u = u;
  tr.innerHTML = `<td><select class="l-name" aria-label="Sản phẩm – mẫu">${itemOptions(name)}</select></td>
    <td data-label="Số lượng"><span class="l-qty-cell"><input class="l-qty" type="number" min="1" value="${qty}" aria-label="Số lượng"><small class="l-u">${esc(u)}</small></span></td>
    <td data-label="Đơn giá (đ)"><input class="l-price" type="number" min="0" value="${price}" aria-label="Đơn giá"></td>
    <td class="num l-sum"></td><td><button type="button" class="btn btn--icon btn--danger l-rm" aria-label="Bỏ dòng này">${icon('x')}</button></td>`;
  $('#of-lines').append(tr);
}

const readLines = () => [...$('#of-lines').children].map((tr) => ({
  name: tr.querySelector('.l-name').value, qty: Math.max(1, Math.floor(Number(tr.querySelector('.l-qty').value)) || 1),
  u: tr.dataset.u, price: Math.max(0, Number(tr.querySelector('.l-price').value) || 0),
}));

// Thành tiền từng dòng; recount = cộng lại ô Tổng tiền (không cộng khi vừa mở đơn cũ, giữ tổng đã lưu)
function syncLines(recount = true) {
  const lines = readLines();
  [...$('#of-lines').children].forEach((tr, i) => { tr.querySelector('.l-sum').textContent = formatVnd(lines[i].qty * lines[i].price); });
  if (recount) form.total.value = lines.reduce((s, l) => s + l.qty * l.price, 0);
}

function fillForm(o) {
  form.reset();
  form.channel.innerHTML = opts(channels, o.channel);
  form.pay.innerHTML = opts(PAYS, o.pay);
  form.status.innerHTML = opts(STATUSES, o.status);
  form.code.value = o.id || ''; form.customer.value = o.name || ''; form.phone.value = o.phone || '';
  form.total.value = o.total ?? 0; form.paid.checked = !!o.paid; form.note.value = o.note || '';
  $('#of-lines').replaceChildren();
  syncChannel();
}

function newOrder() {
  editing = null;
  $('#of-title').textContent = 'Tạo đơn';
  // giữ kênh vừa dùng (bán ở chung cư thường tạo nhiều đơn liền)
  const ch = channels.includes(form.channel.value) ? form.channel.value : channels[1] || channels[0];
  fillForm({ channel: ch, pay: isShopee(ch) ? 'Shopee' : 'Tiền mặt', status: 'Chờ xác nhận' });
  lineRow(); syncLines();
}

function editOrder(o) {
  editing = o;
  $('#of-title').textContent = `Sửa đơn ${o.id}`;
  fillForm(o);
  const lines = parseItemLines(o.items);
  (lines.length ? lines : [{}]).forEach(lineRow);
  syncLines(false);
  tab('form');
  scrollTo(0, 0);
}

function syncChannel() {
  const shopee = isShopee(form.channel.value);
  $('#of-id-label').textContent = shopee ? 'Mã đơn Shopee (bắt buộc)' : 'Mã đơn (để trống sẽ tự tạo)';
  form.code.required = shopee;
}

$('#of-new').addEventListener('click', newOrder);
$('#of-add').addEventListener('click', () => { lineRow(); syncLines(); });
form.paid.addEventListener('change', () => { form.status.innerHTML = opts(STATUSES, paidStatus(form.paid.checked, form.status.value)); });
form.channel.addEventListener('change', () => {
  syncChannel();
  if (isShopee(form.channel.value)) form.pay.value = 'Shopee';
  else if (form.pay.value === 'Shopee') form.pay.value = 'Tiền mặt';
  // đổi kênh → đơn giá theo bảng giá kênh mới
  [...$('#of-lines').children].forEach((tr) => { tr.querySelector('.l-price').value = priceOf(tr.querySelector('.l-name').value, form.channel.value); });
  syncLines();
});
$('#of-lines').addEventListener('input', (e) => {
  const tr = e.target.closest('tr');
  if (e.target.matches('.l-name')) {
    tr.dataset.u = unitOf(e.target.value);
    tr.querySelector('.l-u').textContent = tr.dataset.u;
    tr.querySelector('.l-price').value = priceOf(e.target.value, form.channel.value);
  }
  syncLines();
});
$('#of-lines').addEventListener('click', (e) => {
  const rm = e.target.closest('.l-rm');
  if (!rm) return;
  rm.closest('tr').remove();
  syncLines();
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const lines = readLines();
  if (!lines.length) return say('Đơn chưa có sản phẩm nào', true);
  if (form.phone.value.trim() && !validPhone(form.phone.value)) return say('Số điện thoại chưa đúng (10 số, ví dụ 0912 345 678)', true);
  const order = {
    id: form.code.value.trim() || makeId(), channel: form.channel.value, name: form.customer.value.trim(),
    phone: form.phone.value.trim(), items: lines.map((l) => itemLine(l.name, l.qty, l.u, l.price)).join('\n'),
    total: Number(form.total.value) || 0, pay: form.pay.value, status: form.status.value, paid: form.paid.checked,
    note: form.note.value.trim(),
  };
  run(e.submitter, async () => {
    await api('save', { order, oldId: editing?.id });
    say(`Đã lưu đơn ${order.id} · ${formatVnd(order.total)}.`);
    await loadOrders();
    newOrder();
    tab('orders');
  });
});

/* ---------- Kho: tồn từng mẫu, báo sắp hết, danh sách cần mua ---------- */
async function loadStock() {
  const r = await api('stock');
  stockEntries = r.entries;
  stockMin = r.min || {};
  renderStock();
}

const minOf = (p) => stockMin[p.name] ?? DEFAULT_MIN;
const variantLabel = (p, k) => (k === p.name ? p.name : k.slice(p.name.length + 3));
const stateOf = (s, min) => (!s.tracked ? ['off', 'Chưa ghi kho'] : s.left <= 0 ? ['out', 'Hết hàng'] : s.left <= min ? ['low', 'Sắp hết'] : ['ok', 'Còn hàng']);
const leftText = (s, u) => (s.left < 0 ? `Hết (thiếu ${-s.left} ${u})` : s.left === 0 ? 'Hết' : `Còn ${s.left} ${u}`);

function renderStock() {
  // giữ ô người dùng đã gõ (khác giá trị lúc vẽ) khi bảng vẽ lại, vd. vừa đổi trạng thái đơn ở tab khác
  const inputs = () => document.querySelectorAll('#s-rows input'), id = (i) => i.dataset.key ?? '@' + i.dataset.min;
  const typed = new Map([...inputs()].filter((i) => i.value !== i.defaultValue).map((i) => [id(i), i.value]));
  const { levels, other } = stockLevels(products.flatMap(variantKeys), stockEntries, orders);
  lowList = [];
  $('#s-rows').innerHTML = products.map((p) => {
    const min = minOf(p), u = esc(p.sellUnit);
    const rows = variantKeys(p).map((k) => {
      const s = levels.get(k), [cls, label] = stateOf(s, min);
      if (cls === 'out' || cls === 'low') lowList.push({ p, s, min });
      return `<tr class="s-row s-row--${cls}"><td>${esc(variantLabel(p, k))}<small>Đã bán ${s.sold} ${u}</small></td>
        <td class="num"><b>${s.tracked ? s.left : '—'}</b></td>
        <td><span class="pill pill--${cls}">${label}</span></td>
        <td><input type="number" min="0" step="1" inputmode="numeric" data-key="${esc(k)}" aria-label="Số lượng ${esc(k)}"></td></tr>`;
    }).join('');
    return `<tr class="grp"><th colspan="3">${esc(p.name)} <small>đơn vị: ${u}</small></th>
      <td><label class="min">Báo khi còn ≤<input type="number" min="0" step="1" inputmode="numeric" data-min="${esc(p.name)}" value="${min}"></label></td></tr>${rows}`;
  }).join('');
  inputs().forEach((i) => { if (typed.has(id(i))) i.value = typed.get(id(i)); });

  lowList.sort((a, b) => a.s.left - b.s.left);
  $('#s-low-n').textContent = lowList.length ? `(${lowList.length})` : '';
  $('#s-low').innerHTML = lowList.map(({ p, s }) => `<li><span>${esc(s.key)}</span><b class="${s.left <= 0 ? 'out' : 'low'}">${esc(leftText(s, p.sellUnit))}</b></li>`).join('')
    || '<li class="none">Chưa có mẫu nào sắp hết.</li>';
  $('#s-copy').disabled = $('#s-export').disabled = !lowList.length;
  $('#s-badge').hidden = !lowList.length;
  $('#s-badge').innerHTML = `${lowList.length}<span class="sr"> mẫu sắp hết</span>`;

  const others = [...other];
  $('#s-other').hidden = !others.length;
  $('#s-other').textContent = `Có ${others.length} tên hàng trong đơn không khớp mẫu nào nên chưa trừ vào kho (đơn tạo trước khi chọn theo mẫu, hoặc mẫu đã đổi tên): `
    + others.slice(0, 5).map(([n, q]) => `${n} (${q})`).join('; ') + (others.length > 5 ? '…' : '');

  const hist = [...stockEntries].sort((a, b) => b.time - a.time);
  $('#s-hist-n').textContent = `(${hist.length})`;
  $('#s-hist').innerHTML = hist.slice(0, 100).map((e) => `<tr data-id="${esc(e.id)}"><td>${fmtTime(e.time)}</td><td>${esc(e.key)}</td><td>${esc(e.type)}</td>
    <td class="num">${e.qty}</td><td>${esc(e.note)}</td>
    <td><button type="button" class="btn btn--sm btn--icon btn--danger" title="Xóa dòng này" aria-label="Xóa dòng nhập kho ${esc(e.key)}">${icon('trash')}</button></td></tr>`).join('')
    || '<tr><td colspan="6" class="empty">Chưa ghi kho lần nào.</td></tr>';
}

const sf = $('#sf');
sf.kind.addEventListener('change', () => { $('#s-qty-head').textContent = sf.kind.value === 'Nhập' ? 'Nhập thêm' : 'Số đếm được'; });

sf.addEventListener('submit', (e) => {
  e.preventDefault();
  const kind = sf.kind.value, note = sf.note.value.trim();
  const entries = [...document.querySelectorAll('#s-rows [data-key]')].filter((i) => i.value !== '')
    .map((i) => ({ key: i.dataset.key, type: kind, qty: Number(i.value), note }));
  const bad = entries.find((x) => !Number.isInteger(x.qty) || x.qty < 0 || (kind === 'Nhập' && x.qty === 0));
  if (bad) return say(`Số lượng chưa đúng ở mẫu "${bad.key}"`, true);
  const min = Object.fromEntries([...document.querySelectorAll('#s-rows [data-min]')]
    .map((i) => [i.dataset.min, i.value === '' ? DEFAULT_MIN : Math.max(0, Math.floor(Number(i.value)) || 0)]));
  const minChanged = products.some((p) => min[p.name] !== minOf(p));
  if (!entries.length && !minChanged) return say('Chưa điền số lượng mẫu nào', true);
  run(e.submitter, async () => {
    if (minChanged) { await api('stockMin', { min }); stockMin = min; }
    if (entries.length) await api('stockAdd', { entries });
    document.querySelectorAll('#s-rows [data-key]').forEach((i) => { i.value = ''; });
    sf.note.value = '';
    await loadStock();
    say(entries.length ? `Đã ghi kho ${entries.length} mẫu (${kind === 'Nhập' ? 'nhập thêm' : 'kiểm kho'}).` : 'Đã lưu mức báo sắp hết.');
  });
});

$('#s-hist').addEventListener('click', (e) => {
  const btn = e.target.closest('button'), id = btn?.closest('tr').dataset.id;
  if (!id || !confirm('Xóa dòng nhập kho này? Tồn kho sẽ tính lại.')) return;
  run(btn, async () => { await api('stockDel', { id }); await loadStock(); say('Đã xóa dòng nhập kho.'); });
});

const buyText = () => `Cần mua (${new Date().toLocaleDateString('vi-VN')}):\n`
  + lowList.map(({ p, s }) => `• ${s.key}: ${leftText(s, p.sellUnit).toLowerCase()}`).join('\n');
$('#s-copy').addEventListener('click', () => {
  navigator.clipboard.writeText(buyText())
    .then(() => say('Đã sao chép danh sách cần mua, dán vào Zalo hoặc ghi chú là xong.'), () => say('Trình duyệt chặn sao chép, dùng nút Xuất Excel nhé.', true));
});
$('#s-export').addEventListener('click', () => {
  const rows = [['Sản phẩm', 'Mẫu', 'Còn', 'Báo khi còn ≤', 'Đơn vị', 'Số cần mua'],
    ...lowList.map(({ p, s, min }) => [p.name, s.key === p.name ? '' : variantLabel(p, s.key), s.left, min, p.sellUnit, ''])];
  download(`can-mua-${today()}.xlsx`, xlsx('Cần mua', rows, [32, 36, 8, 14, 9, 12]));
  say(`Đã xuất ${lowList.length} mẫu cần mua ra file Excel.`);
});
