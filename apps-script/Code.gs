/**
 * LƯU ĐƠN HÀNG TỪ WEB VÀO GOOGLE SHEETS + MÁY CHỦ CHO TRANG ADMIN (admin.html)
 *
 * Cài đặt lần đầu (khoảng 10 phút):
 *  1. Vào https://sheets.google.com → tạo bảng tính mới, đặt tên ví dụ "Đơn lì xì 2027".
 *  2. Trong bảng tính: menu Tiện ích mở rộng (Extensions) → Apps Script.
 *  3. Xóa hết code có sẵn, dán TOÀN BỘ file này vào, bấm Lưu (biểu tượng đĩa).
 *  4. Bấm Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment) → bánh răng → chọn "Ứng dụng web" (Web app).
 *       - Thực thi dưới dạng (Execute as): Tôi (Me)
 *       - Người có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 *     Bấm Triển khai → cấp quyền cho tài khoản Google của shop (chọn Advanced → Go to ... nếu Google cảnh báo).
 *  5. Sao chép "URL ứng dụng web" (dạng https://script.google.com/macros/s/.../exec).
 *  6. Mở data/shop.txt, dán vào dòng:   Link lưu đơn: <URL vừa sao chép>
 *
 * Mật khẩu trang admin (BẮT BUỘC để dùng admin.html, chưa đặt thì admin không đăng nhập được):
 *  Trong Apps Script: Cài đặt dự án (Project Settings, biểu tượng bánh răng bên trái) → kéo xuống
 *  "Thuộc tính tập lệnh" (Script Properties) → Thêm thuộc tính: Thuộc tính = ADMIN_KEY, Giá trị = mật khẩu
 *  (dài, khó đoán, ví dụ 4–5 từ ghép lại). Đổi mật khẩu = sửa giá trị này, không cần triển khai lại.
 *
 * Cập nhật code này (giữ nguyên link, KHÔNG phải sửa shop.txt):
 *  a. Dán code mới đè lên, bấm Lưu.
 *  b. Triển khai → Quản lý triển khai → biểu tượng bút chì → Phiên bản: "Phiên bản mới" → Triển khai.
 *  c. Chọn hàm "dinhDangBang" ở thanh công cụ (cạnh nút Gỡ lỗi) → bấm Chạy, để định dạng lại bảng ngay.
 *     Sau đó mỗi lần mở Sheet sẽ có menu "🧧 Đơn hàng → Định dạng lại bảng".
 *
 * Cột "Đã nhận tiền": tick ô khi shop đã nhận được tiền (chuyển khoản hoặc COD) → cả dòng chuyển xanh,
 * cột Trạng thái tự đổi thành "Đã nhận tiền ✓". Đơn chuyển khoản chưa tick thì dòng có nền cam nhạt.
 * Cột "Kênh bán": Web (khách tự đặt), Shopee, Chung cư… Đơn Shopee thì cột Mã đơn là mã đơn Shopee.
 *
 * Tab "Bảng giá" (trang admin tạo khi bấm Lưu bảng giá): Sản phẩm | Hiện trên web | Web | Shopee | Chung cư | …
 * Web chỉ đọc được cột "Hiện trên web" và "Web"; giá các kênh khác chỉ trang admin (có mật khẩu) thấy.
 *
 * Tab "Nhập kho" (tự tạo): mỗi dòng là 1 lần nhập hàng hoặc kiểm kho của 1 mẫu. Trang admin tự tính tồn:
 * số kiểm kho gần nhất + hàng nhập sau đó − hàng bán theo đơn (trừ đơn Hủy). Mức báo sắp hết lưu ở
 * Thuộc tính tập lệnh STOCK_MIN (trang admin tự ghi, không cần sửa tay).
 */

