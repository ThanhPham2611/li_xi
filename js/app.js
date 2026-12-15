import { parseProducts, parseShop, stripAccents, formatVnd, tierFor, applyPrices, cartKey, variantKeys } from './parse.js';
import { addToCart, setCartConfig, openCheckout, toast, repriceCart } from './cart.js';

const $ = (s, r = document) => r.querySelector(s);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Ảnh thiếu / chưa thêm → phong bao vẽ sẵn
const PLACEHOLDER = 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#FBEAD0"/><rect x="110" y="70" width="180" height="300" rx="16" fill="#C62828"/><path d="M110 86 200 190 290 86" fill="#A51D1D"/><circle cx="200" cy="200" r="34" fill="#F5C451"/><text x="200" y="430" font-family="sans-serif" font-size="22" fill="#8E1616" text-anchor="middle">Ảnh đang cập nhật</text></svg>`);
const imgSrc = (f) => (f ? 'images/' + encodeURI(f) : PLACEHOLDER);

async function load(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.text();
}

let products = [];
const state = { q: '', min: null, max: null, tags: new Set(), sort: '' };

const hideLoader = () => $('#loader').classList.add('done');
setTimeout(hideLoader, 3000); // chốt chặn: không bao giờ che trang quá 3s
$('#lights').innerHTML = '<i></i>'.repeat(40); // mỗi <i> là 1 đoạn dây võng 80px, thừa thì bị cắt
if (!reduceMotion) {
  const hero = $('.hero');
  const launch = fireworks($('#fireworks'), hero, () => [hero.clientWidth, hero.clientHeight],
    (w, h) => [w * (0.2 + Math.random() * 0.6), h * (0.15 + Math.random() * 0.3)],
    // màu sao theo muối kim loại thật: đỏ stronti, xanh lá bari, xanh dương đồng, tím, vàng natri, bạc magie
    [['#FF2A1A', '#FFD9D0'], ['#2BFF5A', '#E8FFEC'], ['#2F7BFF', '#DCE9FF'], ['#A64DFF', '#F2E3FF'], ['#FFB627', '#FFF4D0'], ['#DDE3FF', '#FFFFFF']]);
  // Trụ pháo hoa: bấm là bắn 1 quả to từ miệng trụ (CSS ẩn trụ khi người dùng tắt hiệu ứng chuyển động)
  const cannon = $('#cannon');
  cannon.addEventListener('click', () => {
    const h = hero.getBoundingClientRect(), c = cannon.getBoundingClientRect();
    const x = c.left + c.width / 2 - h.left, y = c.top + c.height * 0.2 - h.top; // miệng trụ
    const tx = Math.min(Math.max(x + (Math.random() - 0.65) * h.width * 0.35, h.width * 0.1), h.width * 0.9);
    launch([x, y], [tx, h.height * (0.12 + Math.random() * 0.2)], true);
    cannon.classList.add('is-used');
    cannon.animate([{ transform: 'none' }, { transform: 'translateY(5px) scaleY(.88)' }, { transform: 'translateY(-2px) scaleY(1.04)' }, { transform: 'none' }], { duration: 450, easing: 'ease-out' }); // giật lùi
  });
  // shortcut: chỉ bật khi tải trang ở màn ≥1360px; đổi cỡ cửa sổ sau đó thì spot() tự bỏ lượt khi khe hẹp
  if (matchMedia('(min-width: 1360px)').matches) fireworks($('#side-fw'), $('#mau'), () => [innerWidth, innerHeight], (w, h) => {
    const gap = (w - 1140) / 2; // khoảng trống mỗi bên lưới (.shop rộng 1180, đệm 20)
    if (gap < 110) return null;
    const x = gap * (0.3 + Math.random() * 0.4);
    return [Math.random() < 0.5 ? x : w - x, h * (0.18 + Math.random() * 0.5)];
  }, [['#E53935', '#B71C1C'], ['#2E7D32', '#1B5E20'], ['#1565C0', '#0D47A1'], ['#8E24AA', '#6A1B9A'], ['#F57C00', '#E65100']], [3600, 6000], true); // nền kem: lõi đậm thay vì trắng
}

// Chặn chuột phải / nhấn giữ (Android) và kéo ảnh ra ngoài. Trừ mã QR: khách cần lưu để chuyển khoản.
// shortcut: chỉ là rào chắn, ai cố vẫn chụp màn hình hoặc mở DevTools lấy được; muốn chắc thì đóng dấu logo lên ảnh.
const guardImg = (e) => { if (e.target instanceof HTMLImageElement && !e.target.closest('.qr')) e.preventDefault(); };
document.addEventListener('contextmenu', guardImg);
document.addEventListener('dragstart', guardImg);

init().catch((err) => {
  console.error(err);
  $('#grid').innerHTML = `<li class="empty">Không tải được danh sách sản phẩm (${esc(err.message)}).</li>`;
}).finally(hideLoader);

