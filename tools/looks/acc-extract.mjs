#!/usr/bin/env node
/**
 * Слои аксессуаров для фото образов. На входе базовый кадр и его правка, где аксессуары дорисованы
 * мятным цветом (шапочка, шнурок с бейджем, шопер в руке, сабо; или только докерка).
 * Мятные пиксели = вещь; рядом с ней берутся и изменённые светлые пиксели (бейдж, кант).
 * Вещь перекрашивается в цвета каталога с сохранением складок и режется в PNG со своей рамкой.
 *   node tools/looks/acc-extract.mjs <base.jpg> <edit.jpg> <key: f_front_nocoat> <all|dokerka> <outDir>
 * -> <outDir>/<key>_<item>_<color>.png и <outDir>/<key>_<items>.json (рамки в долях кадра)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [basePath, editPath, key, mode, outDir] = process.argv.slice(2);
const base = await sharp(basePath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = base.info.width, H = base.info.height, N = W * H;
const B = base.data;
const editRaw = await sharp(editPath).removeAlpha().resize(W, H, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();

// выравнивание правки по базе: сдвиг до ±12 px по туловищу (без аксессуаров)
const lum = (d, i) => 0.2126 * d[i * 3] + 0.7152 * d[i * 3 + 1] + 0.0722 * d[i * 3 + 2];
let best = { dx: 0, dy: 0, d: Infinity };
for (let dy = -12; dy <= 12; dy += 2) for (let dx = -12; dx <= 12; dx += 2) {
  let d = 0;
  for (let y = Math.round(H * 0.25); y < H * 0.85; y += 6) for (let x = Math.round(W * 0.3); x < W * 0.7; x += 6) {
    const xs = x + dx, ys = y + dy;
    d += Math.abs(lum(B, y * W + x) - lum(editRaw, ys * W + xs));
  }
  if (d < best.d) best = { dx, dy, d };
}
const E = Buffer.alloc(N * 3, 255);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const xs = x + best.dx, ys = y + best.dy;
  if (xs < 0 || ys < 0 || xs >= W || ys >= H) continue;
  const s = (ys * W + xs) * 3, t = (y * W + x) * 3;
  E[t] = editRaw[s]; E[t + 1] = editRaw[s + 1]; E[t + 2] = editRaw[s + 2];
}

const hsv = (d, i) => {
  const r = d[i * 3] / 255, g = d[i * 3 + 1] / 255, b = d[i * 3 + 2] / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dd = mx - mn;
  let h = 0;
  if (dd > 1e-6) h = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  return [(h * 60 + 360) % 360, mx > 0 ? dd / mx : 0, mx];
};
const mint = new Uint8Array(N), mintSoft = new Float32Array(N), diff = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const [h, s, v] = hsv(E, i);
  if (h >= 115 && h <= 190 && v > 0.2) { mintSoft[i] = Math.min(1, Math.max(0, (s - 0.08) / 0.17)); if (s > 0.2) mint[i] = 1; }
  let m = 0;
  for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(E[i * 3 + k] - B[i * 3 + k]));
  diff[i] = m;
}

// фигура базы
let y0 = H, y1 = 0;
for (let i = 0; i < N; i += 3) if (Math.min(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]) < 232) { const y = (i / W) | 0; if (y < y0) y0 = y; if (y > y1) y1 = y; }
const FH = y1 - y0;
let fx0 = W, fx1 = 0;
for (let y = Math.round(y0 + FH * 0.3); y < y0 + FH * 0.32; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (Math.min(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]) < 232) { if (x < fx0) fx0 = x; if (x > fx1) fx1 = x; } }
const cx = (fx0 + fx1) / 2;

// связные области мятного
const comp = new Int32Array(N).fill(-1), comps = [];
const stack = new Int32Array(N);
for (let s = 0; s < N; s++) {
  if (!mint[s] || comp[s] >= 0) continue;
  const id = comps.length; let sp = 0, n = 0, sx = 0, sy = 0, bx0 = W, bx1 = 0, by0 = H, by1 = 0;
  stack[sp++] = s; comp[s] = id;
  while (sp) {
    const i = stack[--sp]; n++; const x = i % W, y = (i / W) | 0; sx += x; sy += y;
    if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && mint[j] && comp[j] < 0) { comp[j] = id; stack[sp++] = j; }
  }
  comps.push({ n, cx: sx / n, cy: sy / n, bx0, bx1, by0, by1 });
}
const minN = N * 0.00003;
const itemOf = (c) => {
  if (mode === "dokerka") return c.cy < y0 + FH * 0.14 ? "dokerka" : null;
  if (c.cy < y0 + FH * 0.1) return "cap";
  if (c.cy > y1 - FH * 0.08) return "sabo";
  if (Math.abs(c.cx - cx) < FH * 0.09 && c.cy < y0 + FH * 0.45) return "lanyard";
  return "shopper";
};
const items = {};
comps.forEach((c, id) => {
  if (c.n < minN) return;
  const it = itemOf(c);
  if (!it) return;
  (items[it] ??= { ids: new Set(), bx0: W, bx1: 0, by0: H, by1: 0 });
  const o = items[it]; o.ids.add(id);
  o.bx0 = Math.min(o.bx0, c.bx0); o.bx1 = Math.max(o.bx1, c.bx1); o.by0 = Math.min(o.by0, c.by0); o.by1 = Math.max(o.by1, c.by1);
});

const COLORS = {
  cap: { navy: "#1F2B5F", blue: "#2738A2", emerald: "#244F56", lightblue: "#81A1D2", pink: "#E5B2BB", white: "#F4F4F2" },
  dokerka: { navy: "#1F2B5F", blue: "#2738A2", emerald: "#244F56", lightblue: "#81A1D2", pink: "#E5B2BB", white: "#F4F4F2" },
  sabo: { white: "#F4F4F2", grey: "#9A9DA3", black: "#2A2A2D", navy: "#1F2B5F", pink: "#E5B2BB" },
  lanyard: { black: "#2A2A2D", grey: "#9A9DA3", blue: "#2738A2" },
  shopper: { silver: "#C9CCD1" },
};
mkdirSync(outDir, { recursive: true });
const meta = {};
const R = Math.round(FH * 0.012);
for (const [it, o] of Object.entries(items)) {
  const pad = Math.round(FH * 0.03);
  const X0 = Math.max(0, o.bx0 - pad), X1 = Math.min(W - 1, o.bx1 + pad), Y0 = Math.max(0, o.by0 - pad), Y1 = Math.min(H - 1, o.by1 + pad);
  const w = X1 - X0 + 1, h = Y1 - Y0 + 1;
  // ядро: мятные пиксели вещи; кайма R: мягкие мятные края и изменённые светлые пиксели (бейдж, кант)
  const core = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (Y0 + y) * W + X0 + x; if (mint[i] && o.ids.has(comp[i])) core[y * w + x] = 1; }
  const near = new Uint8Array(w * h);
  const NR = it === "lanyard" ? R * 4 : R;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (core[y * w + x]) {
    for (let k = -NR; k <= NR; k += 2) { const xx = x + k; if (xx >= 0 && xx < w) near[y * w + xx] = 1; }
  }
  const near2 = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (near[y * w + x]) for (let k = -NR; k <= NR; k += 2) { const yy = y + k; if (yy >= 0 && yy < h) near2[yy * w + x] = 1; }
  const alpha = new Float32Array(w * h), isMint = new Uint8Array(w * h);
  const ls = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = y * w + x, i = (Y0 + y) * W + X0 + x;
    if (core[j]) { alpha[j] = 1; isMint[j] = 1; ls.push(lum(E, i)); continue; }
    if (!near2[j]) continue;
    const [hh, s] = hsv(E, i);
    if (mintSoft[i] > 0 && hh >= 115 && hh <= 190) { alpha[j] = mintSoft[i]; isMint[j] = 1; continue; }
    // светлые нейтральные детали (бейдж, кант, тени вещи), только если правка их добавила
    if (diff[i] > 30 && s < 0.12 && it === "lanyard") alpha[j] = Math.min(1, (diff[i] - 30) / 30);
  }
  ls.sort((a, b) => a - b);
  const ref = ls[Math.floor(ls.length * 0.9)] || 200;
  for (const [cname, hex] of Object.entries(COLORS[it] ?? {})) {
    const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const dark = c[0] + c[1] + c[2] < 180;
    const out = Buffer.alloc(w * h * 4);
    for (let j = 0; j < w * h; j++) {
      if (!alpha[j]) continue;
      const i = ((Y0 + ((j / w) | 0)) * W + X0 + (j % w)) * 3;
      if (isMint[j]) {
        // тёмным цветам нужен подъём бликов, иначе резина и ткань выглядят плоскими
        const sh = Math.min(1.15, lum(E, i / 3) / ref);
        for (let k = 0; k < 3; k++) out[j * 4 + k] = Math.round(Math.min(255, dark ? c[k] * sh + 60 * Math.max(0, sh - 0.95) : c[k] * sh));
      } else for (let k = 0; k < 3; k++) out[j * 4 + k] = E[i + k];
      out[j * 4 + 3] = Math.round(alpha[j] * 255);
    }
    await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toFile(path.join(outDir, `${key}_${it}_${cname}.png`));
  }
  meta[it] = { x: X0 / W, y: Y0 / H, w: w / W, h: h / H };
}
writeFileSync(path.join(outDir, `${key}_${mode}.json`), JSON.stringify(meta));
console.log(key, mode, "shift", best.dx, best.dy, Object.entries(meta).map(([k, v]) => `${k}:${(v.w * W) | 0}x${(v.h * H) | 0}`).join(" "));
