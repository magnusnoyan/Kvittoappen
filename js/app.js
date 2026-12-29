import * as db from './db.js';
import { FIELDS, settings, saveSettings, activeFields, missing, doubts, needsLook, isEmpty, parseNumber, kr } from './fields.js';
import { prepare } from './image.js';
import { queue, onQueue, enqueue, clearQueue } from './queue.js';
import { makeExcel, planZip, makeZip, restoreZip } from './export.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const PAGE = 100;
let receipts = new Map(), filter = 'all', shown = PAGE, current = null, reviewing = false, importing = null, batch = { done: 0, look: 0 };
const thumbs = new Map();
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

let toastTimer;
function toast(text) { const t = $('toast'); (document.querySelector('dialog[open]') || document.body).append(t); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 5000); }
const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Telefonens lagring är full. Exportera och frigör plats.' : e?.message || 'Något gick fel.'); };
const plural = n => n === 1 ? '1 kvitto' : `${n} kvitton`;
const dayName = d => d ? new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d)) : 'Utan datum';
const listing = f => { const s = f.map(x => x.short); return s.length > 1 ? s.slice(0, -1).join(', ') + ' och ' + s.at(-1) : s[0]; };

function thumbUrl(r) {
  const old = thumbs.get(r.id);
  if (old?.blob === r.thumb) return old.url;
  if (old) URL.revokeObjectURL(old.url);
  const url = URL.createObjectURL(r.thumb); thumbs.set(r.id, { blob: r.thumb, url }); return url;
}
function keep(rec) { const old = receipts.get(rec.id); if (old && old.thumbAt === rec.thumbAt) rec.thumb = old.thumb; receipts.set(rec.id, rec); }