// Giá web + ẩn/hiện chỉnh ở trang admin (tab "Bảng giá" trong Google Sheet). Lỗi hoặc chậm → dùng giá trong san-pham.txt
async function webPrices(shop) {
  if (!shop.orderUrl) return null;
  try {
    const res = await fetch(shop.orderUrl + '?action=prices', { signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    return data.rows;
  } catch (err) {
    console.warn('Không tải được bảng giá, dùng giá trong file:', err);
    return null;
  }
}

async function init() {
  const shopP = load('data/shop.txt').then(parseShop);
  const [shop, prodTxt, rows] = await Promise.all([shopP, load('data/san-pham.txt'), shopP.then(webPrices)]);
  applyShop(shop);
  const list = parseProducts(prodTxt);
  products = (rows ? applyPrices(list, rows) : list).map((p) => ({ ...p, _search: stripAccents([p.name, p.size, p.pack, ...p.tags].join(' ')) })); // bỏ mô tả chung: tìm theo từng mẫu cho đúng
  const tiersByKey = new Map(products.filter((p) => p.tiers.length).flatMap((p) => variantKeys(p).map((k) => [k, cartTiers(p.tiers)])));
  repriceCart((key) => tiersByKey.get(key));
  buildTagChips();
  bindFilters();
  render();
  if (!reduceMotion) petals();
}

/* ---------- Shop info ---------- */
function applyShop(shop) {
  document.querySelectorAll('[data-shop]').forEach((el) => { if (shop[el.dataset.shop]) el.textContent = shop[el.dataset.shop]; });
  if (shop.name) document.title = `${shop.name} · Lì Xì Tết Đinh Mùi 2027`;
  const fb = shop.facebook || '';
  const fbUser = fb.match(/facebook\.com\/([^/?#]+)/i)?.[1];
  const messenger = shop.messenger || (fbUser ? `https://m.me/${fbUser}` : '');
  const phone = (shop.phone || '').replace(/[^\d+]/g, '');
  document.querySelectorAll('.js-fb').forEach((a) => (a.href = fb || '#'));
  document.querySelectorAll('.js-messenger').forEach((a) => (a.href = messenger || fb || '#'));
  document.querySelectorAll('.js-phone').forEach((a) => (a.href = phone ? `tel:${phone}` : '#'));
  const pretty = phone.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3');
  if (phone) document.querySelectorAll('.js-phone-num').forEach((el) => (el.textContent = pretty));
  setCartConfig({ orderUrl: shop.orderUrl || '', qr: shop.qr || '' });
}

/* ---------- Filters ---------- */
function buildTagChips() {
  const counts = new Map();
  products.forEach((p) => p.tags.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
  $('#tag-chips').innerHTML = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => `<button type="button" class="chip" aria-pressed="false" data-tag="${esc(t)}">${esc(t)}</button>`)
    .join('');
}

function bindFilters() {
  let timer;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = stripAccents(e.target.value.trim()); render(); }, 150);
  });
  $('#sort-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    pick('#sort-chips', chip);
    state.sort = chip.dataset.sort; render();
  });

  $('#price-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    pick('#price-chips', chip);
    $('#min').value = chip.dataset.min; $('#max').value = chip.dataset.max;
    readRange();
  });
  const onRange = () => { pick('#price-chips', null); readRange(); };
  $('#min').addEventListener('input', onRange);
  $('#max').addEventListener('input', onRange);

  $('#tag-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const t = chip.dataset.tag;
    state.tags.has(t) ? state.tags.delete(t) : state.tags.add(t);
    chip.classList.toggle('is-on'); chip.setAttribute('aria-pressed', state.tags.has(t));
    render();
  });

  $('#reset').addEventListener('click', () => {
    $('#q').value = ''; $('#min').value = ''; $('#max').value = '';
    Object.assign(state, { q: '', min: null, max: null, sort: '' });
    state.tags.clear();
    document.querySelectorAll('#tag-chips .chip').forEach((c) => { c.classList.remove('is-on'); c.setAttribute('aria-pressed', 'false'); });
    pick('#price-chips', $('#price-chips .chip'));
    pick('#sort-chips', $('#sort-chips .chip'));
    render();
  });

  bindSheet();
}

// Chọn 1 chip trong nhóm (null = bỏ chọn hết)
function pick(group, chip) {
  document.querySelectorAll(group + ' .chip').forEach((c) => {
    c.classList.toggle('is-on', c === chip); c.setAttribute('aria-pressed', c === chip);
  });
}

