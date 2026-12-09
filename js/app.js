import { parseProducts, parseShop, stripAccents, formatVnd, tierFor } from './parse.js';
import { addToCart, setCartConfig } from './cart.js';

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
  fireworks($('#fireworks'), hero, () => [hero.clientWidth, hero.clientHeight],
    (w, h) => [w * (0.2 + Math.random() * 0.6), h * (0.15 + Math.random() * 0.35)],
    ['#FFD54F', '#FF8A80', '#FFF59D', '#F8BBD0', '#B9F6CA']);
  // shortcut: chỉ bật khi tải trang ở màn ≥1360px; đổi cỡ cửa sổ sau đó thì spot() tự bỏ lượt khi khe hẹp
  if (matchMedia('(min-width: 1360px)').matches) fireworks($('#side-fw'), $('#mau'), () => [innerWidth, innerHeight], (w, h) => {
    const gap = (w - 1140) / 2; // khoảng trống mỗi bên lưới (.shop rộng 1180, đệm 20)
    if (gap < 110) return null;
    const x = gap * (0.3 + Math.random() * 0.4);
    return [Math.random() < 0.5 ? x : w - x, h * (0.18 + Math.random() * 0.5)];
  }, ['#E53935', '#F5A623', '#D81B60', '#FB8C00', '#C62828']);
}

init().catch((err) => {
  console.error(err);
  $('#grid').innerHTML = `<li class="empty">Không tải được danh sách sản phẩm (${esc(err.message)}).</li>`;
}).finally(hideLoader);

async function init() {
  const [shopTxt, prodTxt] = await Promise.all([load('data/shop.txt'), load('data/san-pham.txt')]);
  applyShop(parseShop(shopTxt));
  products = parseProducts(prodTxt).map((p) => ({ ...p, _search: stripAccents([p.name, p.size, p.pack, ...p.tags].join(' ')) })); // bỏ mô tả chung: tìm theo từng mẫu cho đúng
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
  opener.addEventListener('click', open);
  $('#close-filters').addEventListener('click', close);
  $('#apply').addEventListener('click', close);
  $('#fbackdrop').addEventListener('click', close);
  panel.addEventListener('keydown', (e) => {
    if (!form.classList.contains('is-open')) return;
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab') return;
    // giữ focus trong sheet
    const f = [...panel.querySelectorAll('button, input')].filter((el) => el.offsetParent);
    const [first, last] = [f[0], f[f.length - 1]];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  matchMedia('(min-width: 641px)').addEventListener('change', close);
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
      <button type="button" class="card" data-i="${i}" style="--d:${(i % 4) * 60}ms">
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
$('#grid').addEventListener('click', (e) => {
  const c = cardList[Number(e.target.closest('.card')?.dataset.i)];
  if (c) openModal(c.p, c.img, c.v);
});
modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('.modal__close')) modal.close(); });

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

/* ---------- Tính tiền (theo set hoặc theo cái, không có mức tối thiểu) ---------- */
// Giá/đơn vị bán (t.set) là chuẩn để tính tổng; giá/cái chỉ để hiển thị
const perPiece = (t, setSize) => Math.round(t.set / setSize);
{
  const T = [{ min: 50, set: 1800 }, { min: 150, set: 1560 }];
  console.assert(tierFor(T, 1).set === 1800 && tierFor(T, 149).set === 1800 && tierFor(T, 150).set === 1560 && tierFor(T, 9999).set === 1560 && perPiece({ set: 17000 }, 6) === 2833, 'tierFor');
}
const qty = $('#calc-qty');
let calcP = null, calcName = '';

function setupCalc(p) {
  const u = p.sellUnit || p.unit || 'set';
  // showPcs: chỉ khi bán theo set VÀ biết 1 set mấy cái
  calcP = p.tiers?.length ? { ...p, u, showPcs: u === 'set' && p.setSize > 0 } : null;
  $('#m-calc').hidden = !calcP;
  if (!calcP) return;
  const { tiers, setSize, showPcs } = calcP;
  const n = (x) => x.toLocaleString('vi-VN');
  $('#calc-title').textContent = `Tính tiền theo ${u}`;
  $('#calc-label').textContent = `Số ${u}`;
  $('#calc-hint').textContent = showPcs ? `1 set = ${setSize} cái` : '';
  $('#calc-pcs-row').hidden = !showPcs;
  qty.min = 1; qty.value = 1;
  $('#calc-quick').innerHTML = tiers.map((t) => `<button type="button" class="chip" data-n="${t.min}">${n(t.min)} ${u}</button>`).join('');
  $('#calc-thead').innerHTML = `<tr><th scope="col">Số lượng</th>${showPcs ? '<th scope="col">Giá / cái</th>' : ''}<th scope="col">Giá / ${u}</th></tr>`;
  $('#calc-tiers').innerHTML = tiers.map((t, i) => {
    const next = tiers[i + 1];
    const from = i === 0 ? 1 : t.min;
    const range = next ? `${n(from)} – ${n(next.min - 1)} ${u}` : `Từ ${n(from)} ${u}`;
    return `<tr><td>${range}</td>${showPcs ? `<td>${formatVnd(perPiece(t, setSize))}</td>` : ''}<td>${formatVnd(t.set)}</td></tr>`;
  }).join('');
  calc();
}

