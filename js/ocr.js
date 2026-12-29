import { forOcr } from './image.js';
import { parseReceipt } from './parse.js';
let worker;
const base = new URL('../vendor/tesseract/', import.meta.url).href;
function script(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('Textavläsningen kunde inte laddas. Kontrollera uppkopplingen.')); }; document.head.append(s); }); }
async function getWorker() {
  return worker ||= (async () => {
    if (!window.Tesseract) await script(base + 'tesseract.min.js');
    const w = await Tesseract.createWorker('swe', 1, { workerPath: base + 'worker.min.js', corePath: base.replace(/\/$/, ''), langPath: base.replace(/\/$/, ''), workerBlobURL: false });
    return w;
  })().catch(e => { worker = null; throw e instanceof Error ? e : new Error(String(e)); });
}
async function once(blob, turns, mode = '4') {
  const w = await getWorker(), c = await forOcr(blob, turns);
  await w.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
  const { data } = await w.recognize(c);
  c.width = c.height = 0;
  const words = (data.text.match(/\p{L}{3,}/gu) || []).length;
  return { text: data.text, score: data.confidence * Math.min(1, words / 8) };
}
export async function readFree(blob) {
  let best = await once(blob, 0);
  // Ser texten ut som skräp ligger kvittot troligen på sidan.
  if (best.score < 40) for (const t of [1, 3, 2]) { const r = await once(blob, t); if (r.score > best.score) best = { ...r, turns: t }; if (best.score > 60) break; }
  if (best.score < 20) return { items: null, date: null, total: null, vat: null, company: null };
  // Läs om på andra sätt tills allt är hittat och varorna summerar till totalen.
  const texts = [best.text]; let out = parseReceipt(texts);
  for (const mode of ['6', '11']) {
    if (out.itemsOk && !Object.values(out).includes(null)) break;
    texts.push((await once(blob, best.turns || 0, mode)).text); out = parseReceipt(texts);
  }
  return out;
}
