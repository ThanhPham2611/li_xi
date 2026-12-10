// Giỏ hàng + thanh toán. Đơn được gửi vào Google Sheets qua Google Apps Script (xem apps-script/Code.gs).
import { tierFor, cartTotal, validPhone, formatVnd } from './parse.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'lixi-cart', OKEY = 'lixi-order';
const cfg = { orderUrl: '', qr: '' };
// shortcut: lưu bản chụp bảng giá lúc thêm vào giỏ; shop đổi giá khi khách đang để giỏ thì giá cũ vẫn hiện — nâng cấp: tra lại theo products khi mở giỏ
let items = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } })();
// Giữ mã đơn qua lần tải lại: khách chuyển sang app ngân hàng, điện thoại có thể tải lại trang → mã đã ghi trong nội dung CK vẫn khớp
let orderId = (() => { try { return localStorage.getItem(OKEY) || ''; } catch { return ''; } })();
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let qrFile = null;

const dlg = $('#checkout'), form = $('#co-form');

export function setCartConfig(c) {
  Object.assign(cfg, c);
  // iPhone: tải sẵn ảnh để bấm "Lưu" là gọi share() ngay (Safari chặn share() nếu phải chờ tải sau cú bấm)
  if (isIOS && cfg.qr) fetch(cfg.qr).then((r) => r.blob()).then((b) => { qrFile = new File([b], $('#co-qr-save').download, { type: b.type }); }, () => {});
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(items)); localStorage.setItem(OKEY, orderId); } catch { /* chế độ ẩn danh: giỏ chỉ sống trong phiên */ }
  const n = items.length;
  document.querySelectorAll('.js-cart-n').forEach((b) => { b.textContent = n; b.hidden = !n; });
  document.querySelectorAll('.js-cart-go').forEach((b) => { b.hidden = !n; });
}

// Thông báo nhỏ trong modal (mặc định là toast của modal sản phẩm)
export function toast(msg, el = $('#toast')) {
  el.textContent = msg; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

export function addToCart(item, qty) {
  const it = items.find((i) => i.key === item.key);
  if (it) it.qty += qty; else items.push({ ...item, qty });
  save();
}

const line = (it) => { const t = tierFor(it.tiers, it.qty); return { price: t.set, sum: it.qty * t.set }; };

function makeId() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = Array.from({ length: 4 }, () => abc[(Math.random() * abc.length) | 0]).join('');
  return `LX-${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}-${r}`;
}

/* ---------- Vẽ giỏ ---------- */
function render() {
  const empty = !items.length;
  $('#co-empty').hidden = !empty;
  $('#co-body').hidden = empty;
  $('#co-foot').hidden = empty;
  $('#co-items').innerHTML = items.map((it, i) => {
    const { price, sum } = line(it);
    return `<li class="co__item">
      <div><b>${esc(it.name)}</b><small>${formatVnd(price)}/${esc(it.u)}${it.setSize ? ` · ${(it.qty * it.setSize).toLocaleString('vi-VN')} cái` : ''}</small></div>
      <b class="co__sum">${formatVnd(sum)}</b>
      <div class="stepper stepper--sm">
        <button type="button" data-i="${i}" data-d="-1" aria-label="Bớt 1" ${it.qty <= 1 ? 'disabled' : ''}>−</button>
        <input type="number" inputmode="numeric" min="1" step="1" value="${it.qty}" data-i="${i}" aria-label="Số ${esc(it.u)} của ${esc(it.name)}">
        <button type="button" data-i="${i}" data-d="1" aria-label="Thêm 1">+</button>
      </div>
      <button type="button" class="co__rm" data-rm="${i}">Xóa</button>
    </li>`;
  }).join('');
  const total = cartTotal(items);
  $('#co-total').textContent = formatVnd(total);
  $('#co-qr-amt').textContent = formatVnd(total);
  $('#co-qr-ref').textContent = orderId;
  syncPay();
}

function syncPay() {
  const bank = form.pay.value === 'bank';
  $('#co-qr').hidden = !bank;
  $('#co-qr-card').hidden = !cfg.qr;
  $('#co-qr-none').hidden = !!cfg.qr;
  if (cfg.qr) $('#co-qr-img').src = $('#co-qr-save').href = cfg.qr;
  $('#co-submit').textContent = bank ? 'Tôi đã thanh toán' : 'Đặt hàng';
}

export function openCheckout() {
  if (!orderId) { orderId = makeId(); save(); }
  $('#co-msg').hidden = true;
  render();
  dlg.showModal();
}

$('#co-items').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.rm != null) items.splice(Number(b.dataset.rm), 1);
  else if (b.dataset.d) { const it = items[b.dataset.i]; it.qty = Math.max(1, it.qty + Number(b.dataset.d)); }
  else return;
  save(); render();
});
$('#co-items').addEventListener('change', (e) => {
  const inp = e.target.closest('input');
  if (!inp) return;
  items[inp.dataset.i].qty = Math.max(1, Math.floor(Number(inp.value)) || 1);
  save(); render();
});
form.addEventListener('change', (e) => { if (e.target.name === 'pay') syncPay(); });

