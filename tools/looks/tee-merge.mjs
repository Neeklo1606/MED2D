#!/usr/bin/env node
/**
 * Склейка правки «футболка вместо верха» с базовым кадром.
 *
 * Генератор (Nano Banana 2) возвращает весь кадр заново: лицо, руки и ноги могут сместиться на 1–3 px
 * и чуть поменять тон. Чтобы смена «костюм -> футболка» в примерочной не дёргала модель, из правки берём
 * только область футболки и старого верха, остальное остаётся пикселями базы.
 *
 *   node tools/looks/tee-merge.mjs <edit.png> <base.jpg> <out.png>
 *   область = (мятное в правке) ∪ (розовый верх базы выше низа футболки), расширено на 1,5% и растушёвано.
 *   -> out.png 1800x2400, дальше tools/looks/tee.mjs
 */
import sharp from "sharp";

const [edit, base, out] = process.argv.slice(2);
if (!edit || !base || !out) { console.error("usage: tee-merge.mjs <edit.png> <base.jpg> <out.png>"); process.exit(1); }
const W = 1800, H = 2400, N = W * H;
const e = await sharp(edit).removeAlpha().resize(W, H, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer();
const b = await sharp(base).removeAlpha().resize(W, H, { fit: "fill" }).raw().toBuffer();

function hsv(buf, i) {
  const r = buf[i * 3] / 255, g = buf[i * 3 + 1] / 255, bl = buf[i * 3 + 2] / 255;
  const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx > 0 ? d / mx : 0, mx];
}
const m = new Uint8Array(N);
let teeBottom = 0;
for (let i = 0; i < N; i++) {
  const [h, s, v] = hsv(e, i);
  if (h >= 135 && h <= 185 && s > 0.12 && v > 0.12) { m[i] = 1; teeBottom = Math.max(teeBottom, (i / W) | 0); }
}
// старый розовый верх базы: только выше низа футболки (у Ж брюки тоже розовые)
const limit = Math.min(H, teeBottom + Math.round(H * 0.01));
for (let i = 0; i < limit * W; i++) {
  const [h, s, v] = hsv(b, i);
  if (h >= 300 && s > 0.07 && v > 0.2) m[i] = 1;
}
// губы и румянец: верх начинается не выше первой «широкой» строки маски
let top = 0;
for (let y = 0; y < H; y++) { let c = 0; for (let x = 0; x < W; x++) c += m[y * W + x]; if (c > W * 0.05) { top = Math.max(0, y - Math.round(H * 0.01)); break; } }
for (let i = 0; i < top * W; i++) m[i] = 0;

// расширение и растушёвка: маска -> blur -> порог мягкий
const R = Math.round(H * 0.015);
const mask = await sharp(Buffer.from(m.map((v) => v * 255)), { raw: { width: W, height: H, channels: 1 } })
  .blur(R).linear(6, 0).blur(R / 3).extractChannel(0).raw().toBuffer();
if (mask.length !== N) throw new Error(`mask ${mask.length} != ${N}`);
const outBuf = Buffer.alloc(N * 3);
for (let i = 0; i < N; i++) {
  const a = mask[i] / 255;
  for (let k = 0; k < 3; k++) outBuf[i * 3 + k] = Math.round(b[i * 3 + k] * (1 - a) + e[i * 3 + k] * a);
}
await sharp(outBuf, { raw: { width: W, height: H, channels: 3 } }).png().toFile(out);
console.log("ok", out, "низ футболки", teeBottom, "верх области", top);
