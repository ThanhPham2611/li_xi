/**
 * LƯU ĐƠN HÀNG TỪ WEB VÀO GOOGLE SHEETS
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
 * Cập nhật code này (giữ nguyên link, KHÔNG phải sửa shop.txt):
 *  a. Dán code mới đè lên, bấm Lưu.
 *  b. Triển khai → Quản lý triển khai → biểu tượng bút chì → Phiên bản: "Phiên bản mới" → Triển khai.
 *  c. Chọn hàm "dinhDangBang" ở thanh công cụ (cạnh nút Gỡ lỗi) → bấm Chạy, để định dạng lại bảng ngay.
 *     Sau đó mỗi lần mở Sheet sẽ có menu "🧧 Đơn hàng → Định dạng lại bảng".
 *
 * Cột "Đã nhận tiền": tick ô khi shop đã nhận được tiền (chuyển khoản hoặc COD) → cả dòng chuyển xanh,
 * cột Trạng thái tự đổi thành "Đã nhận tiền ✓". Đơn chuyển khoản chưa tick thì dòng có nền cam nhạt.
 */

const SHEET_NAME = 'Đơn hàng';
const HEADERS = ['Thời gian', 'Mã đơn', 'Họ tên', 'Số điện thoại', 'Sản phẩm', 'Tổng tiền', 'Thanh toán', 'Trạng thái', 'Đã nhận tiền', 'Ghi chú'];
const WIDTHS = [125, 125, 150, 115, 380, 115, 175, 215, 95, 240];
const COL = { phone: 4, items: 5, total: 6, pay: 7, status: 8, paid: 9, note: 10 };

function doPost(e) {
  try {
    const o = JSON.parse(e.postData.contents);
    if (o.website) return json({ ok: true }); // trường bẫy bot

    const name = String(o.name || '').trim();
    const phone = String(o.phone || '').replace(/[\s.-]/g, '');
    const total = Number(o.total);
    if (!name || name.length > 80) return json({ ok: false, error: 'Tên không hợp lệ' });
    if (!/^(0|\+84)\d{9}$/.test(phone)) return json({ ok: false, error: 'Số điện thoại không hợp lệ' });
    if (!o.items || !(total > 0)) return json({ ok: false, error: 'Đơn trống' });

    const lock = LockService.getScriptLock();
    lock.waitLock(10000); // nhiều khách đặt cùng lúc không ghi đè dòng của nhau
    try {
      const sheet = getSheet();
      sheet.appendRow([
        new Date(), cell(o.id, 20), cell(name, 80), "'" + phone, cell(o.items, 3000), total,
        cell(o.pay, 60), cell(o.status, 80), false, cell(o.note, 500),
      ]);
      // ô tick chỉ gắn cho dòng vừa thêm (gắn cả cột sẽ ghi FALSE xuống 1000 dòng trống, appendRow nhảy xuống cuối)
      sheet.getRange(sheet.getLastRow(), COL.paid).insertCheckboxes();
    } finally {
      lock.releaseLock();
    }
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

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
    paid.setValues(paid.getValues().map(([v]) => [v === true])); // ô trống → FALSE
    paid.insertCheckboxes();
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

// Cắt độ dài + chặn "công thức độc" (ô bắt đầu bằng = + - @ sẽ bị Sheets/Excel chạy như công thức)
function cell(v, max) {
  const s = String(v == null ? '' : v).slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
