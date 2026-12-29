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
// Hittar papperet: den största ljusa och färglösa ytan. Bord, golv och händer ska inte läsas som text.
// Svarar med papperets vänster- och högerkant rad för rad, eller null om det inte går att avgöra.
function findPaper(src) {
  const s = draw(src, 320), w = s.width, h = s.height, p = s.getContext('2d').getImageData(0, 0, w, h).data, n = w * h;
  const v = new Uint8Array(n), hist = new Float64Array(256);
  for (let i = 0; i < n; i++) hist[v[i] = Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2])]++;
  let all = 0, low = 0, lowSum = 0, best = -1, cut = 0;
  hist.forEach((c, k) => { all += c * k; });
  for (let k = 0; k < 256; k++) {
    low += hist[k]; lowSum += hist[k] * k;
    if (!low || low === n) continue;
    const between = low * (n - low) * (lowSum / low - (all - lowSum) / (n - low)) ** 2;
    if (between > best) { best = between; cut = k; }
  }
  const seen = new Uint8Array(n), stack = new Int32Array(n); let paper = null;
  for (let start = 0; start < n; start++) {
    if (seen[start] || v[start] <= cut) continue;
    let top = 0, area = 0; const L = new Int32Array(h).fill(w), R = new Int32Array(h).fill(-1);
    stack[top++] = start; seen[start] = 1;
    const push = j => { if (!seen[j] && v[j] > cut) { seen[j] = 1; stack[top++] = j; } };
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w; area++;
      if (x < L[y]) L[y] = x; if (x > R[y]) R[y] = x;
      if (x) push(i - 1); if (x < w - 1) push(i + 1); if (y) push(i - w); if (y < h - 1) push(i + w);
    }
    if (!paper || area > paper.area) paper = { area, L, R };
  }
  if (!paper) return null;
  const rows = []; let box = 0;
  for (let y = 0; y < h; y++) if (paper.R[y] >= 0) { rows.push(y); box += paper.R[y] - paper.L[y] + 1; }
  if (paper.area < n * .05 || paper.area > n * .93 || paper.area < box * .7) return null;
  const mid = (arr, y, high) => { const a = []; for (let k = y - 9; k <= y + 9; k++) if (paper.R[k] >= 0) a.push(arr[k]); a.sort((x, z) => x - z); return a[Math.floor(a.length * (high ? .6 : .4))]; };
  const k = src.width / w, y0 = rows[0], y1 = rows.at(-1), left = [], right = [];
  for (let y = y0; y <= y1; y++) {
    // Papperets hörn: följ kanten exakt. Annars jämnas den ut över raderna intill.
    const end = (y < y0 + 9 || y > y1 - 9) && paper.R[y] >= 0;
    left.push((end ? paper.L[y] : mid(paper.L, y, false)) * k); right.push(((end ? paper.R[y] : mid(paper.R, y, true)) + 1) * k);
  }
  return { y0: y0 * k, y1: (y1 + 1) * k, step: k, left, right, x0: Math.min(...left), x1: Math.max(...right) };
}
// Vinkeln där textraderna ligger mest vågrätt.
function skew(c) {
  const s = draw(c, 900), w = s.width, h = s.height, p = s.getContext('2d').getImageData(0, 0, w, h).data, dots = [];
  for (let y = 0; y < h; y++) for (let x = 0, run = 0; x <= w; x++) {
    // Bara korta streck räknas som text, inte mörka fält och veck.
    if (x < w && p[(y * w + x) * 4] < 110) run++; else { if (run && run <= 9) for (let j = 1; j <= run; j++) dots.push(x - j, y); run = 0; }
  }
  if (dots.length < 400) return 0;
  const score = a => {
    const t = Math.tan(a * Math.PI / 180), rows = new Float64Array(h + w + 2), off = w / 2; let sum = 0;
    for (let i = 0; i < dots.length; i += 2) rows[Math.max(0, Math.round(dots[i + 1] - dots[i] * t + off))]++;
    for (let i = 1; i < rows.length; i++) sum += (rows[i] - rows[i - 1]) ** 2;
    return sum;
  };
  let best = 0, top = score(0);
  for (let a = -6; a <= 6; a += .25) { const v = score(a); if (v > top) { top = v; best = a; } }
  return best;
}
// Gör fotot lättläst: beskär till papperet, jämnar ut skuggor och rätar upp raderna.
export async function forOcr(blob, turns = 0) {
  const src = draw(await load(blob), 2400, turns), paper = findPaper(src);
  const b = paper || { x0: 0, x1: src.width, y0: 0, y1: src.height };
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0, k = Math.min(2, Math.max(1, 1300 / Math.min(bw, bh)), 4200 / Math.max(bw, bh));
  const c = document.createElement('canvas'); c.width = Math.round(bw * k); c.height = Math.round(bh * k);
  let g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
  g.drawImage(src, b.x0, b.y0, bw, bh, 0, 0, c.width, c.height);
  src.width = src.height = 0;
  flatten(c, g);
  if (paper) {
    g.fillStyle = '#fff'; const pad = 6 * k, row = paper.step * k;
    paper.left.forEach((x, i) => { const y = Math.floor(i * row), l = (x - b.x0) * k + pad, r = (paper.right[i] - b.x0) * k - pad; g.fillRect(0, y, l, row + 1); g.fillRect(r, y, c.width - r, row + 1); });
  }
  const angle = skew(c);
  const out = document.createElement('canvas'), m = 30; out.width = c.width + 2 * m; out.height = c.height + 2 * m;
  g = out.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
  g.translate(out.width / 2, out.height / 2); g.rotate(-angle * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
  c.width = c.height = 0;
  return out;
}
// Varje punkt delas med ljuset runt omkring, så att skuggor och veck försvinner.
function flatten(c, g) {
  const w = c.width, h = c.height;
  const d = g.getImageData(0, 0, w, h), p = d.data, gray = new Uint8Array(w * h), W = w + 1;
  const sum = new Uint32Array(W * (h + 1));
  for (let y = 0, i = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++, i++) {
    const v = (p[i * 4] * 77 + p[i * 4 + 1] * 150 + p[i * 4 + 2] * 29) >> 8;
    gray[i] = v; row += v; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row;
  } }
  const r = Math.max(12, Math.round(Math.min(w, h) / 30));
  for (let y = 0, i = 0; y < h; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++, i++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
    const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
    const v = Math.max(0, Math.min(255, (gray[i] / (mean + 1) - .45) * 480));
    p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = v;
  } }
  g.putImageData(d, 0, 0);
}