let drawTimer;
const refresh = () => { drawTimer ||= setTimeout(() => { drawTimer = 0; render(); }, 120); };
function render() {
  const all = [...receipts.values()], look = all.filter(needsLook), on = k => activeFields().some(f => f.key === k);
  $('summary').textContent = all.length ? plural(all.length) + (on('total') ? `, ${kr(all.reduce((s, r) => s + (r.total || 0), 0))}` : '') : '';
  $('filters').hidden = $('empty').hidden = false;
  if (all.length) $('empty').hidden = true; else $('filters').hidden = true;
  $('missingNotice').hidden = !look.length || queue.running || !!importing;
  $('missingText').textContent = `${plural(look.length)} saknar uppgifter eller behöver kontrolleras.`;
  const busy = importing || queue.running;
  $('progress').hidden = !busy;
  if (importing) { $('progressText').textContent = `Sparar foto ${importing.n} av ${importing.total}. Låt appen vara öppen.`; $('progressBar').value = importing.n / importing.total; }
  else if (queue.running) { $('progressText').textContent = `Läser av kvitto ${Math.min(queue.done + 1, queue.total)} av ${queue.total}. Stängs appen fortsätter den nästa gång.`; $('progressBar').value = queue.done / queue.total; }
  $('problem').hidden = !queue.problem; $('problemText').textContent = queue.problem;
  const unsaved = all.filter(r => r.updatedAt > settings.lastBackup).length;
  $('backupNotice').hidden = busy || unsaved < 25;
  $('backupText').textContent = `${plural(unsaved)} finns bara i den här telefonen. Exportera en zip-fil som säkerhetskopia.`;

  const q = $('search').value.trim().toLowerCase();
  const rows = all.filter(r => (filter === 'all' || needsLook(r)) && (!q || [r.company, r.items, r.date, isEmpty(r.total) ? '' : String(r.total).replace('.', ',')].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || b.createdAt - a.createdAt);
  const out = []; let day, box;
  for (const r of rows.slice(0, shown)) {
    if (!box || day !== (r.date || '')) { day = r.date || ''; box = el('section', { className: 'day' }, el('h2', { textContent: dayName(r.date) })); out.push(box); }
    const row = el('button', { className: 'row' }, el('img', { src: thumbUrl(r), alt: '', loading: 'lazy' }),
      el('b', { textContent: (on('company') && r.company) || 'Kvitto' }), el('span', { className: 'sum', textContent: on('total') && !isEmpty(r.total) ? kr(r.total) : '' }),
      el('span', { className: 'items', textContent: r.status === 'pending' ? 'Väntar på avläsning' : (on('items') && r.items) || '' }));
    const m = missing(r), d = doubts(r);
    if (r.error || m.length || d.length) row.append(el('span', { className: 'flag' }, el('mark', { textContent: r.error ? 'Kunde inte läsas av' : m.length ? 'Saknar ' + listing(m) : d[0].text })));
    row.onclick = () => openDetail(r.id);
    box.append(row);
  }
  if (!rows.length && all.length) out.push(el('p', { className: 'notice', textContent: filter === 'missing' && !q ? 'Alla kvitton är kompletta.' : 'Inga kvitton matchar sökningen.' }));
  $('list').replaceChildren(...out);
  $('more').hidden = rows.length <= shown;
}

// Inläsning av foton
async function ingest(files, single) {
  files = [...files]; if (!files.length || importing) return;
  importing = { n: 0, total: files.length };
  let dup = 0, bad = 0, lastId = null; const ids = [];
  navigator.storage?.persist?.().catch(() => {});
  try {
    for (const file of files) {
      importing.n++; refresh();
      try {
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
        const existing = await db.findHash(hash);
        if (existing) { dup++; lastId = existing; continue; }
        const { image, thumb } = await prepare(file), now = Date.now();
        const rec = { id: crypto.randomUUID(), hash, thumb, thumbAt: now, createdAt: now, updatedAt: now, status: 'pending', items: null, date: null, total: null, vat: null, company: null, edited: {}, accepted: [] };
        await db.addReceipt(rec, image);
        keep(rec); ids.push(rec.id); lastId = rec.id;
      } catch (e) { if (e?.name === 'QuotaExceededError') throw e; console.error(e); bad++; }
    }
  } catch (e) { fail(e); }
  importing = null;
  enqueue(ids); refresh();
  const notes = [];
  if (dup) notes.push(single ? 'Fotot fanns redan.' : `${dup} foto${dup === 1 ? '' : 'n'} fanns redan och hoppades över.`);
  if (bad) notes.push(`${bad} ${bad === 1 ? 'fil' : 'filer'} kunde inte öppnas som bild.`);
  if (single && lastId) await openDetail(lastId);
  if (notes.length) toast(notes.join(' '));
}
const picker = (id, single, before) => $(id).addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  if (importing) return toast('Vänta tills fotona har sparats.');
  if (before && !await before()) return;
  ingest(files, single).catch(fail);
});
picker('camera', true); picker('bulk', false); picker('cameraNext', true, () => saveDetail());

onQueue((type, rec) => {
  if (type === 'done') {
    keep(rec); batch.done++; if (needsLook(rec)) batch.look++;
    if (current === rec.id) fillForm(rec, true);
  }
  if (type === 'stop' && batch.done) {
    if (batch.done > 1 || !current) toast(batch.look ? `${plural(batch.done)} avlästa. ${batch.look} behöver kontrolleras.` : `${plural(batch.done)} avlästa.`);
    batch = { done: 0, look: 0 };
  }
  if (type === 'stop' && queue.problem && receipts.has(current)) fillForm(receipts.get(current), true);
  refresh();
});
$('retryAll').onclick = () => { queue.problem = ''; enqueue([...receipts.values()].filter(r => r.status === 'pending').map(r => r.id)); refresh(); };

