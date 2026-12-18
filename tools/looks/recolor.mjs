#!/usr/bin/env node
/**
 * Перекраска базового кадра образа в 6 цветов ткани.
 * База (генерация или съёмка): верх светло-розовый, брюки светло-голубые, фон белый,
 * халат (если есть) белый. Маски строятся по оттенку: розовый -> верх, голубой -> брюки;
 * кожа, волосы, белые халат и сабо не трогаются. Цвет = цвет ткани x яркость складок.
 *
 *   node tools/looks/recolor.mjs <base.jpg> <outDir> <prefix> [--masks]
 *   prefix: f_front | m_back | ...; в конце имени: _coat или _nocoat по флагу --coat
 *   -> <outDir>/<prefix>_{navy|blue|emerald|white|lightblue|pink}_{coat|nocoat}.jpg
 *   --mix: верх и брюки разных цветов -> <prefix>_<верх>_{coat|nocoat}_pants-<брюки>.jpg (30 сочетаний)
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const args = process.argv.slice(2);
const [src, outDir, prefix] = args.filter((a) => !a.startsWith("--"));
const coat = args.includes("--coat");
const debug = args.includes("--masks");
const mix = args.includes("--mix");
// HEX как в src/catalog/data.ts
const COLORS = { navy: "#1F2B5F", blue: "#2738A2", emerald: "#244F56", white: "#F4F4F2", lightblue: "#81A1D2", pink: "#E5B2BB" };

const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const N = W * H;
const hue = new Float32Array(N), sat = new Float32Array(N), val = new Float32Array(N), lum = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue[i] = (h * 60 + 360) % 360; sat[i] = mx > 0 ? d / mx : 0; val[i] = mx; lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// ткань 300-360°, кожа рук и пальцев 0-10°: тёплые оттенки не берём, иначе пальцы перекрашиваются вместе с карманом
const isPink = (i) => hue[i] >= 300 && sat[i] > 0.07 && val[i] > 0.2;
const isBlue = (i) => hue[i] >= 180 && hue[i] < 250 && sat[i] > 0.07 && val[i] > 0.15;

function build(test) {
  const m = new Uint8Array(N);
  for (let i = 0; i < N; i++) m[i] = test(i) ? 1 : 0;
  return m;
}
let top = build(isPink), bottom = build(isBlue);
// базы, снятые в одноцветном розовом костюме: верх и брюки делятся по нижнему краю резинки верха (y в px исходника)
const SPLIT = { f_front_nocoat: 1136, f_back_nocoat: 1183 };
const split = SPLIT[path.basename(src).replace(/\.[^.]+$/, "")];
// губы и румянец лица тоже розовые: верх начинается с первой «широкой» строки (плечи / вырез)
const rows = (m) => { const c = new Int32Array(H); for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) s += m[y * W + x]; c[y] = s; } return c; };
const firstWide = (c, frac) => { for (let y = 0; y < H; y++) if (c[y] > W * frac) return y; return 0; };
const neck = Math.max(0, firstWide(rows(top), coat ? 0.02 : 0.06) - Math.round(H * 0.01));
for (let i = 0; i < neck * W; i++) top[i] = 0;

// чистка: убираем островки меньше minArea (шум на коже, бликах)
function clean(m, minArea) {
  const seen = new Uint8Array(N), out = new Uint8Array(N), stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (!m[s] || seen[s]) continue;
    let sp = 0, n = 0; stack[sp++] = s; seen[s] = 1; const comp = [];
    while (sp) {
      const i = stack[--sp]; comp.push(i); n++;
      const x = i % W, y = (i / W) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
      }
    }
    if (n >= minArea) for (const i of comp) out[i] = 1;
  }
  return out;
}
const minArea = Math.round(N * 0.0004);
if (split) for (let i = split * W; i < N; i++) if (top[i]) { bottom[i] = 1; top[i] = 0; }
top = clean(top, minArea); bottom = clean(bottom, minArea);

// закрытие дыр (швы, тени, ручка в кармане): дилатация, затем эрозия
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
const R = Math.max(2, Math.round(W / 400));
const close = (m) => morph(morph(m, R, true), R, false);
top = close(top); bottom = close(bottom);

// мягкая альфа: ядро = 1, кайма 2R по насыщенности (полупрозрачные края ткани на белом)
function alpha(core, hueTest) {
  const ring = morph(core, R * 2, true), a = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (core[i] && hueTest(i)) a[i] = 1;
    else if (core[i]) a[i] = Math.min(1, sat[i] / 0.05) * (val[i] < 0.12 ? 0.6 : 1); // тени складок, швы
    else if (ring[i] && hueTest(i)) a[i] = Math.min(1, sat[i] / 0.12);
  }
  return a;
}
const aTop = alpha(top, isPink), aBot = alpha(bottom, split ? isPink : isBlue);
// одноцветная база: мягкая кайма каждой части не заходит за линию раздела
if (split) for (let i = 0; i < N; i++) { if (i >= split * W) aTop[i] = 0; else aBot[i] = 0; }

function refLum(m) { const v = []; for (let i = 0; i < N; i += 7) if (m[i]) v.push(lum[i]); v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.92)] || 1; }
const refT = refLum(top), refB = refLum(bottom);

const WHITE_LIFT = Number(process.env.WHITE_LIFT ?? 0.12), WHITE_GAMMA = Number(process.env.WHITE_GAMMA ?? 1);
const WARM = [1, 0.997, 0.99];

mkdirSync(outDir, { recursive: true });
const suffix = coat ? "coat" : "nocoat";
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
// белый: ткань чуть ниже 255 (иначе блики выгорают), складки сжаты к светлому (иначе серая ткань),
// тени чуть тёплые, как у хлопка в студийном свете
const toneOf = (white) => (white ? (s) => Math.min(1.035, WHITE_LIFT + (1 - WHITE_LIFT) * Math.pow(s, WHITE_GAMMA)) : (s) => Math.min(1.08, s));
/** Верх цвета topName, брюки цвета botName (в обычном режиме одинаковые). */
function render(topName, botName) {
  const cT = rgb(COLORS[topName]), cB = rgb(COLORS[botName]);
  const wT = topName === "white", wB = botName === "white";
  const tT = toneOf(wT), tB = toneOf(wB);
  const out = Buffer.from(data);
  for (let i = 0; i < N; i++) {
    const at = aTop[i], ab = aBot[i];
    if (!at && !ab) continue;
    const isTop = at >= ab, a = Math.max(at, ab);
    const c = isTop ? cT : cB, white = isTop ? wT : wB;
    const sh = (isTop ? tT : tB)(lum[i] / (isTop ? refT : refB));
    for (let k = 0; k < 3; k++) {
      const v = Math.min(255, c[k] * sh * (white ? WARM[k] : 1));
      out[i * 3 + k] = Math.round(data[i * 3 + k] * (1 - a) + v * a);
    }
  }
  return out;
}
const save = async (buf, name) => {
  const file = path.join(outDir, name);
  await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 92, mozjpeg: true }).toFile(file);
  console.log("ok", file);
};
for (const top of Object.keys(COLORS)) {
  // --mix: все сочетания верх x брюки разных цветов -> <prefix>_<верх>_<coat>_pants-<брюки>.jpg
  if (mix) { for (const bot of Object.keys(COLORS)) if (bot !== top) await save(render(top, bot), `${prefix}_${top}_${suffix}_pants-${bot}.jpg`); }
  else await save(render(top, top), `${prefix}_${top}_${suffix}.jpg`);
}
if (debug) {
  const m = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) { m[i * 3] = Math.round(aTop[i] * 255); m[i * 3 + 2] = Math.round(aBot[i] * 255); m[i * 3 + 1] = 0; }
  await sharp(m, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(outDir, `${prefix}_${suffix}_masks.png`));
}
