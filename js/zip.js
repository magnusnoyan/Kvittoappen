// Liten zip-skrivare och läsare utan komprimering (jpg är redan komprimerat).
// Fotona hålls som Blob, så hundratals bilder behöver inte rymmas i minnet samtidigt.
const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = b => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const enc = new TextEncoder();
export async function writeZip(files, onStep = () => {}) {
  const parts = [], central = [], now = new Date();
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, day = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate();
  let at = 0, n = 0;
  for (const f of files) {
    const blob = await f.blob(), name = enc.encode(f.name), sum = crc(new Uint8Array(await blob.arrayBuffer()));
    const common = v => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(6, time, true); v.setUint16(8, day, true); v.setUint32(10, sum, true); v.setUint32(14, blob.size, true); v.setUint32(18, blob.size, true); v.setUint16(22, name.length, true); };
    const h = new Uint8Array(30 + name.length); new DataView(h.buffer).setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4)); h.set(name, 30);
    const c = new Uint8Array(46 + name.length), cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(new DataView(c.buffer, 6)); cv.setUint32(42, at, true); c.set(name, 46);
    parts.push(h, blob); central.push(c); at += h.length + blob.size; onStep(++n);
  }
  const size = central.reduce((s, c) => s + c.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, n, true); e.setUint16(10, n, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}
export async function readZip(blob) {
  const bad = () => new Error('Det här är inte en zip-fil från appen.');
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer());
  let i = tail.byteLength - 22; while (i >= 0 && tail.getUint32(i, true) !== 0x06054b50) i--;
  if (i < 0) throw bad();
  const start = tail.getUint32(i + 16, true), len = tail.getUint32(i + 12, true), v = new DataView(await blob.slice(start, start + len).arrayBuffer());
  const out = new Map(), dec = new TextDecoder();
  for (let p = 0; p + 46 <= v.byteLength;) {
    if (v.getUint32(p, true) !== 0x02014b50) throw bad();
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(v.buffer, p + 46, nl));
    out.set(name, async type => {
      if (method !== 0) throw new Error('Zip-filen har packats om. Använd originalfilen från appen.');
      const h = new DataView(await blob.slice(off, off + 30).arrayBuffer()), s = off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      return blob.slice(s, s + size, type);
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}