// Ett kvitto
let photoUrl, dirty = new Set();
async function showPhoto(id) {
  const blob = await db.getImage(id); if (current !== id || !blob) return;
  URL.revokeObjectURL(photoUrl); photoUrl = URL.createObjectURL(blob); $('photoImg').src = photoUrl;
}
async function openDetail(id) {
  const r = receipts.get(id); if (!r) return;
  current = id; dirty = new Set(); $('photoImg').removeAttribute('src');
  fillForm(r); if (!$('detail').open) $('detail').showModal(); $('detail').scrollTop = 0;
  await showPhoto(id);
}
const companies = () => [...new Set([...receipts.values()].map(r => r.company).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'sv'));
function fillForm(r, merge = false) {
  const m = missing(r), d = doubts(r), box = $('fields');
  if (!merge || !box.children.length) {
    box.replaceChildren(...activeFields().map(f => {
      const input = el(f.key === 'items' ? 'textarea' : 'input', { id: 'f-' + f.key, name: f.key, autocomplete: 'off' });
      if (f.key === 'date') input.type = 'date';
      if (f.key === 'total' || f.key === 'vat') input.inputMode = 'text';
      if (f.key === 'company') input.setAttribute('list', 'companyList');
      input.addEventListener('input', () => dirty.add(f.key));
      return el('div', { className: 'field' }, el('label', { htmlFor: input.id }, el('span', { textContent: f.label })), input, el('small', { id: 'n-' + f.key }));
    }), el('datalist', { id: 'companyList' }, ...companies().map(c => el('option', { value: c }))));
  }
  for (const f of activeFields()) {
    const input = $('f-' + f.key), isM = m.includes(f), doubt = d.find(x => x.key === f.key); if (!input) continue;
    if (!dirty.has(f.key)) input.value = isEmpty(r[f.key]) ? '' : typeof r[f.key] === 'number' ? String(r[f.key]).replace('.', ',') : r[f.key];
    input.closest('.field').classList.toggle('isMissing', isM || !!doubt);
    $('n-' + f.key).textContent = isM ? 'Hittades inte på kvittot. Fyll i om du vet.' : doubt ? doubt.text + '. Kontrollera mot fotot.' : '';
  }
  const text = r.status === 'pending' ? (queue.problem ? 'Avläsningen är pausad. Du kan fylla i själv.' : 'Läser av kvittot. Du kan fylla i själv under tiden.') : r.error ? r.error + ' Fyll i uppgifterna själv eller läs om.' : m.length ? `Saknar ${listing(m)}.` : '';
  $('detailStatus').replaceChildren(...(text ? [r.status === 'pending' ? text : el('mark', { textContent: text })] : []));
  $('accept').hidden = !m.length;
  $('save').textContent = reviewing ? 'Spara och visa nästa' : 'Spara';
  $('nextPhotoLabel').hidden = reviewing;
  $('detailTitle').textContent = reviewing ? `${plural([...receipts.values()].filter(needsLook).length)} kvar` : 'Kvitto';
}
async function saveDetail(accept = false) {
  const values = {};
  for (const f of activeFields()) {
    const input = $('f-' + f.key); let v = input.value.trim() || null;
    if (v && (f.key === 'total' || f.key === 'vat')) { v = parseNumber(v); if (Number.isNaN(v)) { input.focus(); toast(`${f.label}: skriv ett belopp, till exempel 1249,50.`); return false; } }
    values[f.key] = v;
  }
  const rec = await db.patchReceipt(current, r => {
    for (const k in values) if ((r[k] ?? null) !== values[k]) { r[k] = values[k]; r.edited = { ...r.edited, [k]: true }; }
    if (r.status === 'done') {
      r.checked = true; r.error = '';
      if (accept) r.accepted = [...new Set([...(r.accepted || []), ...FIELDS.filter(f => k_in(values, f.key) && isEmpty(values[f.key])).map(f => f.key)])];
    }
  });
  if (rec) keep(rec);
  dirty = new Set(); refresh(); return true;
}
const k_in = (o, k) => Object.hasOwn(o, k);
let skipped = new Set();
function nextReview() {
  const next = [...receipts.values()].filter(r => needsLook(r) && !skipped.has(r.id)).sort((a, b) => a.createdAt - b.createdAt)[0];
  if (next) openDetail(next.id).catch(fail); else { $('detail').close(); toast(skipped.size ? 'Du har gått igenom alla.' : 'Alla kvitton är kompletta.'); }
}
async function finish(accept) { const id = current; if (!await saveDetail(accept)) return; if (reviewing) { skipped.add(id); nextReview(); } else $('detail').close(); }
$('form').onsubmit = e => { e.preventDefault(); finish(false).catch(fail); };
$('accept').onclick = () => finish(true).catch(fail);
$('review').onclick = () => { reviewing = true; skipped = new Set(); nextReview(); };
$('detail').addEventListener('close', () => { current = null; reviewing = false; refresh(); });
$('remove').onclick = async () => {
  if (!confirm('Ta bort kvittot och fotot? Det går inte att ångra.')) return;
  const id = current; await db.removeReceipt(id); receipts.delete(id);
  if (reviewing) nextReview(); else $('detail').close(); refresh();
};
async function reread(turn) {
  const id = current, busy = [$('rotate'), $('reread')]; busy.forEach(b => b.disabled = true);
  try {
    if (dirty.size && !await saveDetail()) return;
    const pics = turn ? await prepare(await db.getImage(id), 1) : null;
    const rec = await db.patchReceipt(id, r => { r.status = 'pending'; r.error = ''; r.accepted = []; r.checked = false; if (pics) { r.thumb = pics.thumb; r.thumbAt = Date.now(); } }, pics?.image);
    if (!rec) return;
    keep(rec); enqueue([id]);
    if (current === id) { fillForm(rec); if (turn) await showPhoto(id); }
    refresh();
  } finally { busy.forEach(b => b.disabled = false); }
}
$('rotate').onclick = () => reread(true).catch(fail);
$('reread').onclick = () => reread(false).catch(fail);
$('photo').onclick = () => { if (photoUrl) { $('zoomImg').src = photoUrl; $('zoom').showModal(); } };

