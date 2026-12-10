// Tách thông tin sản phẩm từ text tự do / tin nhắn Zalo. Dùng chung cho trình duyệt và test (node).

export const stripAccents = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

// Từ khóa → tag hiển thị. So khớp CÓ dấu, vì bỏ dấu sẽ nhầm ("nhưng"→"nhung", "dễ"→"de")
const TAGS = [
  ['Dập nổi', /dập nổi|nổi 3d/],
  ['Ép kim / nhũ vàng', /ép kim|nhũ|kim tuyến|mạ vàng/],
  ['Giấy mỹ thuật', /giấy mỹ thuật|giấy cao cấp/],
  ['Vải / gấm', /vải|gấm|lụa|nhung/],
  ['In tên / logo', /in tên|in logo|thiết kế riêng|cá nhân hóa|cá nhân hoá|in theo yêu cầu/],
  ['Hoạt hình', /hoạt hình|cute|dễ thương|chibi/],
  ['Con giáp', /con giáp|đinh mùi|năm mùi|con dê|chú dê|cừu/],
  ['Truyền thống', /truyền thống|cổ điển|thư pháp/],
  ['Doanh nghiệp', /doanh nghiệp|công ty|quà tặng khách/],
];

// "35k" | "35.000đ" | "35,000 vnđ" | "1tr2" | "1 triệu" | "1.5tr" → VND
const PRICE_RE = /(\d+(?:[.,]\d+)*)\s*(k|nghìn|nghin|ngàn|ngan|tr|triệu|trieu|đ|d|vnđ|vnd|đồng|dong)(\d)?(?![a-zà-ỹ])/gi;

export function toVnd(num, unit, tail) {
  unit = stripAccents(unit);
  let n;
  if (/^(k|nghin|ngan)$/.test(unit)) n = parseFloat(num.replace(',', '.')) * 1000;
  else if (/^(tr|trieu)$/.test(unit)) n = parseFloat(num.replace(',', '.') + (tail ? '.' + tail : '')) * 1e6;
  else n = parseInt(num.replace(/[.,]/g, ''), 10); // đ / vnd: dấu . , là phân cách nghìn
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function findPrices(text) {
  const out = [];
  for (const m of text.matchAll(PRICE_RE)) {
    const v = toVnd(m[1], m[2], m[3]);
    if (v && v >= 500) out.push(v); // bỏ số nhỏ vô nghĩa ("5d" ...)
  }
  return out;
}

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(cm|mm)?/i;
const PACK_RE = /(\d+)\s*(cái|cai|chiếc|chiec|bao|phong bì|phong bi)\s*\/\s*(xấp|xap|set|bộ|bo|tệp|tep|hộp|hop|túi|tui)|(xấp|xap|set|bộ|tệp|tep|hộp|hop|túi|tui)\s*(\d+)\s*(cái|cai|chiếc|chiec|bao)/i;

const LABELS = {
  'anh': 'images', 'hinh': 'images', 'hinh anh': 'images',
  'ten': 'name', 'ten mau': 'name',
  'gia': 'price', 'gia ban': 'price',
  'kich thuoc': 'size', 'size': 'size', 'kt': 'size',
  'quy cach': 'pack', 'so luong': 'pack',
  'loai': 'tags', 'dinh dang': 'tags', 'chat lieu': 'tags', 'tag': 'tags',
  'set': 'setSize', '1 set': 'setSize',
  'bang gia': 'tiers', 'gia si': 'tiers',
  'nhan': 'badge',
  'ban theo': 'sellUnit', 'don vi ban': 'sellUnit',
};

// "Bảng giá: 1 set: 600đ/cái | 150 set: 520đ/cái" | "1 set: 18.000đ/set | ..." | "1 cái: 1.600đ/cái | 500 cái: ..."
// → [{ min, set: giá 1 ĐƠN VỊ BÁN (số nguyên, dùng để tính tiền), unit: giá 1 cái hoặc null }], tăng dần theo min.
// Giá ghi "/cái" mà bán theo set thì cần biết 1 set mấy cái (setSize), không biết thì bỏ mức đó.
export function parseTiers(text, setSize, sellUnit = 'set') {
  const tiers = [];
  for (const part of String(text || '').split('|')) {
    const m = part.match(/(\d[\d.,]*)\s*(set|cái|cai)\s*:\s*(.+)$/i);
    const pm = m && [...m[3].matchAll(PRICE_RE)][0]; // không dùng findPrices: giá 1 cái có thể < 500đ
    const v = pm && toVnd(pm[1], pm[2], pm[3]);
    if (!v) continue;
    const perPiece = /\/\s*(cái|cai)/i.test(m[3]);
    let price = v;
    if (sellUnit === 'set' && perPiece) { if (!setSize) continue; price = v * setSize; }
    const unit = sellUnit === 'cái' ? price : setSize ? price / setSize : null;
    tiers.push({ min: parseInt(m[1].replace(/[.,]/g, ''), 10), set: Math.round(price), unit });
  }
  return tiers.sort((x, y) => x.min - y.min);
}

export function parseBlock(block) {
  const fields = {};
  const free = [];
  const variants = []; // "Mẫu: file.jpg | Tên mẫu | mô tả ngắn" — mỗi dòng là 1 card riêng trên web
  for (const raw of block.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([^:]{1,15}):\s*(.*)$/);
    const label = m && stripAccents(m[1]).trim();
    if (label === 'mau') {
      const [image, vname = '', vdesc = ''] = m[2].split('|').map((x) => x.trim());
      if (image) variants.push({ image, name: vname, desc: vdesc });
      continue;
    }
    const key = label && LABELS[label];
    if (key) fields[key] = m[2].trim();
    else free.push(line);
  }

  const desc = free.join('\n');
  const all = [fields.name, fields.price, fields.size, fields.pack, fields.tags, desc].filter(Boolean).join('\n');
  // Có dòng "Giá:" thì chỉ lấy giá từ dòng đó; giá trong mô tả (bảng giá sỉ...) không lặp lại thành "Giá khác"
  const prices = fields.price ? findPrices(fields.price) : findPrices(desc);
  const unit = (fields.price || '').match(/\/\s*(cái|chiếc|set|xấp|bộ|túi|hộp)/i)?.[1] || '';
  const size = (fields.size || all).match(SIZE_RE);
  const pack = (fields.pack || all).match(PACK_RE);
  const lower = all.normalize('NFC').toLowerCase();

  const tags = new Set();
  if (fields.tags) fields.tags.split(/[,;]/).map((t) => t.trim()).filter(Boolean).forEach((t) => tags.add(t));
  // Có dòng "Loại:" thì tin theo người ghi, không tự đoán thêm
  if (!fields.tags) for (const [tag, re] of TAGS) if (re.test(lower)) tags.add(tag);

  const setSize = parseInt(fields.setSize, 10) || null;
  const sellUnit = /^c(á|a)i/i.test(fields.sellUnit || '') ? 'cái' : 'set';
  const tiers = parseTiers(fields.tiers, setSize, sellUnit);

  const name = fields.name || (free[0] || 'Mẫu lì xì').replace(/^[^\p{L}\d]+/u, '').slice(0, 80);

  if (tiers.length) { prices.splice(0, prices.length, tiers[0].set); }
  // Chỉ có "Giá: 15.000đ/set" (đúng đơn vị bán) → 1 mức giá duy nhất, vẫn thêm giỏ được
  else if (prices[0] && (!unit || stripAccents(unit) === stripAccents(sellUnit)))
    tiers.push({ min: 1, set: prices[0], unit: sellUnit === 'cái' ? prices[0] : setSize ? prices[0] / setSize : null });
  return {
    name,
    setSize,
    sellUnit,
    tiers,
    minSets: tiers[0]?.min ?? null,
    badge: fields.badge || '',
    images: fields.images ? fields.images.split(',').map((x) => x.trim()).filter(Boolean) : variants.map((v) => v.image),
    variants: variants.map((v, i) => ({ ...v, name: v.name || `${name} – mẫu ${i + 1}` })),
    price: prices[0] ?? null,
    otherPrices: [...new Set(prices.slice(1))],
    unit: tiers.length ? sellUnit : unit,
    size: fields.size || (size ? `${size[1]} × ${size[2]} ${size[3] || 'cm'}` : ''),
    pack: fields.pack || (pack ? pack[0] : ''),
    tags: [...tags],
    desc: fields.name ? desc : free.slice(1).join('\n'),
  };
}

