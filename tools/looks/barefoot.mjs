#!/usr/bin/env node
/**
 * Слой «без обуви» для примерочной: на всех базах модель снята в белых сабо, и пока обувь не выбрана,
 * сабо на ней быть не должно. Правка низа кадра (assets/looks/barefoot/edit_{front,back}.jpg, сетка 2x2:
 * f_nocoat, f_coat / m_nocoat, m_coat) превращается в слой поверх любого кадра этой базы.
 * Слой закрывает сабо и пол рядом, штанину не трогает: её цвет меняется вместе с брюками.
 *
 *   node tools/looks/barefoot.mjs
 *   -> public/looks/acc/<база>_barefoot_skin.webp и рамка barefoot в public/looks/acc.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const SCALE = 1600 / 1800, W = 900, H = 600, X0 = 450, Y0 = 1800, N = W * H;
const acc = JSON.parse(readFileSync("public/looks/acc.json", "utf8"));
const hsv = (d, i) => {
  const r = d[i * 3] / 255, g = d[i * 3 + 1] / 255, b = d[i * 3 + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
  const h = c < 1e-6 ? 0 : mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return [(h * 60 + 360) % 360, mx > 0 ? c / mx : 0, mx];
};
/** Ткань брюк: розовая или голубая. */
const cloth = (d, i) => { const [h, s] = hsv(d, i); return (h >= 300 && s > 0.1) || (h >= 190 && h < 250 && s > 0.09); };

for (const view of ["front", "back"]) for (const [n, base] of [`f_${view}_nocoat`, `f_${view}_coat`, `m_${view}_nocoat`, `m_${view}_coat`].entries()) {
  const src = await sharp(`assets/looks/base/${base}.jpg`).extract({ left: X0, top: Y0, width: W, height: H }).removeAlpha().raw().toBuffer();
  const edit = await sharp(`assets/looks/barefoot/edit_${view}.jpg`).extract({ left: (n % 2) * W, top: (n >> 1) * H, width: W, height: H }).removeAlpha().raw().toBuffer();
  // низ штанины в каждом столбце: последняя строка длинной полосы ткани
  const hem = new Int16Array(W).fill(-1);
  for (let x = 0; x < W; x++) { let run = 0; for (let y = 0; y < H; y++) { if (cloth(src, y * W + x)) { run++; if (run > 6) hem[x] = y; } else run = 0; } }
  // слой начинается у самого низа штанин: выше, вдоль их боков, правка могла сместиться на пиксель
  const hems = [...hem].filter((y) => y > 300).sort((a, b) => a - b), from = hems[Math.floor(hems.length * 0.5)] - 14;
  // фон правки чуть серее белого: доводим до чистого белого
  for (let i = 0; i < N; i++) { const m = Math.min(edit[i * 3], edit[i * 3 + 1], edit[i * 3 + 2]); if (m > 236) { const t = Math.min(1, (m - 236) / 10); for (let k = 0; k < 3; k++) edit[i * 3 + k] += (255 - edit[i * 3 + k]) * t; } }
  const mask = Buffer.alloc(N), out = Buffer.alloc(N * 4);
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = from; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let top = hem[x];
    for (let k = -2; k <= 2; k++) top = Math.max(top, hem[Math.min(W - 1, Math.max(0, x + k))]); // край штанины мягкий: отступ 2 px
    if (y <= top + 1) continue;
    const ink = (d) => Math.min(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]) < 250;
    if (ink(src) || ink(edit)) { mask[i] = 255; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const soft = await sharp(mask, { raw: { width: W, height: H, channels: 1 } }).blur(1.5).linear(2.4, 0).extractChannel(0).raw().toBuffer();
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
    const i = y * W + x;
    let s = i;
    // у самого края штанины в правке ещё видна ткань: берём цвет ноги чуть ниже
    if (soft[i] && cloth(edit, i)) for (let k = 1; k < 22 && y + k < H; k++) if (!cloth(edit, i + k * W)) { s = Math.min(N - W, i + (k + 2) * W); break; }
    for (let k = 0; k < 3; k++) out[i * 4 + k] = edit[s * 3 + k];
    out[i * 4 + 3] = y <= hem[x] ? 0 : soft[i];
  }
  const pad = 6, l = Math.max(0, x0 - pad), t = Math.max(0, y0 - pad), w = Math.min(W, x1 + pad) - l, h = Math.min(H, y1 + pad) - t;
  await sharp(out, { raw: { width: W, height: H, channels: 4 } }).extract({ left: l, top: t, width: w, height: h }).resize(Math.round(w * SCALE))
    .webp({ quality: 84, alphaQuality: 90, effort: 5 }).toFile(`public/looks/acc/${base}_barefoot_skin.webp`);
  acc.frames[base].barefoot = { x: +((X0 + l) / 1800).toFixed(5), y: +((Y0 + t) / 2400).toFixed(5), w: +(w / 1800).toFixed(5), h: +(h / 2400).toFixed(5) };
  console.log("ok", base, w, h);
}
writeFileSync("public/looks/acc.json", JSON.stringify(acc));