/* ---------- Bottom sheet bộ lọc (chỉ dùng trên mobile, CSS quyết định hiển thị) ---------- */
function bindSheet() {
  const form = $('#filters'), panel = $('#fpanel'), opener = $('#open-filters');
  const open = () => {
    form.classList.add('is-open'); opener.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    $('#close-filters').focus();
  };
  const close = () => {
    if (!form.classList.contains('is-open')) return;
    form.classList.remove('is-open'); opener.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    opener.focus();
  };
  const desk = matchMedia('(min-width: 641px)');
  // Desktop: nút Lọc chỉ hiện khi bộ lọc đã thu gọn, bấm để mở/thu tại chỗ (không khóa cuộn như sheet)
  opener.addEventListener('click', () => {
    if (!desk.matches) return open();
    opener.setAttribute('aria-expanded', form.classList.toggle('is-open'));
  });
  // Thu gọn khi tiêu đề mục cuộn khỏi màn hình (bộ lọc sắp dính đỉnh). Trễ 10px chống lật qua lại do lệch lẻ pixel.
  const head = $('.section-head');
  let compact = false;
  addEventListener('scroll', () => {
    const c = head.getBoundingClientRect().bottom < (compact ? 10 : 0);
    if (c === compact) return;
    compact = c;
    if (c) form.style.setProperty('--ph', panel.scrollHeight + 'px'); // chiều cao phần thu, để CSS bù vào margin
    form.classList.toggle('is-compact', c);
    if (!c && desk.matches) { form.classList.remove('is-open'); opener.setAttribute('aria-expanded', 'false'); }
  }, { passive: true });
  $('#close-filters').addEventListener('click', close);
  $('#apply').addEventListener('click', close);
  const backdrop = $('#fbackdrop');
  backdrop.addEventListener('click', close);
  // Vuốt xuống để đóng (như sheet iOS): chỉ khi nội dung sheet đang ở đầu. Sheet chạy theo ngón tay, nền mờ nhạt dần;
  // thả quá 1/4 chiều cao hoặc vuốt nhanh thì đóng, không thì bật về. Lệch < 8px coi như chạm để không nuốt cú bấm chip.
  let y0 = null, dy = 0, drag = false, lastY = 0, lastT = 0, v = 0;
  panel.addEventListener('touchstart', (e) => {
    y0 = desk.matches || panel.scrollTop > 0 ? null : e.touches[0].clientY;
    drag = false; dy = 0; v = 0;
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    const y = e.touches[0].clientY;
    if (!drag) {
      if (Math.abs(y - y0) < 8) return;
      if (y < y0) { y0 = null; return; } // kéo lên = cuộn nội dung như thường
      drag = true; y0 = y; lastY = y; lastT = e.timeStamp;
      panel.style.transition = backdrop.style.transition = 'none';
    }
    e.preventDefault();
    v = (y - lastY) / Math.max(1, e.timeStamp - lastT); lastY = y; lastT = e.timeStamp;
    dy = Math.max(0, y - y0);
    panel.style.transform = `translateY(${dy}px)`;
    backdrop.style.opacity = 1 - dy / panel.offsetHeight;
  }, { passive: false });
  const release = (e) => {
    y0 = null;
    if (!drag) return;
    drag = false;
    // bỏ style kéo tay → CSS chuyển tiếp từ chỗ đang thả về đóng (bỏ .is-open) hoặc về chỗ cũ
    panel.style.transition = backdrop.style.transition = panel.style.transform = backdrop.style.opacity = '';
    if (e.type === 'touchend' && (dy > panel.offsetHeight / 4 || v > 0.5)) close();
  };
  panel.addEventListener('touchend', release);
  panel.addEventListener('touchcancel', release);
  panel.addEventListener('keydown', (e) => {
    if (!form.classList.contains('is-open')) return;
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab' || desk.matches) return;
    // giữ focus trong sheet (chỉ mobile; desktop là vùng mở rộng, không phải modal)
    const f = [...panel.querySelectorAll('button, input')].filter((el) => el.offsetParent);
    const [first, last] = [f[0], f[f.length - 1]];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  desk.addEventListener('change', close);
}

function readRange() {
  const num = (v) => (v === '' ? null : Number(v));
  state.min = num($('#min').value); state.max = num($('#max').value);
  render();
}

// Mỗi mẫu thiết kế (variant) là 1 card; sản phẩm chưa tách mẫu → 1 card dùng ảnh đầu
const variantsOf = (p) => (p.variants?.length ? p.variants : [{ image: p.images[0], name: p.name, desc: '' }])
  .map((v) => ({ p, v, img: Math.max(0, p.images.indexOf(v.image)), _search: stripAccents(`${v.name} ${v.desc || ''}`) }));

function filtered() {
  const priceOn = state.min != null || state.max != null;
  const list = products.filter((p) =>
    // Đang lọc giá thì ẩn mẫu "Liên hệ" (không có giá)
    (!priceOn || (p.price != null && (state.min == null || p.price >= state.min) && (state.max == null || p.price <= state.max))) &&
    (!state.tags.size || p.tags.some((t) => state.tags.has(t))));
  if (state.sort) {
    const dir = state.sort === 'asc' ? 1 : -1;
    // mẫu "Liên hệ" luôn xuống cuối
    list.sort((a, b) => (a.price == null) - (b.price == null) || (a.price - b.price) * dir || 0);
  }
  const words = state.q ? state.q.split(/\s+/) : [];
  return list.flatMap(variantsOf).filter((c) => words.every((w) => c._search.includes(w) || c.p._search.includes(w)));
}

/* ---------- Render ---------- */
let io, cardList = [];
function render() {
  const list = filtered();
  const all = products.reduce((n, p) => n + variantsOf(p).length, 0);
  document.querySelectorAll('.js-count').forEach((el) => (el.textContent = `${list.length} / ${all} mẫu`));
  $('#apply-n').textContent = list.length;
  const active = (state.min != null || state.max != null) + state.tags.size + !!state.sort;
  $('#fbadge').hidden = !active; $('#fbadge').textContent = active;
  $('#empty').hidden = list.length > 0;
  cardList = list;
  $('#grid').innerHTML = list.map(({ p, v }, i) => `
    <li>
      <button type="button" class="card" data-i="${i}" style="--d:${(i % 4) * 80}ms">
        <div class="card__img">
          ${p.badge ? `<span class="card__badge">★ ${esc(p.badge)}</span>` : ''}
          <img src="${imgSrc(v.image)}" alt="${esc(v.name)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${PLACEHOLDER}'">
        </div>
        <div class="card__body">
          ${v.name !== p.name ? `<span class="card__type">${esc(p.name)}</span>` : p.tags[0] ? `<span class="card__type">${esc(p.tags[0])}</span>` : ''}
          <span class="card__name">${esc(v.name)}</span>
          ${p.pack || p.size ? `<span class="card__meta">${esc([p.size, p.pack].filter(Boolean).join(' · '))}</span>` : ''}
          <span class="card__foot">
            ${p.price == null ? '<span class="price price--contact">Liên hệ</span>' : `<span class="price">${formatVnd(p.price)}${p.unit ? `<small>/${esc(p.unit)}</small>` : ''}</span>`}
            <span class="card__more" aria-hidden="true">Chi tiết →</span>
          </span>
        </div>
      </button>
    </li>`).join('');

  const cards = document.querySelectorAll('.card');
  if (reduceMotion || !('IntersectionObserver' in window)) return cards.forEach((c) => c.classList.add('in'));
  io?.disconnect();
  io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { rootMargin: '0px 0px -40px' });
  cards.forEach((c) => io.observe(c));
}

/* ---------- Modal ---------- */
const modal = $('#modal');
// Mở/đóng kiểu App Store: ảnh bay từ thẻ phóng thành ảnh lớn, đóng thì thu về đúng thẻ (View Transitions API).
// Trình duyệt chưa hỗ trợ hoặc người dùng tắt hiệu ứng → mở/đóng như cũ. to() đọc sau khi DOM đã đổi.
let openedImg = null;
const slideImg = () => track.children[cur]?.querySelector('img');
function morph(from, to, update) {
  if (reduceMotion || !document.startViewTransition || !from) return update();
  const root = document.documentElement;
  from.style.viewTransitionName = 'pimg'; root.classList.add('vt');
  document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    update();
    const el = to(); if (el) el.style.viewTransitionName = 'pimg';
  }).finished.finally(() => { const el = to(); if (el) el.style.viewTransitionName = ''; root.classList.remove('vt'); });
}
$('#grid').addEventListener('click', (e) => {
  const card = e.target.closest('.card'), c = cardList[Number(card?.dataset.i)];
  if (!c) return;
  openedImg = card.querySelector('img');
  morph(openedImg, slideImg, () => openModal(c.p, c.img, c.v));
});
modal.addEventListener('click', (e) => {
  // mờ dần rồi mới đóng thật (CSS tắt mọi animation khi giảm chuyển động → đóng ngay, không chờ animationend)
  if (e.target === modal || e.target.closest('.modal__close')) morph(slideImg(), () => openedImg, () => (reduceMotion ? modal.close() : modal.classList.add('closing')));
});
modal.addEventListener('animationend', (e) => { if (e.animationName === 'fade-out') modal.close(); });
modal.addEventListener('close', () => modal.classList.remove('closing')); // đóng kiểu khác (Esc, Mua ngay) giữa chừng cũng không kẹt trạng thái

