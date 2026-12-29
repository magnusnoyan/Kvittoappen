// Allt sparas i telefonens egen databas (IndexedDB).
let dbp;
function open() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('kvittoappen', 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore('receipts', { keyPath: 'id' });
      s.createIndex('hash', 'hash');
      r.result.createObjectStore('images');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}
async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    let out;
    fn(t, v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = t.onabort = () => rej(t.error || new Error('Databasfel'));
  });
}
const get = (store, key) => tx([store], 'readonly', (t, ok) => { const r = t.objectStore(store).get(key); r.onsuccess = () => ok(r.result); });
export const allReceipts = () => tx(['receipts'], 'readonly', (t, ok) => { const r = t.objectStore('receipts').getAll(); r.onsuccess = () => ok(r.result); });
export const getReceipt = id => get('receipts', id);
export const getImage = id => get('images', id);
export const findHash = hash => tx(['receipts'], 'readonly', (t, ok) => { const r = t.objectStore('receipts').index('hash').getKey(hash); r.onsuccess = () => ok(r.result); });
export const addReceipt = (rec, image) => tx(['receipts', 'images'], 'readwrite', t => { t.objectStore('receipts').put(rec); t.objectStore('images').put(image, rec.id); });
export const removeReceipt = id => tx(['receipts', 'images'], 'readwrite', t => { t.objectStore('receipts').delete(id); t.objectStore('images').delete(id); });
export const wipe = () => tx(['receipts', 'images'], 'readwrite', t => { t.objectStore('receipts').clear(); t.objectStore('images').clear(); });
// Läser och skriver i samma transaktion, så att avläsning och handredigering inte skriver över varandra.
export const patchReceipt = (id, change, image) => tx(['receipts', 'images'], 'readwrite', (t, ok) => {
  const s = t.objectStore('receipts'), r = s.get(id);
  r.onsuccess = () => {
    if (!r.result) return;
    const rec = r.result;
    change(rec);
    rec.updatedAt = Date.now();
    s.put(rec);
    if (image) t.objectStore('images').put(image, id);
    ok(rec);
  };
});