const SHEET_NAME = 'Đơn hàng', PRICE_SHEET = 'Bảng giá', STOCK_SHEET = 'Nhập kho';
const STOCK_HEADERS = ['Thời gian', 'Mẫu', 'Loại', 'Số lượng', 'Ghi chú', 'Mã'];
const STOCK_TYPES = ['Nhập', 'Kiểm kho'];
const HEADERS = ['Thời gian', 'Mã đơn', 'Họ tên', 'Số điện thoại', 'Sản phẩm', 'Tổng tiền', 'Thanh toán', 'Trạng thái', 'Đã nhận tiền', 'Ghi chú', 'Kênh bán'];
const WIDTHS = [125, 125, 150, 115, 380, 115, 175, 215, 95, 240, 100];
const COL = { id: 2, phone: 4, items: 5, total: 6, pay: 7, status: 8, paid: 9, note: 10, channel: 11 };
const PHONE_RE = /^(0|\+84)\d{9}$/;

function doPost(e) {
  try {
    const o = JSON.parse(e.postData.contents);
    if (o.action) return json(admin(o));
    if (o.website) return json({ ok: true }); // trường bẫy bot

    const name = String(o.name || '').trim();
    const phone = String(o.phone || '').replace(/[\s.-]/g, '');
    const total = Number(o.total);
    if (!name || name.length > 80) return json({ ok: false, error: 'Tên không hợp lệ' });
    if (!PHONE_RE.test(phone)) return json({ ok: false, error: 'Số điện thoại không hợp lệ' });
    if (!o.items || !(total > 0)) return json({ ok: false, error: 'Đơn trống' });

    return json(locked(() => {
      // khách không tự chọn được kênh / tick đã nhận tiền
      addRow(rowOf(Object.assign({}, o, { name: name, total: total, paid: false, channel: 'Web' }), phone));
      return { ok: true };
    }));
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

// Công khai: web khách lấy giá web + ẩn/hiện. KHÔNG trả giá các kênh khác.
function doGet(e) {
  if (e.parameter.action !== 'prices') return json({ ok: false, error: 'Thao tác không hợp lệ' });
  const rows = readPrices().rows.map((r) => ({ name: r.name, show: r.show, web: r.prices.Web || null }));
  return json({ ok: true, rows: rows });
}

/* ---------- Trang admin: mọi thao tác phải có đúng mật khẩu ADMIN_KEY ---------- */
function admin(o) {
  const key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!key || o.key !== key) return { ok: false, error: 'Sai mật khẩu' }; // chưa đặt ADMIN_KEY → khóa hết
  if (o.action === 'login') return { ok: true };
  if (o.action === 'list') return { ok: true, orders: listOrders() };
  if (o.action === 'prices') return Object.assign({ ok: true }, readPrices());
  if (o.action === 'save') return locked(() => saveOrder(o.order || {}, o.oldId));
  if (o.action === 'delete') return locked(() => {
    const row = findRow(o.id);
    if (!row) return { ok: false, error: 'Không tìm thấy đơn ' + o.id + ' (có thể đã bị xóa)' };
    getSheet().deleteRow(row);
    return { ok: true };
  });
  if (o.action === 'savePrices') return locked(() => savePrices(o));
  if (o.action === 'stock') return { ok: true, entries: listStock(), min: JSON.parse(PropertiesService.getScriptProperties().getProperty('STOCK_MIN') || '{}') };
  if (o.action === 'stockAdd') return locked(() => addStock(o.entries));
  if (o.action === 'stockDel') return locked(() => {
    const sh = stockSheet(), n = sh.getLastRow() - 1;
    const i = n < 1 ? -1 : sh.getRange(2, 6, n, 1).getDisplayValues().findIndex((r) => r[0] === String(o.id));
    if (i < 0) return { ok: false, error: 'Không tìm thấy dòng nhập kho này (có thể đã bị xóa)' };
    sh.deleteRow(i + 2);
    return { ok: true };
  });
  if (o.action === 'stockMin') {
    const min = {};
    Object.keys(o.min || {}).slice(0, 500).forEach((k) => { const v = Math.floor(Number(o.min[k])); if (v >= 0) min[String(k).slice(0, 120)] = v; });
    PropertiesService.getScriptProperties().setProperty('STOCK_MIN', JSON.stringify(min));
    return { ok: true };
  }
  return { ok: false, error: 'Thao tác không hợp lệ' };
}

/* ---------- Kho: tab "Nhập kho" ghi từng lần nhập hàng / kiểm kho. Tồn = kiểm kho gần nhất + nhập sau đó − bán (trang admin tự tính) ---------- */
function stockSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(STOCK_SHEET);
  if (!sh) {
    sh = ss.insertSheet(STOCK_SHEET);
    sh.getRange(1, 1, 1, STOCK_HEADERS.length).setValues([STOCK_HEADERS]).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#8E1616');
    sh.setFrozenRows(1);
    [125, 380, 90, 90, 240, 110].forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.getRange(2, 1, sh.getMaxRows() - 1, 1).setNumberFormat('dd/MM/yyyy HH:mm');
  }
  return sh;
}

