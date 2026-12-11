#!/usr/bin/env node
/**
 * Маска областей для правки базового кадра (аксессуары): голова (шапочка/докерка), шея и грудь (шнурок),
 * правая рука и место под сумку (шопер), стопы (сабо). Белое = можно менять, чёрное = не трогать.
 *   node tools/looks/acc-mask.mjs <base.jpg> <out.png> <front|back> [head|all]
 */
import sharp from "sharp";

const [src, out, view, what = "all"] = process.argv.slice(2);
const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const ink = (x, y) => { const i = (y * W + x) * 3; return Math.min(data[i], data[i + 1], data[i + 2]) < 232; };
let y0 = H, y1 = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x += 2) if (ink(x, y)) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
const FH = y1 - y0;
const span = (y) => { let a = W, b = 0; for (let x = 0; x < W; x++) if (ink(x, y)) { if (x < a) a = x; if (x > b) b = x; } return [a, b]; };
// голова: ширина по строкам верхних 9% фигуры
let hx0 = W, hx1 = 0;
for (let y = y0; y < y0 + FH * 0.09; y++) { const [a, b] = span(y); if (a < hx0) hx0 = a; if (b > hx1) hx1 = b; }
const hw = hx1 - hx0;
const rects = [];
const add = (x0, ya, x1, yb) => rects.push({ x0: Math.max(0, Math.round(x0)), y0: Math.max(0, Math.round(ya)), x1: Math.min(W, Math.round(x1)), y1: Math.min(H, Math.round(yb)) });
add(hx0 - hw * 0.35, Math.max(0, y0 - FH * 0.05), hx1 + hw * 0.35, y0 + FH * 0.075);
if (what === "all") {
  // шея и грудь
  const [sa, sb] = span(Math.round(y0 + FH * 0.2));
  const cx = (sa + sb) / 2, sw = sb - sa;
  add(cx - sw * 0.3, y0 + FH * 0.1, cx + sw * 0.3, y0 + FH * 0.42);
  // правая рука модели: спереди слева на кадре, сзади справа
  const [ha, hb] = span(Math.round(y0 + FH * 0.5));
  const hx = view === "front" ? ha : hb, dir = view === "front" ? -1 : 1;
  const bx0 = hx + dir * FH * 0.2, bx1 = hx - dir * FH * 0.06;
  add(Math.min(bx0, bx1), y0 + FH * 0.42, Math.max(bx0, bx1), y0 + FH * 0.8);
  // стопы
  const [fa, fb] = span(Math.round(y1 - FH * 0.015));
  add(fa - FH * 0.03, y1 - FH * 0.06, fb + FH * 0.03, Math.min(H, y1 + FH * 0.01));
}
const m = Buffer.alloc(W * H, 0);
for (const r of rects) for (let y = r.y0; y < r.y1; y++) m.fill(255, y * W + r.x0, y * W + r.x1);
await sharp(m, { raw: { width: W, height: H, channels: 1 } }).png().toFile(out);
console.log(JSON.stringify({ out, y0, y1, rects }));