export function parseProducts(text) {
  return text
    .split(/^\s*-{3,}\s*$/m)
    .filter((b) => b.split(/\r?\n/).some((l) => l.trim() && !l.trim().startsWith('#')))
    .map((b, i) => ({ id: i + 1, ...parseBlock(b) }));
}

// shop.txt: "Khóa: giá trị" mỗi dòng
export function parseShop(text) {
  const map = { 'ten shop': 'name', 'zalo': 'zalo', 'so dien thoai': 'phone', 'sdt': 'phone', 'dia chi': 'address', 'slogan': 'slogan', 'facebook': 'facebook', 'messenger': 'messenger', 'link luu don': 'orderUrl', 'anh qr': 'qr', 'ngan hang': 'bank', 'so tai khoan': 'acct', 'chu tai khoan': 'acctName' };
  const shop = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^#:][^:]*):\s*(.+)$/);
    const k = m && map[stripAccents(m[1]).trim()];
    if (k) shop[k] = m[2].trim();
  }
  return shop;
}

export const formatVnd = (n) => (n == null ? 'Liên hệ' : n.toLocaleString('vi-VN') + 'đ');

/* ---------- Giá theo bậc + giỏ hàng ---------- */
// Bậc giá áp dụng = bậc có "min" lớn nhất mà vẫn ≤ số lượng; ít hơn bậc đầu thì dùng giá bậc đầu
export const tierFor = (tiers, q) => tiers.reduce((t, x) => (q >= x.min ? x : t), tiers[0]);
// Mỗi món tính bậc giá riêng theo số lượng của chính nó
export const cartTotal = (items) => items.reduce((sum, it) => sum + it.qty * tierFor(it.tiers, it.qty).set, 0);
export const validPhone = (s) => /^(0|\+84)\d{9}$/.test(String(s).replace(/[\s.-]/g, ''));
