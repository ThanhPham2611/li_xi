// Chạy: node test/parse.test.mjs
import assert from 'node:assert/strict';
import { findPrices, parseProducts, parseShop, tierFor, cartTotal, validPhone, makeId, itemLine, parseItemLines, applyPrices, variantKeys, stockLevels } from '../js/parse.js';

assert.deepEqual(findPrices('35k'), [35000]);
assert.deepEqual(findPrices('35.000đ'), [35000]);
assert.deepEqual(findPrices('giá 35,000 vnđ'), [35000]);
assert.deepEqual(findPrices('1tr2'), [1200000]);
assert.deepEqual(findPrices('1 triệu'), [1000000]);
assert.deepEqual(findPrices('1.5tr'), [1500000]);
assert.deepEqual(findPrices('size 17x8cm'), []);

const [a, b, c] = parseProducts(`
# ghi chú bị bỏ qua
Ảnh: a1.jpg, a2.jpg
Tên: Lì xì Mã Đáo
Giá: 35k / xấp
Kích thước: 17 x 8 cm
---
Ảnh: b.jpg
🧧 Mẫu lì xì Đinh Mùi dập nổi ép kim siêu sang
Kích thước 16x9cm, 10 cái/xấp
Giá lẻ 45.000đ, sỉ từ 10 xấp 40k
---
Mẫu vải gấm cao cấp, inbox để báo giá
`);

assert.equal(a.name, 'Lì xì Mã Đáo');
assert.deepEqual(a.images, ['a1.jpg', 'a2.jpg']);
assert.equal(a.price, 35000);
assert.equal(a.size, '17 x 8 cm');

assert.equal(b.name, 'Mẫu lì xì Đinh Mùi dập nổi ép kim siêu sang');
assert.equal(b.price, 45000);
assert.deepEqual(b.otherPrices, [40000]);
assert.equal(b.size, '16 × 9 cm');
assert.equal(b.pack, '10 cái/xấp');
assert.ok(b.tags.includes('Dập nổi') && b.tags.includes('Ép kim / nhũ vàng') && b.tags.includes('Con giáp'));

assert.equal(c.price, null);
assert.ok(c.tags.includes('Vải / gấm'));

assert.deepEqual(parseShop('Tên shop: Lì Xì An Khang\nZalo: 0901234567\n# SĐT: bỏ qua'), { name: 'Lì Xì An Khang', zalo: '0901234567' });