// iPhone/iPad: <a download> chỉ lưu vào app Tệp, app ngân hàng không thấy → mở bảng chia sẻ để chọn "Lưu hình ảnh" vào Ảnh.
// Máy tính, Android (và iPhone không chia sẻ được): để thẻ <a download> tự tải ảnh về.
$('#co-qr-save').addEventListener('click', (e) => {
  if (!qrFile || !navigator.canShare?.({ files: [qrFile] })) return;
  e.preventDefault();
  navigator.share({ files: [qrFile] }).catch(() => {}); // khách bấm Hủy
});

// Chép số tài khoản / số tiền / nội dung để dán vào app ngân hàng
$('#co-qr').addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  const el = b.previousElementSibling;
  const text = b.dataset.copy === 'num' ? el.textContent.replace(/\D/g, '') : el.textContent.trim();
  const ok = () => {
    toast(`Đã sao chép ${b.dataset.label}: ${el.textContent.trim()}`, $('#co-toast'));
    b.textContent = 'Đã chép'; b.classList.add('is-done');
    clearTimeout(b._t); b._t = setTimeout(() => { b.textContent = 'Sao chép'; b.classList.remove('is-done'); }, 1600);
  };
  const fail = () => getSelection().selectAllChildren(el); // trình duyệt chặn clipboard: bôi đen để khách tự chép
  try { navigator.clipboard.writeText(text).then(ok, fail); } catch { fail(); }
});
form.addEventListener('input', (e) => { if (e.target.getAttribute('aria-invalid') === 'true') fieldError(e.target.id, ''); });

/* ---------- Gửi đơn ---------- */
function fieldError(id, msg) {
  $(`#${id}-err`).textContent = msg;
  $(`#${id}`).closest('.field').classList.toggle('is-bad', !!msg);
  $(`#${id}`).setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#co-name').value.trim(), phone = $('#co-phone').value.trim();
  const okName = fieldError('co-name', name ? '' : 'Vui lòng nhập họ tên');
  const okPhone = fieldError('co-phone', validPhone(phone) ? '' : 'Số điện thoại chưa đúng (10 số, ví dụ 0912 345 678)');
  if (!okName || !okPhone) { $(okName ? '#co-phone' : '#co-name').focus(); return; }

  const bank = form.pay.value === 'bank';
  const o = {
    id: orderId, name, phone: phone.replace(/[\s.-]/g, ''), note: $('#co-note').value.trim(),
    pay: bank ? 'Chuyển khoản trước' : 'Thanh toán khi nhận hàng (COD)',
    status: bank ? 'Khách báo đã CK – chờ shop đối chiếu' : 'Chờ shop gọi xác nhận',
    items: items.map((it) => { const { price, sum } = line(it); return `• ${it.name}: ${it.qty} ${it.u} × ${formatVnd(price)} = ${formatVnd(sum)}`; }).join('\n'),
    total: cartTotal(items), website: form.website.value,
  };
  if (o.website) return done(o); // bot điền trường bẫy: giả vờ thành công, không gửi

  const btn = $('#co-submit');
  btn.disabled = true; btn.textContent = 'Đang gửi…';
  try {
    if (!cfg.orderUrl) throw new Error('chưa cấu hình "Link lưu đơn" trong data/shop.txt');
    // text/plain để không bị CORS preflight (Apps Script không trả lời OPTIONS)
    const res = await fetch(cfg.orderUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(o) });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'lỗi lưu đơn');
    done(o);
  } catch (err) {
    console.error(err);
    $('#co-msg').textContent = 'Chưa gửi được đơn, bạn kiểm tra mạng rồi bấm gửi lại giúp shop nhé. Giỏ hàng vẫn được giữ nguyên; nếu vẫn lỗi, bạn nhắn Messenger hoặc gọi shop.';
    $('#co-msg').hidden = false;
    syncPay();
  } finally {
    btn.disabled = false;
  }
});

function done(o) {
  dlg.close();
  $('#th-id').textContent = o.id;
  $('#th-total').textContent = formatVnd(o.total);
  $('#th-msg').textContent = o.pay.startsWith('Chuyển')
    ? 'Shop sẽ kiểm tra chuyển khoản và gọi điện xác nhận cho bạn sớm nhất.'
    : 'Shop sẽ gọi điện xác nhận đơn cho bạn sớm nhất.';
  $('#thanks').showModal();
  items = []; orderId = '';
  form.reset(); save();
}

document.addEventListener('click', (e) => {
  if (e.target.closest('.js-cart')) openCheckout();
  const c = e.target.closest('[data-close]');
  if (c) c.closest('dialog').close();
});
save();