function listStock() {
  const sh = stockSheet(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, STOCK_HEADERS.length).getValues().map((r) => ({
    time: r[0] instanceof Date ? r[0].getTime() : 0, key: String(r[1]), type: String(r[2]), qty: Number(r[3]) || 0, note: String(r[4]), id: String(r[5]),
  }));
}

function addStock(entries) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 300) return { ok: false, error: 'Chưa nhập số lượng nào' };
  const now = new Date();
  const rows = [];
  for (const e of entries) {
    const key = String(e.key || '').trim(), qty = Number(e.qty);
    if (!key || key.length > 150) return { ok: false, error: 'Thiếu tên mẫu' };
    if (STOCK_TYPES.indexOf(e.type) < 0) return { ok: false, error: 'Loại phải là Nhập hoặc Kiểm kho' };
    if (!Number.isInteger(qty) || qty < 0 || qty > 1e6 || (e.type === 'Nhập' && qty === 0)) return { ok: false, error: 'Số lượng không hợp lệ: ' + key };
    rows.push([now, cell(key, 150), e.type, qty, cell(e.note, 200), Utilities.getUuid().slice(0, 8)]);
  }
  const sh = stockSheet();
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, STOCK_HEADERS.length).setValues(rows);
  return { ok: true };
}

function listOrders() {
  const sh = getSheet(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, HEADERS.length).getValues().map((r) => ({
    time: r[0] instanceof Date ? r[0].getTime() : null, id: String(r[1]), name: String(r[2]), phone: String(r[3]),
    items: String(r[4]), total: Number(r[5]) || 0, pay: String(r[6]), status: String(r[7]), paid: r[8] === true,
    note: String(r[9]), channel: String(r[10]) || 'Web',
  }));
}

// Tạo đơn (không có oldId) hoặc sửa đơn có mã oldId. Tìm theo Mã đơn, không theo số dòng (xóa/sắp xếp làm lệch dòng)
function saveOrder(o, oldId) {
  const id = String(o.id || '').trim();
  const name = String(o.name || '').trim();
  const phone = String(o.phone || '').replace(/[\s.-]/g, '');
  if (!id || id.length > 30) return { ok: false, error: 'Thiếu mã đơn' };
  if (!name || name.length > 80) return { ok: false, error: 'Thiếu tên khách' };
  if (phone && !PHONE_RE.test(phone)) return { ok: false, error: 'Số điện thoại không hợp lệ' };
  if (!String(o.items || '').trim()) return { ok: false, error: 'Đơn chưa có sản phẩm' };
  if (!(Number(o.total) >= 0)) return { ok: false, error: 'Tổng tiền không hợp lệ' };

  const row = oldId ? findRow(oldId) : 0;
  if (oldId && !row) return { ok: false, error: 'Không tìm thấy đơn ' + oldId + ' (có thể đã bị xóa)' };
  const dup = findRow(id);
  if (dup && dup !== row) return { ok: false, error: 'Mã đơn ' + id + ' đã có trong bảng' };

  const vals = rowOf(Object.assign({}, o, { id: id, name: name, total: Number(o.total), paid: o.paid === true }), phone);
  if (row) getSheet().getRange(row, 2, 1, vals.length).setValues([vals]);
  else addRow(vals);
  return { ok: true };
}

// Cột 2 → 11 của một đơn (cột 1 = thời gian tạo, giữ nguyên khi sửa)
function rowOf(o, phone) {
  return [cell(o.id, 30), cell(o.name, 80), phone ? "'" + phone : '', cell(o.items, 3000), o.total,
    cell(o.pay, 60), cell(o.status, 80), o.paid, cell(o.note, 500), cell(o.channel, 30)];
}

