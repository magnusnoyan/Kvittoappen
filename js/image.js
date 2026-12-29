async function load(blob) {
  const url = URL.createObjectURL(blob), img = new Image();
  try { img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
}
export function draw(img, max, turns = 0) {
  const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
  const k = Math.min(1, max / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas'), side = turns % 2;
  c.width = side ? h : w; c.height = side ? w : h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(turns * Math.PI / 2);
  g.drawImage(img, -w / 2, -h / 2, w, h);
  return c;
}
const jpeg = (c, q) => new Promise((ok, no) => c.toBlob(b => { c.width = c.height = 0; b ? ok(b) : no(new Error('Bilden kunde inte sparas')); }, 'image/jpeg', q));
export async function prepare(blob, turns = 0) {
  const img = await load(blob);
  return { image: await jpeg(draw(img, 2400, turns), .85), thumb: await jpeg(draw(img, 180, turns), .7) };
}
// Jämnar ut skuggor och ojämnt ljus: varje punkt delas med ljuset runt omkring.
export async function forOcr(blob, turns = 0) {
  const c = draw(await load(blob), 2400, turns), w = c.width, h = c.height, g = c.getContext('2d', { willReadFrequently: true });
  const d = g.getImageData(0, 0, w, h), p = d.data, gray = new Uint8Array(w * h), W = w + 1;
  const sum = new Uint32Array(W * (h + 1));
  for (let y = 0, i = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++, i++) {
    const v = (p[i * 4] * 77 + p[i * 4 + 1] * 150 + p[i * 4 + 2] * 29) >> 8;
    gray[i] = v; row += v; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row;
  } }
  const r = Math.max(12, Math.round(Math.max(w, h) / 50));
  for (let y = 0, i = 0; y < h; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++, i++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
    const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
    const v = Math.max(0, Math.min(255, (gray[i] / (mean + 1) - .45) * 480));
    p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = v;
  } }
  g.putImageData(d, 0, 0);
  return c;
}