/* Gallery: ảnh chính trượt (scroll-snap, vuốt được trên mobile) + dải ảnh nhỏ có mũi tên 2 đầu */
const track = $('#m-track'), rail = $('#m-rail'), thumbs = $('#m-thumbs');
let cur = 0, total = 0;
const fallback = 'onerror="this.onerror=null;this.src=\'' + PLACEHOLDER + '\'"';

function goTo(i, smooth = true) {
  cur = Math.max(0, Math.min(total - 1, i));
  track.scrollTo({ left: cur * track.clientWidth, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
  syncGallery();
}

function syncGallery() {
  $('#m-count').textContent = `${cur + 1} / ${total}`;
  $('#m-prev').hidden = cur === 0;
  $('#m-next').hidden = cur >= total - 1;
  const btns = thumbs.children;
  [...btns].forEach((b, j) => b.setAttribute('aria-current', j === cur));
  const b = btns[cur]; // giữ ảnh nhỏ đang chọn luôn nằm trong khung
  if (b) {
    const pad = 40;
    if (b.offsetLeft - pad < thumbs.scrollLeft) thumbs.scrollLeft = b.offsetLeft - pad;
    else if (b.offsetLeft + b.offsetWidth + pad > thumbs.scrollLeft + thumbs.clientWidth) thumbs.scrollLeft = b.offsetLeft + b.offsetWidth + pad - thumbs.clientWidth;
  }
  syncRail();
}

function syncRail() {
  const atStart = thumbs.scrollLeft <= 2;
  const atEnd = thumbs.scrollLeft + thumbs.clientWidth >= thumbs.scrollWidth - 2;
  $('#t-prev').hidden = atStart; $('#t-next').hidden = atEnd;
  rail.classList.toggle('can-prev', !atStart); rail.classList.toggle('can-next', !atEnd);
}

let scrollRaf;
track.addEventListener('scroll', () => {
  cancelAnimationFrame(scrollRaf);
  scrollRaf = requestAnimationFrame(() => {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i !== cur) { cur = i; syncGallery(); }
  });
});
thumbs.addEventListener('scroll', syncRail);
thumbs.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) goTo([...thumbs.children].indexOf(b));
});
$('#m-prev').addEventListener('click', () => goTo(cur - 1));
$('#m-next').addEventListener('click', () => goTo(cur + 1));
$('#t-prev').addEventListener('click', () => thumbs.scrollBy({ left: -thumbs.clientWidth * 0.8, behavior: reduceMotion ? 'auto' : 'smooth' }));
$('#t-next').addEventListener('click', () => thumbs.scrollBy({ left: thumbs.clientWidth * 0.8, behavior: reduceMotion ? 'auto' : 'smooth' }));
modal.addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return; // đang gõ số set
  if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(cur - 1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); goTo(cur + 1); }
});
addEventListener('resize', () => { if (modal.open) goTo(cur, false); });