// Export
async function deliver(blob, name, after) {
  const file = new File([blob], name, { type: blob.type });
  if ((ios || matchMedia('(pointer: coarse)').matches) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; throw new Error('Filen kunde inte delas. Försök igen.'); }
  } else {
    const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  after?.();
}
const outRow = (name, blob, after) => {
  const b = el('button', { className: 'button', textContent: 'Spara eller dela' });
  b.onclick = () => deliver(blob, name, after).catch(fail);
  return el('div', { className: 'out' }, el('span', { textContent: `${name} (${blob.size < 1e6 ? Math.ceil(blob.size / 1e3) + ' kB' : (blob.size / 1e6).toFixed(1).replace('.', ',') + ' MB'})` }), b);
};
const today = () => new Date().toLocaleDateString('sv-SE');
const busyButton = (btn, fn) => { btn.onclick = async () => { if (!receipts.size) return toast('Det finns inga kvitton att exportera.'); btn.disabled = true; try { await fn(); } catch (e) { fail(e); } btn.disabled = false; }; };
$('openExport').onclick = () => {
  $('excelOut').replaceChildren(); $('zipOut').replaceChildren(); $('exportDialog').showModal();
  const n = [...receipts.values()].filter(r => r.status === 'pending').length; if (n) toast(`${plural(n)} är inte avlästa än.`);
};
$('backupNow').onclick = () => $('openExport').click();
busyButton($('makeExcel'), async () => { const blob = await makeExcel([...receipts.values()]); $('excelOut').replaceChildren(outRow(`Kvitton ${today()}.xlsx`, blob)); });
busyButton($('makeZip'), async () => {
  const at = Date.now(), parts = await planZip([...receipts.values()]), box = $('zipOut'), saved = new Set(); box.replaceChildren();
  for (const [i, part] of parts.entries()) {
    const line = el('p'); box.append(line);
    const name = `Kvitton ${today()}${parts.length > 1 ? ` del ${i + 1} av ${parts.length}` : ''}.zip`;
    const blob = await makeZip(part, n => { line.textContent = `Packar ${name}: ${Math.min(n, part.length)} av ${part.length}`; });
    line.replaceWith(outRow(name, blob, () => { saved.add(i); if (saved.size === parts.length) { saveSettings({ lastBackup: at }); refresh(); } }));
  }
});
$('restore').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; let added = 0, skippedN = 0;
  try { for (const f of files) { toast('Läser in zip-filen.'); const r = await restoreZip(f, prepare); added += r.added; skippedN += r.skipped; } toast(`${plural(added)} återställda.${skippedN ? ` ${skippedN} fanns redan.` : ''}`); } catch (err) { fail(err); }
  await reload();
};