console.log('parse.test: OK');
assert.deepEqual(parseProducts('Mẫu mới nhưng dễ dùng 20k')[0].tags, []);
console.log('parse.test (tags): OK');
assert.deepEqual(parseProducts('Tên: A\nLoại: Giấy mỹ thuật\nMẫu Gấm Hoa')[0].tags, ['Giấy mỹ thuật']);
console.log('parse.test (explicit tags): OK');
{
  const [p] = parseProducts('Tên: X\nGiá: 600đ/cái\nTừ 900 cái: 520đ/cái');
  assert.equal(p.price, 600); assert.equal(p.unit, 'cái'); assert.deepEqual(p.otherPrices, []);
  console.log('parse.test (unit): OK');
}
{
  const [v, n] = parseProducts(`Tên: Vuông
Set: 6
Bảng giá: 150 set: 520đ/cái | 50 set: 600đ/cái | 2000 set: 420đ/cái
Nhãn: Best seller
---
Tên: Nhũ
Set: 6
Bảng giá: 30 set: 18.000đ/set | 50 set: 17.000đ/set`);
  assert.deepEqual(v.tiers.map((t) => [t.min, t.set]), [[50, 3600], [150, 3120], [2000, 2520]]);
  assert.equal(v.price, 3600); assert.equal(v.unit, 'set'); assert.equal(v.minSets, 50); assert.equal(v.badge, 'Best seller');
  assert.deepEqual(n.tiers.map((t) => t.set), [18000, 17000]);
  assert.equal(n.tiers[1].set * 7, 119000); // tính tiền bằng giá set, không lệch số lẻ
  console.log('parse.test (tiers): OK');
}
{
  const [c, u, v] = parseProducts(`Tên: C150
Bán theo: cái
Bảng giá: 1 cái: 1.600đ/cái | 500 cái: 1.400đ/cái
---
Tên: Không rõ set
Bảng giá: 1 set: 600đ/cái | 2 set: 20.000đ/set
---
Tên: Nhũ
Set: 6
Bảng giá: 1 set: 18.000đ/set
Mẫu: a.jpg | Tết Cổ Truyền | 6 mẫu tem
Mẫu: b.jpg`);
  assert.equal(c.sellUnit, 'cái'); assert.deepEqual(c.tiers.map((t) => [t.min, t.set, t.unit]), [[1, 1600, 1600], [500, 1400, 1400]]);
  assert.deepEqual(u.tiers.map((t) => [t.min, t.set, t.unit]), [[2, 20000, null]]); // /cái mà không biết set mấy cái → bỏ
  assert.deepEqual(v.images, ['a.jpg', 'b.jpg']);
  assert.deepEqual(v.variants, [{ image: 'a.jpg', name: 'Tết Cổ Truyền', desc: '6 mẫu tem' }, { image: 'b.jpg', name: 'Nhũ – mẫu 2', desc: '' }]);
  assert.equal(v.price, 18000); assert.equal(v.unit, 'set');
  console.log('parse.test (sellUnit/variants): OK');
}
{
  const [s, c, x] = parseProducts('Tên: A\nSet: 6\nGiá: 3.000đ/set\n---\nTên: B\nBán theo: cái\nGiá: 1.200đ/cái\n---\nTên: C\nGiá: 1.200đ/cái');
  assert.deepEqual(s.tiers, [{ min: 1, set: 3000, unit: 500 }]);
  assert.deepEqual(c.tiers, [{ min: 1, set: 1200, unit: 1200 }]);
  assert.deepEqual(x.tiers, []); // giá /cái nhưng bán theo set → không tự tính, giữ như cũ
  console.log('parse.test (single price): OK');
}
{
  assert.deepEqual(parseShop('Link lưu đơn: https://script.google.com/x/exec\nẢnh QR: images/qr.png'), { orderUrl: 'https://script.google.com/x/exec', qr: 'images/qr.png' });
  assert.deepEqual(parseShop('Ngân hàng: TPBank\nSố tài khoản: 02067241501\nChủ tài khoản: NGUYEN VAN A'), { bank: 'TPBank', acct: '02067241501', acctName: 'NGUYEN VAN A' });
  const T = [{ min: 50, set: 1800 }, { min: 150, set: 1560 }];
  assert.equal(tierFor(T, 1).set, 1800); assert.equal(tierFor(T, 150).set, 1560);
  // mỗi món bậc giá riêng: 150×1560 + 10×1800
  assert.equal(cartTotal([{ tiers: T, qty: 150 }, { tiers: T, qty: 10 }]), 252000);
  assert.equal(cartTotal([]), 0);
  assert.ok(validPhone('0396479956') && validPhone('0396 479 956') && validPhone('+84396479956') && validPhone('039.647.9956'));
  assert.ok(!validPhone('039647995') && !validPhone('03964799561') && !validPhone('abc') && !validPhone(''));
  console.log('parse.test (cart): OK');
}
{
  assert.match(makeId(), /^LX-\d{6}-[A-HJ-NP-Z2-9]{4}$/);
  const L = itemLine('Lì xì A – Mẫu: B', 2, 'set', 15000);
  assert.equal(L, '• Lì xì A – Mẫu: B: 2 set × 15.000đ = 30.000đ');
  // đọc ngược để sửa đơn; dòng ghi tay giữ nguyên chữ
  assert.deepEqual(parseItemLines(L + '\n\n• 1 hộp quà tặng kèm'), [
    { name: 'Lì xì A – Mẫu: B', qty: 2, u: 'set', price: 15000 },
    { name: '1 hộp quà tặng kèm', qty: 1, u: '', price: 0 },
  ]);
  assert.deepEqual(parseItemLines(itemLine('Quà', 1, '', 0)), [{ name: 'Quà', qty: 1, u: '', price: 0 }]);
  console.log('parse.test (order lines): OK');
}
{
  const list = parseProducts('Tên: A\nSet: 6\nGiá: 3.000đ/set\n---\nTên: B\nGiá: 5.000đ/set\n---\nTên: C\nGiá: 7.000đ/set\n---\nTên: D\nGiá: 9.000đ/set');
  const [a, c, d] = applyPrices(list, [
    { name: 'A', show: true, web: 4200 }, { name: 'B', show: false, web: 5000 }, { name: 'C', show: true, web: null },
  ]);
  assert.equal(a.price, 4200); assert.deepEqual(a.tiers, [{ min: 1, set: 4200, unit: 700 }]); assert.equal(a.unit, 'set');
  assert.equal(c.name, 'C'); assert.equal(c.price, null); assert.deepEqual(c.tiers, []); // B bị ẩn; C trống → Liên hệ
  assert.equal(d.price, 9000); assert.equal(d, list[3]); // chưa có dòng trong Sheet → giữ như file
  console.log('parse.test (applyPrices): OK');
}
{
  const [p, q] = parseProducts('Tên: Nhũ\nMẫu: a.jpg | Tết Xưa\nMẫu: b.jpg | Dê Vàng\n---\nTên: Quạt');
  assert.deepEqual(variantKeys(p), ['Nhũ – Tết Xưa', 'Nhũ – Dê Vàng']);
  assert.deepEqual(variantKeys(q), ['Quạt']);
  const keys = [...variantKeys(p), ...variantKeys(q)];
  const ord = (time, items, status = 'Chờ xác nhận') => ({ time, items, status });
  const { levels, other } = stockLevels(keys, [
    { time: 10, key: 'Nhũ – Tết Xưa', type: 'Nhập', qty: 20 },        // bị kiểm kho lúc 50 ghi đè
    { time: 50, key: 'Nhũ – Tết Xưa', type: 'Kiểm kho', qty: 12 },
    { time: 70, key: 'Nhũ – Tết Xưa', type: 'Nhập', qty: 5 },
    { time: 30, key: 'Quạt', type: 'Nhập', qty: 3 },
  ], [
    ord(40, itemLine('Nhũ – Tết Xưa', 4, 'set', 19000)),              // trước kiểm kho → không trừ
    ord(60, itemLine('Nhũ – Tết Xưa', 2, 'set', 19000) + '\n' + itemLine('Quạt', 4, 'set', 0)),
    ord(80, itemLine('Nhũ – Tết Xưa', 9, 'set', 19000), 'Hủy'),      // đơn Hủy → không trừ
    ord(90, itemLine('Nhũ', 1, 'set', 19000)),                        // đơn cũ chưa chọn mẫu
  ]);
  assert.equal(levels.get('Nhũ – Tết Xưa').left, 12 + 5 - 2);
  assert.equal(levels.get('Quạt').left, -1); // bán quá số đã ghi → âm, admin báo "thiếu"
  assert.equal(levels.get('Nhũ – Dê Vàng').tracked, false);
  assert.deepEqual([...other], [['Nhũ', 1]]);
  console.log('parse.test (stock): OK');
}
