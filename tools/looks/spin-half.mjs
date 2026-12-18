#!/usr/bin/env node
/**
 * Обзор 360 из видео, где модель поворачивается спереди назад (полоборота).
 *
 * Генераторы видео плохо держат полный оборот: во второй половине модель «перескакивает»,
 * появляются полупрозрачные двойники. Поэтому берём только чистую половину (фронт -> спина),
 * а вторую половину оборота собираем из зеркальных кадров первой: костюм симметричный,
 * у модели пучок по центру. Кадр спины ищется автоматически: самый симметричный кадр
 * в середине ролика.
 *
 *   node tools/looks/spin-half.mjs <video.mp4> <out-dir> [N=72] [back-frame]
 *
 * Пишет <out-dir>/NN.png, 900x1200, фигура 94% высоты, отступ снизу 2% (как у фото образов).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const [video, outDir, nArg, backArg] = process.argv.slice(2);
if (!video || !outDir) {
  console.error("usage: spin-half.mjs <video.mp4> <out-dir> [N=72] [back-frame]");
  process.exit(1);
}
const N = Number(nArg || 72);
if (N % 2) throw new Error("N must be even");
const tmp = path.join(os.tmpdir(), `spinhalf-${path.basename(outDir)}`);
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vsync", "0", path.join(tmp, "%04d.png")]);
const files = readdirSync(tmp).filter((f) => f.endsWith(".png")).sort();
const file = (i) => path.join(tmp, files[i]);

// 1) кадр спины: максимальная симметрия слева-направо в средней части первой половины ролика
const SW = 96, SH = 128;
const asym = async (i) => {
  const s = await sharp(file(i)).resize(SW, SH, { fit: "fill" }).greyscale().raw().toBuffer();
  let d = 0;
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW / 2; x++) d += Math.abs(s[y * SW + x] - s[y * SW + SW - 1 - x]);
  return d;
};
// back-frame: номер кадра «спиной» или «начало:спина», проверенные глазами
let [start, back] = String(backArg || "").includes(":") ? backArg.split(":").map(Number) : [0, Number(backArg || 0)];
// начало поворота: генератор часто стоит в первых кадрах; считаем от последнего кадра, ещё похожего на первый
const small0 = async (i) => sharp(file(i)).resize(SW, SH, { fit: "fill" }).greyscale().raw().toBuffer();
const dist = (a, b) => { let d = 0; for (let k = 0; k < a.length; k++) d += Math.abs(a[k] - b[k]); return d; };
if (!back && process.env.SPIN_END_IS_BACK !== "0") {
  // видео с последним кадром «спиной» (start + end кадры): спина = первый кадр, почти совпадающий с последним
  const last = files.length - 1;
  const F = await small0(0), L = await small0(last);
  const D = dist(F, L);
  const near = 0.12;
  for (let i = last; i > 0; i--) { if (dist(await small0(i), L) > near * D) { back = Math.min(last, i + 1); break; } }
  for (let i = 0; i < back; i++) { if (dist(await small0(i), F) > near * D) { start = Math.max(0, i - 1); break; } }
}
if (!back) {
  // первый кадр, почти такой же симметричный, как лучший: после спины генератор может «перескочить»
  const from = Math.floor(files.length * 0.2), to = Math.floor(files.length * 0.97);
  const d = [];
  for (let i = from; i < to; i++) d.push(await asym(i));
  const min = Math.min(...d);
  let k = d.findIndex((v) => v <= min * 1.15);
  while (k + 1 < d.length && d[k + 1] < d[k]) k++; // дойти до дна этой ямы
  back = from + k;
}

// 2) общая рамка фигуры по половине оборота (камера неподвижна)
let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0, W = 0, H = 0;
for (let i = 0; i <= back; i += 2) {
  const { data, info } = await sharp(file(i)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  W = info.width; H = info.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 3;
    if (Math.min(data[k], data[k + 1], data[k + 2]) < 225) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
}
const OW = 900, OH = 1200, FIG = 0.94, BOTTOM = 0.02;
const scale = (OH * FIG) / (y1 - y0 + 1);
const cx = (x0 + x1) / 2;
const rw = Math.round(W * scale), rh = Math.round(H * scale);
const left = Math.round(OW / 2 - cx * scale), top = Math.round(OH - OH * BOTTOM - (y1 + 1) * scale);

async function place(i, flip) {
  let img = sharp(file(i)).resize(rw, rh, { kernel: "lanczos3" });
  if (flip) img = img.flop();
  const buf = await img.png().toBuffer();
  // при зеркалировании фигура остаётся по центру: центр рамки переносим зеркально
  const l = flip ? Math.round(OW / 2 - (W - cx) * scale) : left;
  const ex = { left: Math.max(0, -l), top: Math.max(0, -top) };
  const vis = await sharp(buf).extract({ left: ex.left, top: ex.top, width: Math.min(rw - ex.left, OW - Math.max(0, l)), height: Math.min(rh - ex.top, OH - Math.max(0, top)) }).toBuffer();
  const raw = await sharp({ create: { width: OW, height: OH, channels: 3, background: "#ffffff" } })
    .composite([{ input: vis, left: Math.max(0, l), top: Math.max(0, top) }]).removeAlpha().raw().toBuffer();
  // фон видео почти белый с шумом сжатия: доводим до чистого белого
  for (let k = 0; k < raw.length; k += 3) if (raw[k] > 240 && raw[k + 1] > 240 && raw[k + 2] > 240) raw[k] = raw[k + 1] = raw[k + 2] = 255;
  return sharp(raw, { raw: { width: OW, height: OH, channels: 3 } });
}

// 3) поворот берём только между кадрами, где модель уже начала поворачиваться и где она уже стоит спиной
// (пробовали угол по разнице кадров и по сходству с «лицом»/«спиной»: на белом костюме врёт сильнее, чем время)
const frameAt = (t) => Math.round(start + t * (back - start));

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const half = N / 2;
for (let k = 0; k < N; k++) {
  // угол k*360/N: до 180 — кадр ролика, после — зеркало кадра (360 - угол)
  const a = k <= half ? k : N - k;
  const src = frameAt(a / half);
  const img = await place(src, k > half);
  await img.png().toFile(path.join(outDir, `${String(k).padStart(2, "0")}.png`));
}
rmSync(tmp, { recursive: true, force: true });
console.log(`ok ${outDir}: ${files.length} video frames, turn ${start}..${back}, ${N} frames, box ${x0},${y0}-${x1},${y1}`);