/* ---------- Chọn số lượng + mua (1 giá cố định, theo set hoặc theo cái) ---------- */
const perPiece = (t, setSize) => Math.round(t.set / setSize);
console.assert(perPiece({ set: 15000 }, 6) === 2500, 'perPiece');
const qty = $('#calc-qty');
let calcP = null, calcName = '';

function setupCalc(p) {
  const u = p.sellUnit || p.unit || 'set';
  // showPcs: chỉ khi bán theo set VÀ biết 1 set mấy cái
  calcP = p.tiers?.length ? { ...p, u, showPcs: u === 'set' && p.setSize > 0 } : null;
  $('#m-calc').hidden = !calcP;
  $('#m-buy').hidden = !calcP;
  $('#m-ask').hidden = !!calcP; // chưa có giá → chỉ còn nút nhắn hỏi giá
  if (!calcP) return;
  $('#calc-label').textContent = `Số lượng (${u})`;
  $('#calc-hint').textContent = calcP.showPcs ? `1 set = ${p.setSize} cái` : '';
  $('#m-note').textContent = calcP.showPcs ? `≈ ${formatVnd(perPiece(p.tiers[0], p.setSize))} / cái` : '';
  qty.min = 1; qty.value = 1;
  calc();
}

function calc() {
  const p = calcP;
  if (!p) return;
  const q = Math.max(0, Math.floor(Number(qty.value) || 0));
  const pcs = p.showPcs && q ? ` · ${(q * p.setSize).toLocaleString('vi-VN')} cái` : '';
  $('#calc-total').textContent = q ? formatVnd(q * tierFor(p.tiers, q).set) + pcs : '—';
  $('#calc-add').disabled = $('#calc-buy').disabled = !q;
  $('#calc-minus').disabled = q <= 1;
}

const setQty = (n) => { qty.value = Math.max(1, n); calc(); };
qty.addEventListener('input', calc);
qty.addEventListener('blur', () => { if (calcP && !(Number(qty.value) >= 1)) setQty(1); });
$('#calc-minus').addEventListener('click', () => setQty((Math.floor(Number(qty.value)) || 0) - 1));
$('#calc-plus').addEventListener('click', () => setQty((Math.floor(Number(qty.value)) || 0) + 1));

const cartTiers = (tiers) => tiers.map(({ min, set }) => ({ min, set }));

