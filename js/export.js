import * as db from './db.js';
import { activeFields, isEmpty } from './fields.js';
import { writeZip, readZip } from './zip.js';
const DATA = 'aterstall-appen.json', PART = 250 * 1024 * 1024;
const safe = s => s.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, '');
const byDate = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
export function withPaths(receipts) {
  const used = new Set();
  return [...receipts].sort(byDate).map(r => {
    const folder = r.date || 'Utan datum';
    const name = [r.date, safe(r.company || '').slice(0, 40), isEmpty(r.total) ? '' : r.total.toFixed(2).replace('.', ',') + ' kr'].filter(Boolean).join(' ') || 'Kvitto';
    let path = `Kvitton/${folder}/${name}.jpg`;
    for (let n = 2; used.has(path.toLowerCase()); n++) path = `Kvitton/${folder}/${name} (${n}).jpg`;
    used.add(path.toLowerCase());
    return { r, path };
  });
}
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('Excel-delen kunde inte laddas. Kontrollera uppkopplingen.')); }; document.head.append(s); });
const COLS = { date: ['Datum', 12], company: ['Företag', 28], items: ['Vad som köpts', 60], total: ['Kostnad inkl. moms (kr)', 24], vat: ['Moms (kr)', 14] };
export async function makeExcel(receipts) {
  if (!window.ExcelJS) await script(new URL('../vendor/exceljs.min.js', import.meta.url).href);
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Kvitton', { views: [{ state: 'frozen', ySplit: 1 }] });
  const keys = ['date', 'company', 'items', 'total', 'vat'].filter(k => activeFields().some(f => f.key === k));
  ws.columns = [...keys.map(k => ({ header: COLS[k][0], key: k, width: COLS[k][1] })), { header: 'Foto i zip-filen', key: 'path', width: 60 }];
  const rows = withPaths(receipts);
  for (const { r, path } of rows) {
    const row = ws.addRow({ path });
    for (const k of keys) {
      const cell = row.getCell(k);
      if (isEmpty(r[k])) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2A8' } }; continue; }
      cell.value = k === 'date' ? new Date(r.date + 'T00:00:00Z') : r[k];
    }
    row.alignment = { vertical: 'top', wrapText: true };
  }
  const last = rows.length + 1;
  ws.getRow(1).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A4C8B' } }; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: keys.length + 1 } };
  if (keys.includes('date')) ws.getColumn('date').numFmt = 'yyyy-mm-dd';
  const money = keys.filter(k => k === 'total' || k === 'vat');
  for (const k of money) ws.getColumn(k).numFmt = '#,##0.00';
  if (money.length && rows.length) {
    const row = ws.getRow(last + 2);
    for (const k of money) {
      const L = ws.getColumn(k).letter;
      row.getCell(k).value = { formula: `SUM(${L}2:${L}${last})`, result: Math.round(rows.reduce((s, { r }) => s + (r[k] || 0), 0) * 100) / 100 };
    }
    const first = ws.getColumn(money[0]).number;
    if (first > 1) row.getCell(first - 1).value = 'Summa';
    row.font = { bold: true };
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
// Stora samlingar delas upp, eftersom iPhone kan neka mycket stora filer.
export async function planZip(receipts) {
  const parts = [[]]; let size = 0;
  for (const x of withPaths(receipts)) {
    const image = await db.getImage(x.r.id); if (!image) continue;
    if (size && size + image.size > PART) { parts.push([]); size = 0; }
    parts.at(-1).push(x); size += image.size;
  }
  return parts;
}
export function makeZip(part, onStep) {
  const data = { app: 'kvittoappen', version: 1, receipts: part.map(({ r, path }) => { const { thumb, ...rest } = r; return { ...rest, path }; }) };
  return writeZip([...part.map(({ r, path }) => ({ name: path, blob: () => db.getImage(r.id) })), { name: DATA, blob: async () => new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }) }], onStep);
}
export async function restoreZip(file, prepare) {
  const files = await readZip(file), get = files.get(DATA);
  if (!get) throw new Error('Zip-filen saknar appens data och kan inte återställas.');
  const data = JSON.parse(await (await get('application/json')).text());
  if (data.app !== 'kvittoappen' || !Array.isArray(data.receipts)) throw new Error('Det här är inte en zip-fil från appen.');
  let added = 0, skipped = 0;
  for (const { path, ...r } of data.receipts) {
    if (await db.getReceipt(r.id) || (r.hash && await db.findHash(r.hash))) { skipped++; continue; }
    const image = files.get(path); if (!image) continue;
    // Kopiera ut bilden, så att den inte är beroende av zip-filen.
    const own = new Blob([await (await image('image/jpeg')).arrayBuffer()], { type: 'image/jpeg' });
    await db.addReceipt({ ...r, thumb: (await prepare(own)).thumb }, own); added++;
  }
  return { added, skipped };
}
