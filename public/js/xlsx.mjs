/**
 * A studio's member export, as CSV, whichever way they sent it. Excel files (.xlsx) are read here: the
 * first sheet, with dates written as 2027-01-31 so the import understands them. No library: an .xlsx
 * file is a zip of XML, and Workers can unzip.
 */

/** CSV text from an uploaded export: CSV passes straight through, .xlsx is converted. */
export async function exportAsCsv(bytes, name = '') {
  const u8 = new Uint8Array(bytes);
  const isZip = u8[0] === 0x50 && u8[1] === 0x4b;
  if (!isZip) return new TextDecoder().decode(u8).replace(/^﻿/, '');
  void name;
  return xlsxToCsv(u8);
}

export async function xlsxToCsv(u8) {
  const files = await unzip(u8, (n) => /^xl\/(sharedStrings|styles|workbook)\.xml$|^xl\/worksheets\/sheet\d+\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(n));
  const shared = files['xl/sharedStrings.xml'] ? [...files['xl/sharedStrings.xml'].matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const dateStyles = dateStyleIndexes(files['xl/styles.xml'] || '');
  const sheet = files[firstSheet(files)] || '';
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] || '';
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      const col = ref ? colIndex(ref) : row.length;
      const t = /\bt="([^"]+)"/.exec(attrs)?.[1] || 'n';
      const s = Number(/\bs="(\d+)"/.exec(attrs)?.[1] ?? -1);
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let val = '';
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = texts(inner);
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (v != null) val = t === 'n' && dateStyles.has(s) ? excelDate(Number(v)) : unescapeXml(v);
      while (row.length < col) row.push('');
      row[col] = val;
    }
    if (row.some((x) => String(x).trim() !== '')) rows.push(row);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

function firstSheet(files) {
  // The workbook's first sheet, through its relationship; otherwise the lowest-numbered sheet file.
  const wb = files['xl/workbook.xml'] || '', rels = files['xl/_rels/workbook.xml.rels'] || '';
  const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
  const target = rid && new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1];
  if (target) { const p = target.replace(/^\/?(xl\/)?/, 'xl/'); if (files[p]) return p; }
  return Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]))[0];
}

const texts = (xml) => unescapeXml([...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const colIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Excel keeps dates as day numbers counted from 1900; written out as 2027-01-31. */
export function excelDate(serial) {
  if (!Number.isFinite(serial)) return '';
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

/** Which cell styles are dates: Excel's own date formats, and any custom format made of d, m and y. */
function dateStyleIndexes(styles) {
  const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
  const isDate = (id) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (custom.has(id) && /[dmy]/i.test(custom.get(id).replace(/\[[^\]]*\]|"[^"]*"/g, '')) && !/[0#]/.test(custom.get(id)));
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] || '';
  const out = new Set();
  [...xfs.matchAll(/<xf\b([^>]*)/g)].forEach((m, i) => { const id = Number(/numFmtId="(\d+)"/.exec(m[1])?.[1] ?? 0); if (isDate(id)) out.add(i); });
  return out;
}

/** The named files from a zip, as text. Stored and deflated entries only, which is all Excel writes. */
async function unzip(u8, want) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This file is not a spreadsheet we can read. Save it as CSV and upload it again.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + size);
    const data = method === 0 ? raw : method === 8 ? await inflate(raw) : null;
    if (data) out[name] = new TextDecoder().decode(data);
  }
  return out;
}

async function inflate(raw) {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
