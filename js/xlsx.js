// Ghi file Excel .xlsx (1 trang tính) không cần thư viện: gói zip không nén chứa các file XML của Excel.
// rows[0] = dòng tiêu đề (in đậm, đứng yên khi cuộn). Ô: chuỗi | số (định dạng 1.000) | Date | true/false (Có/Không) | rỗng.
// Chuỗi luôn ghi dạng chữ nên không bao giờ bị Excel chạy như công thức.
const enc = new TextEncoder();
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const x = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

function zip(files) {
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const head = (size, fill) => { const b = new Uint8Array(size); fill(new DataView(b.buffer)); return b; };
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data), len = data.length;
    parts.push(head(30, (v) => {
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(10, time, true); v.setUint16(12, date, true);
      v.setUint32(14, crc, true); v.setUint32(18, len, true); v.setUint32(22, len, true); v.setUint16(26, n.length, true);
    }), n, data);
    central.push(head(46, (v) => {
      v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(12, time, true); v.setUint16(14, date, true);
      v.setUint32(16, crc, true); v.setUint32(20, len, true); v.setUint32(24, len, true); v.setUint16(28, n.length, true); v.setUint32(42, offset, true);
    }), n);
    offset += 30 + n.length + len;
  }
  const size = central.reduce((s, b) => s + b.length, 0);
  const end = head(22, (v) => {
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true);
    v.setUint32(12, size, true); v.setUint32(16, offset, true);
  });
  const all = [...parts, ...central, end], out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}

// Kiểu ô (styles.xml): 0 thường, 1 tiêu đề đậm, 2 số "1.000", 3 ngày giờ, 4 chữ nhiều dòng
function cellXml(v, ref, isHead) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return `<c r="${ref}" s="2"><v>${v}</v></c>`;
  if (v instanceof Date) return `<c r="${ref}" s="3"><v>${(v.getTime() - v.getTimezoneOffset() * 6e4) / 864e5 + 25569}</v></c>`;
  const s = typeof v === 'boolean' ? (v ? 'Có' : 'Không') : String(v);
  return `<c r="${ref}" t="inlineStr" s="${isHead ? 1 : s.includes('\n') ? 4 : 0}"><is><t xml:space="preserve">${x(s)}</t></is></c>`;
}

export function xlsx(sheetName, rows, widths = []) {
  const col = (i) => String.fromCharCode(65 + i); // shortcut: tối đa 26 cột (A–Z); cần hơn thì đổi sang AA, AB…
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const sheet = `${XML}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + (widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '')
    + `<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cellXml(v, col(j) + (i + 1), i === 0)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${x(String(sheetName).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${XML}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts>`
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
      + '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
      + '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', sheet],
  ]);
}