function addRow(vals) {
  const sheet = getSheet();
  sheet.appendRow([new Date()].concat(vals));
  // ô tick chỉ gắn cho dòng vừa thêm (gắn cả cột sẽ ghi FALSE xuống 1000 dòng trống, appendRow nhảy xuống cuối)
  sheet.getRange(sheet.getLastRow(), COL.paid).insertCheckboxes();
}

function findRow(id) {
  const sh = getSheet(), n = sh.getLastRow() - 1;
  if (!id || n < 1) return 0;
  const i = sh.getRange(2, COL.id, n, 1).getDisplayValues().findIndex((r) => r[0] === String(id));
  return i < 0 ? 0 : i + 2;
}

function readPrices() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PRICE_SHEET);
  if (!sh || sh.getLastRow() < 1) return { channels: ['Web', 'Chung cư', 'Shopee'], rows: [] };
  const data = sh.getDataRange().getValues();
  const cols = data[0].map((h, i) => [String(h).trim(), i]).slice(2).filter((c) => c[0]); // [tên kênh, số cột]
  const rows = data.slice(1).filter((r) => String(r[0]).trim()).map((r) => {
    const prices = {};
    cols.forEach((c) => { prices[c[0]] = Number(r[c[1]]) > 0 ? Number(r[c[1]]) : null; });
    return { name: String(r[0]).trim(), show: r[1] !== false, prices: prices }; // ô trống = hiện
  });
  return { channels: cols.map((c) => c[0]), rows: rows };
}

function savePrices(o) {
  const channels = (o.channels || []).map((c) => cell(String(c).trim(), 30)).filter(Boolean);
  if (channels[0] !== 'Web') return { ok: false, error: 'Cột kênh đầu tiên phải là Web' };
  const rows = (o.rows || []).filter((r) => r && String(r.name || '').trim()).map((r) => [cell(String(r.name).trim(), 120), r.show !== false]
    .concat(channels.map((c) => { const v = Number((r.prices || {})[c]); return v > 0 ? Math.round(v) : ''; })));
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(PRICE_SHEET) || ss.insertSheet(PRICE_SHEET);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clear().clearDataValidations(); // ghi đè cả bảng, bỏ ô tick thừa
  const all = [['Sản phẩm', 'Hiện trên web'].concat(channels)].concat(rows);
  sh.getRange(1, 1, all.length, all[0].length).setValues(all);
  sh.getRange(1, 1, 1, all[0].length).setFontWeight('bold').setBackground('#FBEAD0');
  sh.setFrozenRows(1);
  sh.setColumnWidth(1, 300);
  if (rows.length) {
    sh.getRange(2, 2, rows.length, 1).insertCheckboxes();
    sh.getRange(2, 3, rows.length, channels.length).setNumberFormat('#,##0" đ"');
  }
  return { ok: true };
}

function locked(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000); // nhiều người ghi cùng lúc không ghi đè dòng của nhau
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Bảng "Đơn hàng" ---------- */
function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    formatSheet(sheet);
  } else if (sheet.getRange(1, COL.paid).getValue() !== HEADERS[COL.paid - 1]) {
    // bảng tạo bởi bản code cũ (9 cột): chèn cột "Đã nhận tiền" trước "Ghi chú" để dữ liệu cũ không lệch cột
    sheet.insertColumnBefore(COL.paid);
    formatSheet(sheet);
  }
  // bảng cũ chưa có cột "Kênh bán" (thêm ở cuối nên dữ liệu cũ không lệch)
  if (sheet.getRange(1, COL.channel).getValue() !== HEADERS[COL.channel - 1]) formatSheet(sheet);
  return sheet;
}

/* Chạy tay từ trình soạn Apps Script, hoặc từ menu "🧧 Đơn hàng" trong Sheet */
function dinhDangBang() {
  formatSheet(getSheet());
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🧧 Đơn hàng').addItem('Định dạng lại bảng', 'dinhDangBang').addToUi();
}

