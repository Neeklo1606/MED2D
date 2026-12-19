#!/usr/bin/env node
/**
 * Первый экран: убирает моргание модели в конце ролика (прокрутка может остановиться на закрытых глазах).
 *
 * Область глаз на кадрах моргания берётся из соседних кадров того же ролика с открытыми глазами: камера едет
 * на модель, поэтому сдвиг и масштаб подбираются по лбу, бровям и носу, а край маски растушёван.
 *
 *   node tools/hero/unblink.mjs <папка с кадрами ролика %04d.png 1920x1080, с единицы>
 *   кадры меняются на месте. Обычно вызывается из build.mjs (--unblink).
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const W = 1920, H = 1080;

/** Выборка с билинейной интерполяцией. */
const at = (img, x, y, k) => {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const p = (a, b) => img[(Math.min(H - 1, Math.max(0, b)) * W + Math.min(W - 1, Math.max(0, a))) * 3 + k];
  return (p(x0, y0) * (1 - fx) + p(x0 + 1, y0) * fx) * (1 - fy) + (p(x0, y0 + 1) * (1 - fx) + p(x0 + 1, y0 + 1) * fx) * fy;
};

/**
 * @param {string} dir кадры
 * @param {(i: number) => string} name имя файла кадра
 * @param {{ from: number, to: number, before: number, after: number, eyes: [number, number, number, number][], face: [number, number, number, number] }} o
 *   from..to моргание; before/after кадры с открытыми глазами; eyes и face в px кадра before:
 *   эллипсы глаз (cx, cy, rx, ry) и прямоугольник лица для подгонки (x0, y0, x1, y1)
 */
export async function unblink(dir, name, o) {
  const load = (i) => sharp(path.join(dir, name(i))).removeAlpha().raw().toBuffer();
  const A = await load(o.before), B = await load(o.after);
  const [X0, Y0, X1, Y1] = o.face;
  const inEye = (x, y, g = 1) => o.eyes.some(([cx, cy, rx, ry]) => ((x - cx) / (rx * g)) ** 2 + ((y - cy) / (ry * g)) ** 2 < 1);
  const pts = [];
  for (let y = Y0; y < Y1; y += 2) for (let x = X0; x < X1; x += 2) if (!inEye(x, y, 1.1)) pts.push([x, y]);
  const cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
  /** Точка кадра before -> точка кадра img: p = [dx, dy, масштаб, поворот]. */
  const map = (p, x, y) => { const c = p[2] * Math.cos(p[3]), s = p[2] * Math.sin(p[3]), u = x - cx, v = y - cy; return [cx + p[0] + c * u - s * v, cy + p[1] + s * u + c * v]; };
  const fit = (img, p0) => {
    const err = (p) => { let e = 0; for (const [x, y] of pts) { const [u, v] = map(p, x, y); e += Math.abs(at(A, x, y, 1) - at(img, u, v, 1)); } return e / pts.length; };
    let p = [...p0], e = err(p);
    for (let st = [4, 4, 0.01, 0.01], r = 0; r < 9; st = st.map((v) => v / 2), r++) for (let moved = true; moved;) {
      moved = false;
      for (let k = 0; k < 4; k++) for (const d of [-1, 1]) { const q = [...p]; q[k] += d * st[k]; const f = err(q); if (f < e - 1e-4) { p = q; e = f; moved = true; } }
    }
    return { p, e };
  };
  // параметры кадра after ищем по цепочке: соседние кадры отличаются мало
  const fits = {}; let p = [0, 0, 1, 0];
  for (let i = o.from; i <= o.after; i++) { const f = fit(i === o.after ? B : await load(i), p); fits[i] = f; p = f.p; }
  const pB = fits[o.after].p;
  for (let i = o.from; i <= o.to; i++) {
    const img = await load(i), out = Buffer.from(img), { p: q, e } = fits[i];
    const w = (i - o.before) / (o.after - o.before); // плавный переход от «до» к «после»
    const c = q[2] * Math.cos(q[3]), s = q[2] * Math.sin(q[3]), det = c * c + s * s;
    // общий тон кожи вокруг глаз: подсветка кадра и источника может отличаться на единицы
    const src = (x, y, k) => { const [u, v] = map(pB, x, y); return at(A, x, y, k) * (1 - w) + at(B, u, v, k) * w; };
    const gain = [0, 1, 2].map((k) => { let a = 0, b = 0; for (const [x, y] of pts) if (inEye(x, y, 1.6)) { const [u, v] = map(q, x, y); a += at(img, u, v, k); b += src(x, y, k); } return a / b; });
    for (let y = Math.floor(Y0 + q[1] - 60); y < Y1 + q[1] + 60; y++) for (let x = Math.floor(X0 + q[0] - 60); x < X1 + q[0] + 60; x++) {
      const u = x - cx - q[0], v = y - cy - q[1], ax = cx + (c * u + s * v) / det, ay = cy + (-s * u + c * v) / det;
      let m = 0;
      for (const [ex, ey, rx, ry] of o.eyes) { const r = Math.hypot((ax - ex) / rx, (ay - ey) / ry); const t = Math.min(1, Math.max(0, (1 - r) / 0.4)); m = Math.max(m, t * t * (3 - 2 * t)); }
      if (!m) continue;
      for (let k = 0; k < 3; k++) { const j = (y * W + x) * 3 + k; out[j] = Math.round(img[j] * (1 - m) + Math.min(255, src(ax, ay, k) * gain[k]) * m); }
    }
    await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 3 }).toFile(path.join(dir, name(i)));
    console.log(`моргание: кадр ${i}, сдвиг ${q[0].toFixed(1)},${q[1].toFixed(1)}, масштаб ${q[2].toFixed(3)}, ошибка ${e.toFixed(2)}`);
  }
}

/** Ролик assets/hero/hero-v3.mp4: моргание в кадрах 114–127 (с нуля). */
export const HERO_V3 = { from: 114, to: 127, before: 113, after: 130, eyes: [[1022, 235, 27, 19], [1103, 225, 31, 22], [1007, 243, 22, 17]], face: [1004, 150, 1145, 285] };
if (process.argv[1]?.endsWith("unblink.mjs")) {
  const dir = process.argv[2];
  if (!dir || !readdirSync(dir).length) { console.error("usage: unblink.mjs <папка кадров>"); process.exit(2); }
  await unblink(dir, (i) => `v${String(i).padStart(4, "0")}.png`, HERO_V3);
}
