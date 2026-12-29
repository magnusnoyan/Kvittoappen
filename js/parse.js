// Tolkar text från svenska kvitton. Hellre tomt fält än en gissning.
// Dubbla mellanslag behålls: de skiljer kolumner åt, medan ett enkelt kan vara tusentalsavgränsare.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const CHAINS = ['Byggmax', 'Bauhaus', 'Hornbach', 'K-Rauta', 'XL-Bygg', 'XL Bygg', 'Beijer Byggmaterial', 'Beijer Bygg', 'Beijer', 'Jula', 'Biltema', 'Clas Ohlson', 'IKEA', 'Ahlsell', 'Elgiganten', 'Woody Bygghandel', 'Optimera', 'Derome', 'Bolist', 'Colorama', 'Nordsjö Idé & Design', 'Flügger', 'Happy Homes', 'Rusta', 'ÖoB', 'Dollarstore', 'Würth', 'Swedol', 'Proffsmagasinet', 'Bygghemma', 'Cramo', 'Ramirent', 'Renta', 'Granngården', 'Plantagen', 'Blomsterlandet', 'OKQ8', 'Circle K', 'Preem', 'Karl Hedin', 'Interpares', 'Fredells', 'Hööks', 'Verktygsboden', 'Kakeldaxgruppen', 'Bra Kakel', 'Golvpoolen', 'Luna', 'Electrokit', 'Kjell & Company', 'NetOnNet', 'Power', 'Lundagrossisten', 'Tools'];
const AMOUNT = /(?<![\d.,-])-?\s?(?:\d{1,3}(?:[ .\u00a0]\d{3})+|\d+)[.,]\s?\d{2}(?![\d%]|\s?%|[.,]\d)/g;
const round = n => Math.round(n * 100) / 100;
const num = s => { s = s.replace(/[\s\u00a0]/g, ''); const c = s.slice(-2), w = s.slice(0, -3).replace(/[.,]/g, ''); return parseFloat(w + '.' + c); };
export const amounts = line => [...line.matchAll(AMOUNT)].map(m => num(m[0]));