// Inställningar
function drawSettings() {
  $('fieldToggles').replaceChildren(...FIELDS.map(f => {
    const box = el('input', { type: 'checkbox', checked: !settings.off.includes(f.key) });
    box.onchange = () => { saveSettings({ off: box.checked ? settings.off.filter(k => k !== f.key) : [...settings.off, f.key] }); refresh(); };
    return el('label', { className: 'toggle' }, f.label, box);
  }));
  document.querySelectorAll('[name=engine]').forEach(r => { r.checked = r.value === settings.engine; r.onchange = () => { saveSettings({ engine: r.value }); $('aiBox').hidden = r.value !== 'ai'; }; });
  $('aiBox').hidden = settings.engine !== 'ai'; $('apiKey').value = settings.apiKey; $('model').value = settings.model;
  navigator.storage?.estimate?.().then(e => { $('storageInfo').textContent = `${plural(receipts.size)} tar ungefär ${Math.round((e.usage || 0) / 1e6)} MB i telefonen.`; }).catch(() => {});
}
$('openSettings').onclick = () => { drawSettings(); $('settings').showModal(); };
$('apiKey').onchange = e => saveSettings({ apiKey: e.target.value.trim() });
$('model').onchange = e => saveSettings({ model: e.target.value });
$('settings').addEventListener('close', () => {
  if (settings.engine === 'ai' && !settings.apiKey) { saveSettings({ engine: 'free' }); toast('Ingen API-nyckel angavs. Gratis avläsning används.'); }
  if (queue.problem) $('retryAll').click();
  refresh();
});
$('rereadMissing').onclick = async () => {
  const list = [...receipts.values()].filter(needsLook);
  if (!$('apiKey').value.trim()) return toast('Lägg in en API-nyckel först.');
  if (!list.length) return toast('Det finns inga kvitton att kontrollera.');
  if (!confirm(`Skicka ${plural(list.length)} till Anthropic för avläsning? Uppgifter du själv fyllt i ändras inte.`)) return;
  for (const r of list) keep(await db.patchReceipt(r.id, x => { x.status = 'pending'; x.error = ''; }));
  enqueue(list.map(r => r.id)); $('settings').close();
};
$('wipe').onclick = async () => {
  if (!receipts.size || !confirm(`Radera ${plural(receipts.size)} och alla foton från telefonen? Det går inte att ångra.`)) return;
  clearQueue(); await db.wipe(); saveSettings({ lastBackup: 0 }); await reload(); $('settings').close();
};

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => {
  const d = b.closest('dialog');
  if (d.id === 'detail' && dirty.size && !confirm('Stäng utan att spara dina ändringar?')) return;
  d.close();
});
$('detail').addEventListener('cancel', e => { if (dirty.size && !confirm('Stäng utan att spara dina ändringar?')) e.preventDefault(); });
$('filters').onclick = e => { const b = e.target.closest('[data-filter]'); if (!b) return; filter = b.dataset.filter; shown = PAGE; document.querySelectorAll('[data-filter]').forEach(x => x.setAttribute('aria-pressed', x === b)); render(); };
$('search').oninput = () => { shown = PAGE; refresh(); };
$('more').onclick = () => { shown += PAGE; render(); };
$('install').hidden = !ios || standalone || settings.skipInstall;
$('skipInstall').onclick = () => { saveSettings({ skipInstall: true }); $('install').hidden = true; };

async function reload() { receipts = new Map((await db.allReceipts()).map(r => [r.id, r])); render(); const p = [...receipts.values()].filter(r => r.status === 'pending').map(r => r.id); if (p.length) enqueue(p); }
reload().catch(e => { $('problem').hidden = false; $('retryAll').hidden = true; $('problemText').textContent = 'Appen kan inte spara i den här webbläsaren. Stäng av privat surfning och öppna sidan igen.'; console.error(e); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