function calc() {
  const p = calcP;
  if (!p) return;
  const q = Math.max(0, Math.floor(Number(qty.value) || 0));
  const t = tierFor(p.tiers, q), u = p.u;
  $('#calc-pcs').textContent = p.showPcs ? `${(q * p.setSize).toLocaleString('vi-VN')} cái` : '';
  $('#calc-unit').innerHTML = `${formatVnd(t.set)}/${u}` + (p.showPcs ? `<small>≈ ${formatVnd(perPiece(t, p.setSize))}/cái</small>` : '');
  $('#calc-total').textContent = q ? formatVnd(q * t.set) : '—';
  const save = (p.tiers[0].set - t.set) * q;
  $('#calc-save').textContent = save > 0 ? `Tiết kiệm ${formatVnd(save)} so với giá mua lẻ` : '';
  $('#calc-msg').hidden = true;
  $('#calc-add').disabled = !q;
  $('#calc-minus').disabled = q <= 1;
  [...$('#calc-tiers').rows].forEach((r, i) => r.classList.toggle('is-on', p.tiers[i] === t));
  $('#calc-quick').querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-on', Number(c.dataset.n) === q));
  $('#m-price').textContent = `${formatVnd(t.set)} / ${u}`;
}

const setQty = (n) => { qty.value = Math.max(1, n); calc(); };
qty.addEventListener('input', calc);
qty.addEventListener('blur', () => { if (calcP && !(Number(qty.value) >= 1)) setQty(1); });
$('#calc-minus').addEventListener('click', () => setQty((Math.floor(Number(qty.value)) || 0) - 1));
$('#calc-plus').addEventListener('click', () => setQty((Math.floor(Number(qty.value)) || 0) + 1));
$('#calc-quick').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) setQty(Number(c.dataset.n)); });

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

$('#calc-add').addEventListener('click', () => {
  const q = Math.floor(Number(qty.value));
  if (!(q >= 1)) return;
  const { u, setSize, showPcs, tiers } = calcP;
  addToCart({ key: calcName, name: calcName, u, setSize: showPcs ? setSize : 0, tiers: tiers.map(({ min, set }) => ({ min, set })) }, q);
  toast(`Đã thêm ${q} ${u} vào giỏ hàng`);
});
$('#calc-gocart').addEventListener('click', () => modal.close()); // nút có class js-cart: cart.js mở giỏ sau khi đóng modal

function openModal(p, start = 0, v = null) {
  const title = v?.name || p.name;
  calcName = title === p.name ? p.name : `${p.name} – ${title}`;
  const imgs = p.images.length ? p.images : [''];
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
  const u = p.sellUnit || p.unit || 'set';
  if (p.tiers?.length) $('#m-note').textContent = `Mua càng nhiều càng rẻ, nhập số ${u} bên dưới để tính tiền.`;
  setupCalc(p);
  modal.showModal(); // <dialog> tự giữ focus bên trong và đóng bằng Esc
  track.scrollLeft = 0; thumbs.scrollLeft = 0;
  cur = Math.min(start, total - 1);
  requestAnimationFrame(() => goTo(cur, false)); // đo kích thước sau khi modal đã hiện, mở đúng ảnh của mẫu
}

/* ---------- Hoa mai / đào rơi ---------- */
function petals() {
  const cv = $('#petals');
  const ctx = cv.getContext('2d');
  const colors = ['#F5C451', '#FFD54F', '#F8BBD0', '#F48FB1', '#FFE082'];
  let W, H, raf;
  const resize = () => { W = cv.width = innerWidth * devicePixelRatio; H = cv.height = innerHeight * devicePixelRatio; };
  resize(); addEventListener('resize', resize);
  const count = innerWidth < 600 ? 6 : 12; // ít, nhỏ: điểm xuyết chứ không che nội dung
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
  const tick = () => {
    ctx.clearRect(0, 0, W, H);
    for (const p of list) {
      p.sway += 0.015; p.y += p.vy; p.x += Math.sin(p.sway) * 0.6 * devicePixelRatio; p.rot += p.vr;
      if (p.y > H + 20) Object.assign(p, make(true));
      drawPetal(p);
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) tick(); });
}

/* ---------- Pháo hoa: trong header và 2 khoảng trống cạnh lưới sản phẩm ---------- */
// spot(w, h) trả về tâm nổ [x, y] theo px CSS, hoặc null để bỏ lượt
function fireworks(cv, watch, size, spot, colors) {
  const ctx = cv.getContext('2d');
  const dpr = devicePixelRatio || 1;
  const n = innerWidth < 600 ? 22 : 40; // ít hạt hơn trên điện thoại
  let parts = [], raf = 0, visible = true, last = 0;
  const resize = () => { const [w, h] = size(); cv.width = w * dpr; cv.height = h * dpr; };
  resize(); addEventListener('resize', resize);

  const burst = () => {
    const at = spot(cv.width / dpr, cv.height / dpr);
    if (!at) return;
    const [x, y] = [at[0] * dpr, at[1] * dpr];
    const c = colors[(Math.random() * colors.length) | 0];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283, v = (1.2 + Math.random() * 1.6) * dpr;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c });
    }
  };
  const tick = (t) => {
    if (t - last > 1400 + Math.random() * 900) { burst(); last = t; }
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.025 * dpr; p.vx *= 0.985; p.life -= 0.012;
      ctx.globalAlpha = Math.max(p.life, 0); ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.8 * dpr, 0, 6.283); ctx.fill();
    }
    parts = parts.filter((p) => p.life > 0);
    raf = requestAnimationFrame(tick);
  };
  // chỉ chạy khi vùng theo dõi đang hiện trên màn hình và tab đang mở; dừng thì xoá hạt còn đọng
  const sync = () => {
    cancelAnimationFrame(raf);
    if (visible && !document.hidden) raf = requestAnimationFrame(tick);
    else { parts = []; ctx.clearRect(0, 0, cv.width, cv.height); }
  };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(watch);
  document.addEventListener('visibilitychange', sync);
}
