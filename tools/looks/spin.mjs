#!/usr/bin/env node
/**
 * Обзор 360: из видео вращения (генерация, полный оборот) берёт N кадров на один оборот,
 * выравнивает фигуру по общему масштабу (камера неподвижна, поэтому одна рамка на все кадры)
 * и сохраняет кадры базы в assets/looks/spin/<key>/NN.png.
 *   node tools/looks/spin.mjs <video.mp4> <key: f_nocoat|m_coat|...> [N=24]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const [video, key, nArg] = process.argv.slice(2);
const N = Number(nArg || 24);
const tmp = path.join(os.tmpdir(), `spin-${key}`);
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vsync", "0", path.join(tmp, "%04d.png")]);
const files = readdirSync(tmp).filter((f) => f.endsWith(".png")).sort();

const SW = 96, SH = 128;
const small = async (f) => sharp(path.join(tmp, f)).resize(SW, SH, { fit: "fill" }).greyscale().raw().toBuffer();
const s0 = await small(files[0]);
// конец оборота: кадр во второй половине ролика, самый похожий на первый
let best = files.length - 1, bestD = Infinity;
for (let i = Math.floor(files.length * 0.6); i < files.length; i++) {
  const s = await small(files[i]);
  let d = 0;
  for (let k = 0; k < s.length; k++) d += Math.abs(s[k] - s0[k]);
  if (d < bestD) { bestD = d; best = i; }
}
const period = best; // кадр best = снова фронт, берём [0, best)
const pick = Array.from({ length: N }, (_, k) => files[Math.round((k * period) / N)]);

// общая рамка фигуры по всем выбранным кадрам
let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0, W = 0, H = 0;
for (const f of pick) {
  const { data, info } = await sharp(path.join(tmp, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  W = info.width; H = info.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    if (Math.min(data[i], data[i + 1], data[i + 2]) < 225) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
}
// раскладка как у фото образов: фигура 94% высоты 3:4, отступ снизу 2%, по центру
const OW = 900, OH = 1200, FIG = 0.94, BOTTOM = 0.02;
const scale = (OH * FIG) / (y1 - y0 + 1);
const cx = (x0 + x1) / 2;
const out = path.join("assets/looks/spin", key);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const [k, f] of pick.entries()) {
  const rw = Math.round(W * scale), rh = Math.round(H * scale);
  const left = Math.round(OW / 2 - cx * scale), top = Math.round(OH - OH * BOTTOM - (y1 + 1) * scale);
  const img = await sharp(path.join(tmp, f)).resize(rw, rh, { kernel: "lanczos3" }).png().toBuffer();
  // холст больше кадра: обрезаем то, что вышло за пределы
  const ext = { left: Math.max(0, -left), top: Math.max(0, -top) };
  const vis = await sharp(img).extract({ left: ext.left, top: ext.top, width: Math.min(rw - ext.left, OW - Math.max(0, left)), height: Math.min(rh - ext.top, OH - Math.max(0, top)) }).toBuffer();
  const raw = await sharp({ create: { width: OW, height: OH, channels: 3, background: "#ffffff" } })
    .composite([{ input: vis, left: Math.max(0, left), top: Math.max(0, top) }]).removeAlpha().raw().toBuffer();
  for (let i = 0; i < raw.length; i += 3) if (raw[i] > 240 && raw[i + 1] > 240 && raw[i + 2] > 240) raw[i] = raw[i + 1] = raw[i + 2] = 255;
  await sharp(raw, { raw: { width: OW, height: OH, channels: 3 } }).png().toFile(path.join(out, `${String(k).padStart(2, "0")}.png`));
}
console.log(`ok ${key}: ${files.length} frames, period ${period}, ${N} saved, box ${x0},${y0}-${x1},${y1}`);
