import * as db from './db.js';
import { settings, FIELDS } from './fields.js';
import { readFree } from './ocr.js';
import { readAi, StopError } from './ai.js';
export const queue = { running: false, total: 0, done: 0, problem: '' };
const listeners = [];
export const onQueue = fn => listeners.push(fn);
const emit = (type, rec) => listeners.forEach(fn => fn(type, rec));
const waiting = [], known = new Set();
export function enqueue(ids) {
  for (const id of ids) if (!known.has(id)) { known.add(id); waiting.push(id); queue.total++; }
  queue.problem = '';
  run();
}
async function run() {
  if (queue.running || !waiting.length) return;
  queue.running = true; emit('start');
  let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  await Promise.all(Array.from({ length: settings.engine === 'ai' ? 3 : 1 }, async () => {
    while (waiting.length && !queue.problem) {
      const id = waiting.shift();
      try {
        const blob = await db.getImage(id);
        if (blob) {
          const engine = settings.engine, data = engine === 'ai' ? await readAi(blob) : await readFree(blob);
          const rec = await db.patchReceipt(id, r => {
            for (const f of FIELDS) if (!r.edited?.[f.key]) r[f.key] = data[f.key];
            r.status = 'done'; r.checked = false; r.itemsOk = data.itemsOk ?? null; r.engine = engine; r.error = '';
          });
          known.delete(id); queue.done++; if (rec) emit('done', rec);
        } else { known.delete(id); queue.done++; }
      } catch (e) {
        if (e instanceof StopError) { waiting.unshift(id); queue.problem ||= e.message; }
        else {
          known.delete(id); queue.done++;
          const rec = await db.patchReceipt(id, r => { r.status = 'done'; r.error = e.message || 'Avläsningen misslyckades.'; }).catch(() => null);
          if (rec) emit('done', rec);
        }
      }
    }
  }));
  lock?.release().catch(() => {});
  queue.running = false;
  if (!queue.problem && waiting.length) return run();
  emit('stop');
  if (!queue.problem) queue.total = queue.done = 0;
}
export function clearQueue() { waiting.length = 0; known.clear(); queue.total = queue.done = 0; queue.problem = ''; }