// Tick/bỏ tick "Đã nhận tiền" → cập nhật cột Trạng thái
function onEdit(e) {
  const r = e.range, sh = r.getSheet();
  if (sh.getName() !== SHEET_NAME || r.getColumn() !== COL.paid || r.getNumColumns() > 1 || r.getRow() < 2) return;
  const vals = r.getValues();
  sh.getRange(r.getRow(), COL.status, vals.length, 1)
    .setValues(vals.map(([v]) => [v === true ? 'Đã nhận tiền ✓' : 'Chờ shop đối chiếu']));
}

function formatSheet(sheet) {
  const n = HEADERS.length;
  const rows = sheet.getLastRow() - 1; // số dòng đơn đã có

  // Tiêu đề
  sheet.getRange(1, 1, 1, n).setValues([HEADERS])
    .setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#8E1616')
    .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
  sheet.setRowHeight(1, 38);
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(3); // cuộn ngang vẫn thấy Thời gian – Mã đơn – Họ tên
  WIDTHS.forEach((w, i) => sheet.setColumnWidth(i + 1, w));

  // Cả cột (áp cho dòng mới về sau): căn trên, cột chữ dài thì xuống dòng thay vì tràn đè sang ô bên cạnh
  const col = (c) => sheet.getRange(2, c, sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 1, sheet.getMaxRows() - 1, n).setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  [COL.items, COL.pay, COL.status, COL.note].forEach((c) => col(c).setWrap(true));
  col(1).setNumberFormat('dd/MM/yyyy HH:mm');
  col(2).setFontWeight('bold');
  col(COL.total).setNumberFormat('#,##0" đ"').setFontWeight('bold').setFontColor('#C62828');
  col(COL.paid).setHorizontalAlignment('center');

  if (rows > 0) {
    // SĐT cũ bị Sheets đổi thành số, mất số 0 đầu → trả lại dạng chữ
    const ph = sheet.getRange(2, COL.phone, rows, 1);
    ph.setValues(ph.getValues().map(([v]) => [typeof v === 'number' ? "'0" + v : v]));
    const paid = sheet.getRange(2, COL.paid, rows, 1);
    // Bản web app cũ (9 cột) ghi Ghi chú vào ô tick → chuyển sang cột Ghi chú trước, kẻo bị đổi thành FALSE mất chữ
    const shown = sheet.getRange(2, COL.paid, rows, 2).getDisplayValues();
    paid.getValues().forEach(([v], i) => {
      if (v === '' || typeof v === 'boolean') return;
      const [text, note] = shown[i];
      sheet.getRange(i + 2, COL.note).setValue(cell(note ? text + ' · ' + note : text, 500));
    });
    paid.setValues(paid.getValues().map(([v]) => [v === true])); // ô trống → FALSE
    paid.insertCheckboxes();
    const ch = sheet.getRange(2, COL.channel, rows, 1);
    ch.setValues(ch.getValues().map(([v]) => [v || 'Web'])); // đơn cũ trước khi có cột Kênh đều từ web
  }

  // Màu theo trạng thái: đã nhận tiền = xanh; chuyển khoản mà chưa tick = cam nhạt (cần đối chiếu)
  const all = sheet.getRange(2, 1, sheet.getMaxRows() - 1, n);
  const p = String.fromCharCode(64 + COL.paid), g = String.fromCharCode(64 + COL.pay);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(`=$${p}2=TRUE`)
      .setBackground('#E3F4E6').setRanges([all]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(`=AND($${p}2=FALSE,$${g}2="Chuyển khoản trước")`)
      .setBackground('#FFF3E0').setRanges([all]).build(),
  ]);
}

// Cắt độ dài + chặn "công thức độc" (ô bắt đầu bằng = + - @ sẽ bị Sheets/Excel chạy như công thức).
// Chuỗi toàn chữ số (mã đơn Shopee…) cũng thêm ' để Sheets không đổi thành số, mất số 0 đầu.
function cell(v, max) {
  const s = String(v == null ? '' : v).slice(0, max);
  return /^[=+\-@]|^\d+$/.test(s) ? "'" + s : s;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