function validDate(y, m, d) {
  y = +y; m = +m; d = +d;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 2000 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || t > Date.now() + 864e5) return null;
  return t.toISOString().slice(0, 10);
}
export function findDate(lines) {
  const hits = [];
  lines.forEach((raw, i) => {
    const l = raw.replace(/(?<=\d)[oO](?=[\d\-/.])|(?<=[\-/.])[oO](?=\d)/g, '0');
    const add = (v, w) => { if (v) hits.push({ v, w: w + (/datum|date/i.test(l) ? 5 : 0) + (/\d\d[:.]\d\d/.test(l) ? 1 : 0) - (/förfall|öppet köp|giltig|retur|bytes/i.test(l) ? 6 : 0) - i / 1000 }); };
    for (const m of l.matchAll(/(?<!\d)(20\d\d)\s?([-/. ])\s?(\d{1,2})\s?\2\s?(\d{1,2})(?!\d)/g)) add(validDate(m[1], m[3], m[4]), 4);
    for (const m of l.matchAll(/(?<!\d)(20\d\d)(\d\d)(\d\d)(?!\d|-\d{4})/g)) add(validDate(m[1], m[2], m[3]), 2);
    for (const m of l.matchAll(/(?<!\d)(\d{1,2})\s?([-/.])\s?(\d{1,2})\s?[-/.]\s?(20\d\d)(?!\d)/g)) add(validDate(m[4], m[3], m[1]), 4);
    for (const m of l.matchAll(/(?<![\d-])(\d\d)-(\d\d)-(\d\d)(?![\d-])/g)) add(validDate(m[1], m[2], m[3]), 2);
    for (const m of l.matchAll(/(?<!\d)(\d{1,2})\/(\d{1,2})[-/ ](\d\d)(?!\d)/g)) add(validDate(m[3], m[2], m[1]), 2);
    for (const m of l.matchAll(/(?<!\d)(\d{1,2})[ .-]*(jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)[a-zå]*[ .-]*(20\d\d|\d\d)(?!\d)/gi)) add(validDate(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]), 4);
  });
  hits.sort((a, b) => b.w - a.w);
  return hits[0]?.v ?? null;
}
const NOT_TOTAL = /moms|delsumma|subtotal|netto|rabatt|avrund|öresutj|exkl|antal|bonus|poäng|spar|växel|kontant|tillbaka/i;
export function findTotal(lines, strongOnly = false) {
  const ranks = [/att\s*betala/i, /\b(total|totalt|totalsumma|slutsumma|tota[l1i]t?)\b/i, /\bsumma\b/i, /\b(belopp|köp|kortköp|bankkort|betalt|tot)\b/i];
  for (const re of strongOnly ? ranks.slice(0, 3) : ranks) for (let i = 0; i < lines.length; i++) {
    if (!re.test(lines[i]) || NOT_TOTAL.test(lines[i])) continue;
    let a = amounts(lines[i]);
    // En summarad med flera olika belopp hör till momstabellen.
    if (new Set(a).size > 1 && lines.slice(Math.max(0, i - 4), i).some(l => /moms|netto|brutto/i.test(l))) continue;
    if (!a.length) {
      const whole = lines[i].match(/(\d{1,3}(?: \d{3})+|\d+)\s*(?:kr|sek|:-)/i);
      if (whole) a = [parseFloat(whole[1].replace(/ /g, ''))];
    }
    if (!a.length && lines[i + 1] && /^[^a-zåäö]*(?:sek|kr)?[^a-zåäö]*$/i.test(lines[i + 1])) a = amounts(lines[i + 1]);
    if (a.length) return a.at(-1);
  }
  return null;
}
export function findVat(lines, total) {
  const zone = new Set();
  lines.forEach((l, i) => { if (/m[o0]ms|\bvat\b/i.test(l)) for (let j = i; j <= i + 3 && j < lines.length; j++) zone.add(j); });
  const z = [...zone].sort((a, b) => a - b).map(i => lines[i]);
  // Tabellrad där moms + netto = brutto. Flera momssatser summeras.
  let sum = 0, found = 0;
  const seen = new Set();
  for (const l of z) {
    const a = amounts(l).filter(x => x > 0).slice(-3);
    if (a.length < 3) continue;
    const s = [...a].sort((x, y) => x - y);
    if (Math.abs(s[0] + s[1] - s[2]) <= 0.03 && s[0] <= s[1] * 0.26 && !seen.has(s.join())) { seen.add(s.join()); sum += s[0]; found++; }
  }
  if (found && (total == null || sum <= total * 0.2 + 0.1)) return round(sum);
  if (total != null) for (const rate of [25, 12, 6]) {
    const want = total * rate / (100 + rate);
    for (const l of z) for (const x of amounts(l)) if (x > 0 && Math.abs(x - want) <= 0.55 && Math.abs(x - want) <= Math.max(0.03, want * 0.02)) return x;
  }
  sum = 0; found = 0;
  for (const l of z) {
    if (!/m[o0]ms|\bvat\b/i.test(l) || /exkl|reg|nr|underlag/i.test(l)) continue;
    const a = amounts(l);
    if (a.length === 1 && a[0] > 0) { sum += a[0]; found++; }
  }
  return found && total != null && sum <= total * 0.2 + 0.1 ? round(sum) : null;
}
// Är momsen oläslig men brutto och netto läsbara är skillnaden momsen, om den stämmer exakt med en momssats.
function vatFromNet(lines, total) {
  if (total == null || !lines.some(l => /m[o0ö]ms/i.test(l))) return null;
  const all = [...new Set(lines.flatMap(amounts))];
  for (const gross of all) if (Math.abs(gross - total) <= 1) for (const net of all) for (const rate of [25, 12, 6])
    if (Math.abs(net * (1 + rate / 100) - gross) <= 0.02) return round(gross - net);
  return null;
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function findCompany(lines) {
  const top = lines.slice(0, 12).join('\n'), all = lines.join('\n');
  const generic = ['Power', 'Tools', 'Luna', 'Renta'];
  for (const text of [top, all]) for (const c of CHAINS) {
    if (text === all && generic.includes(c)) continue;
    if (new RegExp(`(?<![a-zåäöü])${esc(c).replace(/ |-/g, '[ -]?')}(?![a-zåäöü])`, 'i').test(text)) return c === 'XL Bygg' ? 'XL-Bygg' : c;
  }
  for (const l of lines) {
    const m = l.match(/([A-ZÅÄÖ][\wåäöÅÄÖé&.\- ]{2,40}?\s(?:AB|HB|KB)|(?:AB|HB)\s[A-ZÅÄÖ][\wåäöÅÄÖé&.\-]{2,}(?: [A-ZÅÄÖ][\wåäöÅÄÖé&.\-]+)*)(?![a-zåäö])/);
    if (m) return m[1].replace(/\s+/g, ' ').trim();
  }
  for (const l of lines.slice(0, 3)) {
    const s = l.replace(/[^\p{L}&\- ]/gu, '').trim(), words = s.split(/\s+/);
    if (s.length >= 5 && s.length <= 35 && s.length / l.trim().length > .9 && words.every(w => w.length > 2 || w === '&') && !/kvitto|välkommen|kopia|butik|öppet|datum|gatan|vägen|telefon|tack/i.test(s)) return s;
  }
  return null;
}
const NOT_ITEM = /att betala|total|summa|moms|netto|brutto|rabatt|avrund|kort|visa|mastercard|swish|kontant|växel|belopp|köp\b|tel\b|org|kvitto|datum|kassa|pant|öppet|ref\b|sek\b|betalt|saldo|bonus|exkl|inkl/i;
const letters = t => (t.match(/\p{L}/gu) || []).length;
const swe = n => n.toFixed(2).replace('.', ',');
const QTY = /^\W*(\d{1,4}(?:[.,]\d{1,3})?)\s*(?:st|frp|pkt|förp|m2|m|kg|l)?\s*[x*×à@]/i;
// Varunamnet utan radens momskod, artikelnummer och pris.
const itemName = t => t.replace(/^[^\p{L}\d]+/u, '').replace(/^(?:\p{L}{1,2}\s+)?(?:\d{5,}|\d+\s?-\s?\d[\d-]+)[^\p{L}\d]*/u, '').replace(/^[\dI]\s+(?=\p{L}{3})/u, '')
  .replace(/\s\d+([.,]\d+)?\s*(st|frp|pkt|förp)?\s*[x*×à@]{0,2}\s*$/i, '').replace(/\s{2,}\S{1,2}\s*$/, '').replace(/[^\p{L}\d)%"]+$/u, '').replace(/\s+/g, ' ').trim();
export function findItems(lines) {
  const list = []; let sum = 0, pending = null, last = null;
  const add = (name, amount, qty) => { list.push({ name: name + (qty ? ` (${qty} st)` : ''), amount }); sum += amount; pending = null; last = amount; };
  for (const l of lines) {
    if (/att betala|\btota[l1i]|\bsumma\b/i.test(l)) { if (list.length) break; pending = null; continue; }
    const a = amounts(l), name = itemName(a.length ? l.slice(0, l.search(new RegExp(AMOUNT.source))) : l), q = l.match(QTY);
    if (/rabatt/i.test(l) && a.length) { sum -= Math.abs(a.at(-1)); pending = null; continue; }
    if (letters(name) >= 3 && !NOT_ITEM.test(l)) {
      if (a.length) add(name, a.at(-1), q ? null : l.match(/\s(\d+)\s*(?:st\s*)?[x*×à@]{1,2}\s*\d+[.,]\d\d(?!\d)/i)?.[1]);
      else pending = name;
    } else if (a.length && pending) {
      // Priset står på raden under varan, ofta som "2 x 109,90   219,80".
      const n = q && /^\d+$/.test(q[1]) ? +q[1] : 0;
      add(pending, a.length > 1 || !n ? a.at(-1) : round(n * a[0]), n > 1 ? n : null);
    } else if (!a.length) pending = null;
  }
  return { list, sum: round(sum), count: list.length };
}
const toLines = text => text.split('\n').map(l => l.replace(/[|_~]/g, ' ').replace(/(\d)\s?[.,]\s?[.,]\s?(\d\d)\b/g, '$1.$2').replace(/(\d)(?: [.,]\s?|[.,] )(\d\d)(?![\d.,])/g, '$1.$2').replace(/\s\s+/g, '  ').trim()).filter(Boolean);
// Flera avläsningar av samma foto vägs samman. Varor vars summa stämmer med totalen är säkrast.
export function parseReceipt(texts) {
  const reads = [texts].flat().map(t => { const lines = toLines(t), total = findTotal(lines); return { lines, total, strong: findTotal(lines, true), items: findItems(lines) }; });
  // Läses ett pris olika i två avläsningar provas det andra priset. Det godtas bara om summan då stämmer.
  const repaired = [];
  for (const a of reads) for (const b of reads) if (a !== b && a.items.count === b.items.count) a.items.list.forEach((x, i) => {
    const other = b.items.list[i].amount;
    if (other !== x.amount) repaired.push({ items: { list: a.items.list.map((y, j) => j === i ? { ...y, amount: other } : y), sum: round(a.items.sum - x.amount + other), count: a.items.count } });
  });
  const fits = (r, total) => total != null && r.items.count > 0 && Math.abs(r.items.sum - total) <= 1;
  const totals = reads.map(r => r.total).filter(t => t != null);
  const votes = t => totals.filter(x => x === t).length + reads.filter(r => r.strong === t).length * 2 + (reads.some(r => fits(r, t)) ? 3 : 0);
  const total = [...totals].sort((a, b) => votes(b) - votes(a))[0] ?? null;
  const first = fn => { for (const r of reads) { const v = fn(r.lines); if (v != null) return v; } return null; };
  const best = reads.find(r => fits(r, total)) || repaired.find(r => fits(r, total)) || [...reads].sort((a, b) => b.items.count - a.items.count)[0];
  return { items: best.items.list.slice(0, 40).map(x => `${x.name} ${swe(x.amount)}`).join('; ') || null, date: first(findDate), total, vat: first(l => findVat(l, total)) ?? vatFromNet(reads.flatMap(r => r.lines), total), company: first(findCompany), itemsOk: fits(best, total) };
}
