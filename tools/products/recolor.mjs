#!/usr/bin/env node
/**
 * Фото товара во всех цветах из одной базовой предметки.
 * База: вещь светло-розовая (#E5B2BB) на белом фоне. Маска по оттенку розового,
 * цвет = цвет ткани x яркость складок; фурнитура, тени и фон не трогаются.
 * Вещь обрезается по контуру и вписывается в квадрат с полями.
 *
 *   node tools/products/recolor.mjs <base.png> <outDir> <view> <color,color,...> [--size=1600] [--keep]
 *   --keep: без перекраски (вещь уже в своём цвете), только кадрирование
 *   --grey-bg: белая вещь на светло-сером тёплом фоне (халат): фон заливкой от краёв доводится до белого,
 *              ткань не меняется (по яркости фон и ткань почти равны, различаются оттенком)
 *   -> <outDir>/<view>-<color>.webp и <view>-<color>-sm.webp (600 px)
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const args = process.argv.slice(2);
const [src, outDir, view, colorList] = args.filter((a) => !a.startsWith("--"));
const SIZE = Number(args.find((a) => a.startsWith("--size="))?.slice(7) ?? 1600);
const keep = args.includes("--keep"), greyBg = args.includes("--grey-bg");
// HEX как в src/catalog/data.ts
const HEX = {
  white: "#F4F4F2", lightblue: "#81A1D2", navy: "#1F2B5F", emerald: "#244F56", darkgreen: "#28382E",
  blue: "#2738A2", pink: "#E5B2BB", grey: "#9A9DA3", black: "#2A2A2D", silver: "#C9CCD1",
};
const colors = colorList.split(",");

// 1. кадрирование: рамка по не-белым пикселям -> квадрат SIZE, вещь 84% стороны
const meta = await sharp(src).metadata();
/** Фон тёплый (красный >= синего), белая ткань холодная: заливка от краёв, мягкий край. */
async function whiten() {
  const { data: d, info: { width: w, height: h } } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(src).removeAlpha().blur(1.2).raw().toBuffer(), n = w * h;
  const level = [0, 1, 2].map((k) => { const v = []; for (let x = 0; x < w; x += 7) v.push(d[(10 * w + x) * 3 + k]); return v.sort((p, q) => p - q)[v.length >> 1]; });
  const bg = new Uint8Array(n), st = [];
  const push = (i) => { if (!bg[i] && b[i * 3 + 2] - b[i * 3] <= 0.5 && b[i * 3] > 120) { bg[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push(n - 1 - x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) { const i = st.pop(), x = i % w; if (x) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < n - w) push(i + w); }
  const a = await sharp(Buffer.from(bg.map((v) => v * 255)), { raw: { width: w, height: h, channels: 1 } }).blur(0.9).extractChannel(0).raw().toBuffer();
  // после деления на уровень фона остаётся шум 250-255: у фона (не у тени) доводим до чистого белого
  const up = (v, k) => { const t = Math.min(255, (v * 255) / (level[k] - 1)); return t > 246 ? 255 : t; };
  for (let i = 0; i < n; i++) if (a[i]) for (let k = 0; k < 3; k++) d[i * 3 + k] = Math.round(d[i * 3 + k] * (1 - a[i] / 255) + up(d[i * 3 + k], k) * (a[i] / 255));
  return sharp(d, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
const input = greyBg ? await whiten() : src;
const { data: g } = await sharp(input).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
let x0 = meta.width, y0 = meta.height, x1 = 0, y1 = 0;
for (let y = 0; y < meta.height; y++) for (let x = 0; x < meta.width; x++) {
  if (g[y * meta.width + x] < (greyBg ? 248 : 236)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
}
const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
const fit = Math.round(SIZE * 0.84);
const scale = fit / Math.max(bw, bh);
const rw = Math.round(bw * scale), rh = Math.round(bh * scale);
const piece = await sharp(input).removeAlpha().extract({ left: x0, top: y0, width: bw, height: bh }).resize(rw, rh).toBuffer();
const { data, info } = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: "#ffffff" } })
  .composite([{ input: piece, left: Math.round((SIZE - rw) / 2), top: Math.round((SIZE - rh) / 2) }])
  .removeAlpha().raw().toBuffer({ resolveWithObject: true });
if (info.channels !== 3) throw new Error(`channels ${info.channels}`);
const W = info.width, H = info.height, N = W * H;

// фон к чистому белому (генератор даёт 248-254)
if (!greyBg) for (let i = 0; i < N; i++) {
  const r = data[i * 3], gg = data[i * 3 + 1], b = data[i * 3 + 2];
  if (r > 244 && gg > 244 && b > 244) data[i * 3] = data[i * 3 + 1] = data[i * 3 + 2] = 255;
}

const hue = new Float32Array(N), sat = new Float32Array(N), val = new Float32Array(N), lum = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const r = data[i * 3] / 255, gg = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255;
  const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
  hue[i] = (h * 60 + 360) % 360; sat[i] = mx > 0 ? d / mx : 0; val[i] = mx; lum[i] = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
}
const isPink = (i) => (hue[i] >= 300 || hue[i] < 15) && sat[i] > 0.07 && val[i] > 0.18;

function morph(m, r, dilate) {
  const tmp = new Uint8Array(N), out = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = dilate ? 0 : 1;
    for (let k = -r; k <= r; k++) { const xx = x + k; const p = xx >= 0 && xx < W ? m[y * W + xx] : 0; if (dilate ? p : !p) { v = dilate ? 1 : 0; break; } }
    tmp[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = dilate ? 0 : 1;
    for (let k = -r; k <= r; k++) { const yy = y + k; const p = yy >= 0 && yy < H ? tmp[yy * W + x] : 0; if (dilate ? p : !p) { v = dilate ? 1 : 0; break; } }
    out[y * W + x] = v;
  }
  return out;
}

let alpha = null, ref = 1;
if (!keep) {
  let core = new Uint8Array(N);
  for (let i = 0; i < N; i++) core[i] = isPink(i) ? 1 : 0;
  const R = Math.max(2, Math.round(W / 400));
  core = morph(morph(core, R, true), R, false);
  const ring = morph(core, R * 2, true);
  alpha = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (core[i] && isPink(i)) alpha[i] = 1;
    else if (core[i]) alpha[i] = Math.min(1, sat[i] / 0.05) * (val[i] < 0.12 ? 0.6 : 1);
    else if (ring[i] && isPink(i)) alpha[i] = Math.min(1, sat[i] / 0.12);
  }
  const v = [];
  for (let i = 0; i < N; i += 5) if (alpha[i] === 1) v.push(lum[i]);
  v.sort((a, b) => a - b);
  ref = v[Math.floor(v.length * 0.9)] || 1;
}

mkdirSync(outDir, { recursive: true });
for (const name of colors) {
  const out = Buffer.from(data);
  if (!keep) {
    const c = [1, 3, 5].map((k) => parseInt(HEX[name].slice(k, k + 2), 16));
    // светлые цвета: больше контраста складок, тёмные: мягче, чтобы не проваливались в чёрное
    const light = (c[0] + c[1] + c[2]) / 3 > 200;
    for (let i = 0; i < N; i++) {
      const a = alpha[i];
      if (!a) continue;
      let sh = lum[i] / ref;
      sh = light ? Math.min(1.02, 0.25 + 0.75 * sh) : Math.min(1.12, sh);
      for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.round(data[i * 3 + k] * (1 - a) + Math.min(255, c[k] * sh) * a);
    }
  }
  const img = sharp(out, { raw: { width: W, height: H, channels: 3 } });
  await img.clone().webp({ quality: 84 }).toFile(path.join(outDir, `${view}-${name}.webp`));
  await img.clone().resize(600, 600).webp({ quality: 80 }).toFile(path.join(outDir, `${view}-${name}-sm.webp`));
  console.log("ok", path.join(outDir, `${view}-${name}.webp`));
}