function addCurrent() {
  const q = Math.floor(Number(qty.value));
  if (!calcP || !(q >= 1)) return 0;
  const { u, setSize, showPcs, tiers } = calcP;
  addToCart({ key: calcName, name: calcName, u, setSize: showPcs ? setSize : 0, tiers: cartTiers(tiers) }, q);
  return q;
}
// Ảnh sản phẩm bay vào nút giỏ hàng. popover → nằm ở top layer, nổi trên cả <dialog> đang mở
function flyToCart() {
  const fab = $('.fab--cart'), img = track.children[cur]?.querySelector('img');
  const bump = () => fab?.animate([{ scale: 1 }, { scale: 1.25 }, { scale: 1 }], { duration: 400, easing: 'ease-out' });
  const to = fab?.getBoundingClientRect(), from = img?.getBoundingClientRect();
  if (reduceMotion || !to?.width || !from?.width || !HTMLElement.prototype.showPopover) return bump();
  const s = 72, fly = document.createElement('img');
  fly.src = img.currentSrc || img.src; fly.alt = ''; fly.className = 'fly'; fly.popover = 'manual';
  document.body.append(fly); fly.showPopover();
  const x0 = from.left + from.width / 2 - s / 2, y0 = from.top + from.height / 2 - s / 2;
  const x1 = to.left + to.width / 2 - s / 2, y1 = to.top + to.height / 2 - s / 2;
  fly.animate([
    { transform: `translate(${x0}px, ${y0}px) scale(1.6)`, opacity: 0.9 },
    { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 80}px) scale(1)`, opacity: 1, offset: 0.45 }, // vòng cung lên trên
    { transform: `translate(${x1}px, ${y1}px) scale(0.3)`, opacity: 0.6 },
  ], { duration: 750, easing: 'cubic-bezier(.5, 0, .3, 1)' }).finished.then(() => { fly.remove(); bump(); });
}
$('#calc-add').addEventListener('click', () => { const q = addCurrent(); if (q) { flyToCart(); toast(`Đã thêm ${q} ${calcP.u} vào giỏ hàng`); } });
$('#calc-buy').addEventListener('click', () => { if (addCurrent()) { modal.close(); openCheckout(); } });

function openModal(p, start = 0, v = null) {
  calcName = cartKey(p, v?.name || p.name);
  const title = v?.name || p.name;
  // Mỗi mẫu là 1 card riêng → chỉ hiện ảnh của mẫu đó, không kèm ảnh các mẫu khác cùng sản phẩm
  const imgs = v ? [v.image] : p.images.length ? p.images : [''];
  total = imgs.length; cur = 0;
  track.innerHTML = imgs.map((f, i) =>
    `<div class="slide"><img src="${imgSrc(f)}" alt="${esc(p.name)} — ảnh ${i + 1}/${total}" ${i ? 'loading="lazy"' : ''} decoding="async" ${fallback}></div>`).join('');
  thumbs.innerHTML = imgs.map((f, i) =>
    `<button type="button" aria-label="Xem ảnh ${i + 1}"><img src="${imgSrc(f)}" alt="" loading="lazy" decoding="async" ${fallback}></button>`).join('');
  rail.hidden = total < 2;
  $('#m-count').hidden = total < 2;

  $('#m-type').textContent = title !== p.name ? p.name : p.tags[0] || 'Lì xì Tết';
  $('#m-badge').hidden = !p.badge;
  $('#m-badge').textContent = p.badge ? `★ ${p.badge}` : '';
  $('#m-name').textContent = title;
  $('#m-price').textContent = p.price == null ? 'Liên hệ báo giá' : formatVnd(p.price) + (p.unit ? ' / ' + p.unit : '');
  $('#m-price').classList.toggle('price--contact', p.price == null);
  $('#m-other').textContent = p.otherPrices.length ? 'Giá khác: ' + p.otherPrices.map(formatVnd).join(' · ') : '';
  $('#m-note').textContent = p.price == null ? 'Giá tốt theo số lượng, nhắn Messenger để shop báo giá ngay.' : '';
  $('#m-specs').innerHTML = [['Kích thước', p.size], ['Quy cách', p.pack], ['Số ảnh mẫu', total > 1 ? `${total} ảnh` : '']]
    .filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
  $('#m-tags').innerHTML = p.tags.map((t) => `<span>${esc(t)}</span>`).join('');
  $('#m-desc').textContent = [v?.desc, p.desc].filter(Boolean).join('\n\n');
  setupCalc(p);
  modal.classList.toggle('morph', document.documentElement.classList.contains('vt')); // morph() đã gắn .vt nếu đang bay ảnh
  modal.showModal(); // <dialog> tự giữ focus bên trong và đóng bằng Esc
  track.scrollLeft = 0; thumbs.scrollLeft = 0;
  cur = Math.min(start, total - 1);
  requestAnimationFrame(() => goTo(cur, false)); // đo kích thước sau khi modal đã hiện, mở đúng ảnh của mẫu
}

/* ---------- Hoa mai / đào rơi ---------- */
function petals() {
  const cv = $('#petals'), hero = $('.hero');
  const ctx = cv.getContext('2d');
  const colors = ['#F5C451', '#FFD54F', '#F8BBD0', '#F48FB1', '#FFE082'];
  let W, H, raf = 0, prev = 0, on = true;
  const resize = () => { W = cv.width = hero.clientWidth * devicePixelRatio; H = cv.height = hero.clientHeight * devicePixelRatio; };
  resize(); new ResizeObserver(resize).observe(hero);
  const count = innerWidth < 600 ? 6 : 10; // ít, nhỏ: điểm xuyết chứ không che nội dung
  const make = (top) => ({
    x: Math.random() * W, y: top ? -20 : Math.random() * H, r: (3 + Math.random() * 2.5) * devicePixelRatio,
    vy: (0.3 + Math.random() * 0.45) * devicePixelRatio, sway: Math.random() * 6.28, rot: Math.random() * 6.28,
    vr: (Math.random() - 0.5) * 0.04, c: colors[(Math.random() * colors.length) | 0],
  });
  const list = Array.from({ length: count }, () => make(false));

  const drawPetal = (p) => { // hoa 5 cánh nhỏ
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c; ctx.globalAlpha = 0.7;
    for (let k = 0; k < 5; k++) { ctx.rotate(1.2566); ctx.beginPath(); ctx.ellipse(0, p.r * 0.55, p.r * 0.38, p.r * 0.6, 0, 0, 6.28); ctx.fill(); }
    ctx.fillStyle = '#C62828'; ctx.beginPath(); ctx.arc(0, 0, p.r * 0.18, 0, 6.28); ctx.fill(); ctx.restore();
  };
  const tick = (t) => {
    const k = Math.min(Math.max(0, t - prev) / 16.667, 3); prev = t; // theo thời gian thực: màn 120Hz không rơi nhanh gấp đôi
    ctx.clearRect(0, 0, W, H);
    for (const p of list) {
      p.sway += 0.015 * k; p.y += p.vy * k; p.x += Math.sin(p.sway) * 0.6 * devicePixelRatio * k; p.rot += p.vr * k;
      if (p.y > H + 20) Object.assign(p, make(true));
      drawPetal(p);
    }
    raf = requestAnimationFrame(tick);
  };
  // chỉ chạy khi phần đầu trang đang hiện và tab đang mở
  const sync = () => { cancelAnimationFrame(raf); if (on && !document.hidden) { prev = performance.now(); raf = requestAnimationFrame(tick); } };
  new IntersectionObserver((es) => { on = es[es.length - 1].isIntersecting; sync(); }).observe(hero);
  document.addEventListener('visibilitychange', sync);
}

/* ---------- Pháo hoa: trong header và 2 khoảng trống cạnh lưới sản phẩm ---------- */
// Quả pháo bay lên (kéo đuôi tàn lửa), lên tới đỉnh thì nổ. Vật lý tính theo khung 60fps, nhân hệ số k
// theo thời gian thực nên màn 120Hz không chạy nhanh gấp đôi.
// spot(w, h) trả về tâm nổ [x, y] theo px CSS, hoặc null để bỏ lượt. colors = [[quầng, lõi], …]; every = [min, max] ms giữa 2 lần tự bắn;
// light = nền sáng (kem): tàn lửa dừng ở màu cam và không cộng sáng, vì trắng/vàng nhạt chìm vào nền.
// Trả về launch([x, y] gốc, [x, y] đích, big) để bắn tay (trụ pháo).
function fireworks(cv, watch, size, spot, colors, every = [2600, 4400], light = false) {
  const ctx = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2); // màn 3x vẽ bằng 2x: đỡ ~2 lần điểm ảnh, mắt không phân biệt được
  const many = innerWidth < 600 ? 0.6 : 1; // ít hạt hơn trên điện thoại
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = () => colors[(Math.random() * colors.length) | 0];
  let rockets = [], sparks = [], flashes = [], raf = 0, visible = true, prev = 0, next = 0;
  const resize = () => { const [w, h] = size(); cv.width = w * dpr; cv.height = h * dpr; };
  resize(); addEventListener('resize', resize);
  new ResizeObserver(resize).observe(watch); // hero cao lên khi tên shop/font tải xong → canvas không bị kéo méo

  // Tàn lửa than/sắt (đuôi quả pháo, liễu rủ, lách tách) nguội dần theo đời hạt: trắng → vàng kim → cam → đỏ thẫm
  const RAMP = [[150, 24, 8], [255, 96, 20], [255, 160, 50], [255, 208, 120], [255, 248, 230]].reduce((out, c, i, a) => {
    if (i) for (let f = 0; f < 1; f += 0.125) out.push(`rgb(${c.map((v, n) => Math.round(a[i - 1][n] + (v - a[i - 1][n]) * f)).join()})`);
    return out;
  }, []).concat('rgb(255,248,230)');
  const ember = (life) => RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round(life * (light ? 12 : RAMP.length - 1))))];
  // col = [quầng, lõi] cho sao màu; null = tàn lửa than (màu theo nhiệt)
  const spark = (x, y, vx, vy, col, o) => sparks.push({ x, y, vx, vy, col, life: 1, decay: 0.03, drag: 0.94, g: 0.01, w: 1.2, trail: 1, ...o });

  // Bay từ (x, y) lên đúng đỉnh tại (tx, ty) sau t khung: vy0 = 2·Δy/t, giảm tốc đều g = -vy0/t
  const launch = ([x, y], [tx, ty], big = false) => {
    if (rockets.length >= 8 || sparks.length > 3000) return; // bấm/giữ Enter liên tục: chặn để không ì máy
    [x, y, tx, ty] = [x * dpr, y * dpr, tx * dpr, ty * dpr];
    const t = rnd(75, 100); // ≈ 1,3–1,7 giây bay lên
    const vy = (2 * (ty - y)) / t;
    rockets.push({ x, y, vx: (tx - x) / t, vy, g: -vy / t, big, col: pick() });
    if (big) for (let i = 0; i < 16; i++) spark(x, y, rnd(-0.9, 0.9) * dpr, rnd(-2.6, -0.8) * dpr, null, { decay: rnd(0.03, 0.05) }); // lửa phụt ở miệng trụ
  };

  const burst = (x, y, col, big) => {
    const type = ['peony', 'peony', 'ring', 'willow', 'crackle', 'glitter'][(Math.random() * 6) | 0];
    const n = Math.round((type === 'ring' ? 60 : 100) * many * (big ? 1.5 : 1));
    const speed = rnd(1.8, 2.4) * dpr * (big ? 1.25 : 1);
    const gold = type === 'willow' || type === 'crackle'; // 2 kiểu này là tàn lửa than, không phải sao màu
    const pistil = !gold && type !== 'ring' && Math.random() < 0.4 ? pick() : null; // nhụy: lõi trong khác màu, nở nhỏ hơn
    const change = !gold && Math.random() < 0.3 ? pick() : null; // sao đổi màu giữa chừng
    const tilt = rnd(0, 3.14), squash = rnd(0.3, 1); // vòng tròn nghiêng trong không gian 3D
    for (let i = 0; i < n; i++) {
      const inner = pistil && i % 10 < 3;
      let vx, vy;
      if (type === 'ring') {
        const a = (i / n) * 6.283, rx = Math.cos(a) * speed, ry = Math.sin(a) * speed * squash;
        vx = rx * Math.cos(tilt) - ry * Math.sin(tilt); vy = rx * Math.sin(tilt) + ry * Math.cos(tilt);
      } else {
        // hạt rải đều trên mặt cầu rồi chiếu xuống 2D → giữa dày, rìa sáng như pháo thật
        const a = Math.random() * 6.283, s = speed * Math.sqrt(1 - rnd(-1, 1) ** 2) * rnd(0.92, 1.05) * (inner ? 0.45 : 1);
        vx = Math.cos(a) * s; vy = Math.sin(a) * s;
      }
      spark(x, y, vx, vy, gold ? null : inner ? pistil : col, type === 'willow'
        ? { decay: rnd(0.004, 0.0055), drag: 0.965, g: 0.018, w: 1.8, trail: 7 } // liễu rủ: tàn lâu, rơi chậm, đuôi dài
        : { decay: rnd(0.0065, 0.009), drag: 0.98, g: 0.028, w: 2.2, trail: 4, crackle: type === 'crackle', glitter: type === 'glitter', next: inner ? null : change });
    }
    flashes.push({ x, y, life: 1, r: speed * 45 });
  };

  const tick = (t) => {
    const k = Math.min(Math.max(0, t - prev) / 16.667, 3); prev = t;
    if (t >= next) {
      next = t + rnd(every[0], every[1]);
      const w = cv.width / dpr, h = cv.height / dpr, at = spot(w, h);
      if (at) launch([at[0] + rnd(-40, 40), h + 10], at);
    }
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter'; // nền tối: hạt chồng lên nhau sáng rực như ánh lửa
    ctx.lineCap = 'round';

    for (const f of flashes) { // chớp sáng lúc nổ
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(255,236,200,${0.32 * f.life})`); g.addColorStop(1, 'rgba(255,236,200,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      f.life -= 0.07 * k;
    }
    flashes = flashes.filter((f) => f.life > 0);

    for (const r of rockets) {
      r.x += r.vx * k; r.y += r.vy * k; r.vy += r.g * k; r.vx += rnd(-0.02, 0.02) * dpr * k; // hơi lắc như pháo thật
      // đuôi là tàn than vàng kim nguội dần (pháo thật không kéo đuôi màu), đầu trắng nóng
      if (Math.random() < 0.9 * k) spark(r.x, r.y, rnd(-0.3, 0.3) * dpr, rnd(0.3, 1) * dpr, null, { life: rnd(0.6, 0.9), decay: rnd(0.025, 0.04) });
      ctx.globalAlpha = 0.5; ctx.fillStyle = ember(0.7); ctx.beginPath(); ctx.arc(r.x, r.y, 3 * dpr, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = ember(1); ctx.beginPath(); ctx.arc(r.x, r.y, 1.4 * dpr, 0, 6.283); ctx.fill();
      if (r.vy >= 0) { r.done = true; burst(r.x, r.y, r.col, r.big); }
    }
    rockets = rockets.filter((r) => !r.done);

    for (const p of sparks) {
      const d = p.drag ** k;
      p.vx *= d; p.vy = p.vy * d + p.g * dpr * k; p.x += p.vx * k; p.y += p.vy * k; p.life -= p.decay * k;
      if (p.crackle && !p.split && p.life < 0.35) { // nổ lách tách: tách thành tia trắng nhỏ
        p.split = true;
        for (let i = 0; i < 3; i++) spark(p.x, p.y, rnd(-1.2, 1.2) * dpr, rnd(-1.2, 1.2) * dpr, null, { life: 1, decay: 0.06, drag: 0.9 });
      }
      if (p.next && p.life < 0.5) { p.col = p.next; p.next = null; } // sao đổi màu: chuyển hẳn, không pha
      // sáng hết cỡ tới nửa đời rồi tắt êm; riêng sao glitter nhấp nháy ở cuối
      const fade = Math.min(1, p.life * 2.2);
      const a = Math.max(0, p.glitter && p.life < 0.45 ? fade * (Math.random() < 0.45 ? 1 : 0.12) : fade);
      const w = p.w * dpr * (0.5 + 0.5 * p.life), hot = p.col ? null : ember(p.life);
      ctx.beginPath(); ctx.moveTo(p.x - p.vx * p.trail, p.y - p.vy * p.trail); ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = hot || p.col[0]; ctx.globalAlpha = a * 0.3; ctx.lineWidth = w * 3.4; ctx.stroke(); // quầng màu
      ctx.strokeStyle = hot || p.col[1]; ctx.globalAlpha = a; ctx.lineWidth = w; ctx.stroke(); // lõi nóng
    }
    sparks = sparks.filter((p) => p.life > 0);
    ctx.globalCompositeOperation = 'source-over';
    raf = requestAnimationFrame(tick);
  };
  // chỉ chạy khi vùng theo dõi đang hiện trên màn hình và tab đang mở; dừng thì xoá hạt còn đọng
  const sync = () => {
    cancelAnimationFrame(raf);
    if (visible && !document.hidden) { prev = performance.now(); raf = requestAnimationFrame(tick); }
    else { rockets = []; sparks = []; flashes = []; ctx.clearRect(0, 0, cv.width, cv.height); }
  };
  new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; sync(); }).observe(watch); // lấy trạng thái mới nhất
  document.addEventListener('visibilitychange', sync);
  return launch;
}
