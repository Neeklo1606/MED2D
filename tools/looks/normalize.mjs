#!/usr/bin/env node
/**
 * Приводит сгенерированный кадр к единой раскладке: фигура по рамке не-белых пикселей,
 * высота фигуры 94% холста 1800x2400, по центру, отступ снизу 2%. Так все кадры совпадают по масштабу
 * и положению, и при смене цвета / вида / халата модель не прыгает.
 *   node tools/looks/normalize.mjs <in.png|jpg> <out.jpg>
 */
import sharp from "sharp";

const [src, out] = process.argv.slice(2);
const W = 1800, H = 2400, FIG = 0.94, BOTTOM = 0.02;
// белый фон -> строго белый (генераторы дают 250-254), чтобы multiply на сайте не давал рамку
const img = sharp(src).flatten({ background: "#fff" }).removeAlpha();
const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = info;
let x0 = w, x1 = 0, y0 = h, y1 = 0;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  const i = (y * w + x) * 3;
  if (Math.min(data[i], data[i + 1], data[i + 2]) < 232) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
}
const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
const th = Math.round(H * FIG), tw = Math.round((bw * th) / bh);
const fig = await sharp(src).flatten({ background: "#fff" }).removeAlpha()
  .extract({ left: x0, top: y0, width: bw, height: bh })
  .resize(tw, th, { kernel: "lanczos3" })
  .png().toBuffer();
const placed = await sharp({ create: { width: W, height: H, channels: 3, background: "#ffffff" } })
  .composite([{ input: fig, left: Math.round((W - tw) / 2), top: H - th - Math.round(H * BOTTOM) }])
  .removeAlpha().raw().toBuffer();
// мягко выбеливаем фон: пиксели светлее 244 по всем каналам -> 255
for (let i = 0; i < placed.length; i += 3) if (placed[i] > 243 && placed[i + 1] > 243 && placed[i + 2] > 243) placed[i] = placed[i + 1] = placed[i + 2] = 255;
await sharp(placed, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 93, mozjpeg: true }).toFile(out);
console.log(`ok ${out} figure ${bw}x${bh} -> ${tw}x${th}`);
