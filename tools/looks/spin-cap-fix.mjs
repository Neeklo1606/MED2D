#!/usr/bin/env node
/**
 * Шапочка в обзоре 360 с халатом. Ролик f_coat_pink_cap снят без конечного кадра, и генератор придумал сзади
 * серую сетку. У товара шапочка сплошная: это место становится той же тканью,
 * складки берутся из самого кадра (мелкие перепады яркости), цвет из соседней ткани.
 *
 *   node tools/looks/spin-cap-fix.mjs f_coat_pink_cap   правит assets/looks/spin72/<ключ>/NN.png
 *   Запускать один раз после spin-half.mjs, до spin-tint.mjs.
 */
import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const W = 900, TOP = 190; // голова с шапочкой: верхние 190 px кадра 900x1200
const N = W * TOP;

async function blur(f, sigma) {
  const b = await sharp(Buffer.from(Uint8Array.from(f, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255))), { raw: { width: W, height: TOP, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
  return Float32Array.from(b, (v) => v / 255);
}
/** Круглая морфология: grow — расширить, иначе сузить. */
function disc(m, r, grow) {
  const out = new Uint8Array(N), off = [];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) off.push([x, y]);
  for (let y = 0; y < TOP; y++) for (let x = 0; x < W; x++) {
    let v = grow ? 0 : 1;
    for (const [dx, dy] of off) { const a = x + dx, b = y + dy; const p = a >= 0 && a < W && b >= 0 && b < TOP ? m[b * W + a] : 0; if (grow ? p : !p) { v = grow ? 1 : 0; break; } }
    out[y * W + x] = v;
  }
  return out;
}

for (const key of process.argv.slice(2)) {
  const dir = path.join("assets/looks/spin72", key);
  for (const f of readdirSync(dir).filter((x) => /^\d+\.png$/.test(x)).sort()) {
    const { data, info } = await sharp(path.join(dir, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const lum = new Float32Array(N), pink = new Uint8Array(N), mesh = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      let h = 0;
      if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
      const s = mx > 0 ? d / mx : 0;
      lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      pink[i] = h >= 300 && s > 0.07 && mx > 0.2 ? 1 : 0;
      mesh[i] = s < 0.1 && mx < 0.95 && mx > 0.2 ? 1 : 0;
    }
    // просветы внутри ткани закрывает замыкание; сетка доходит до края головы, её берём по серому цвету рядом с тканью
    const closed = disc(disc(pink, 15, true), 15, false), near = disc(pink, 3, true);
    // сетка растекается от ткани по серым точкам, как бы далеко она ни уходила (выше воротника халата)
    const queue = []; for (let i = 0; i < N; i++) if (near[i]) queue.push(i);
    while (queue.length) { const i = queue.pop(); for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * 120 && mesh[j] && !near[j]) { near[j] = 1; queue.push(j); } }
    const fix = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (!pink[i] && (closed[i] || (mesh[i] && near[i] && i / W < 120))) fix[i] = 1;
    const area = disc(disc(fix, 2, true), 1, false); // тёмная кайма вокруг просвета тоже ткань
    for (let i = 0; i < N; i++) if (area[i] && (lum[i] < 0.97)) fix[i] = 1;
    let n = 0, sr = 0, sg = 0, sb = 0;
    for (let i = 0; i < N; i++) if (pink[i] && !fix[i] && i / W < 150) { n++; sr += data[i * 3]; sg += data[i * 3 + 1]; sb += data[i * 3 + 2]; }
    if (!n) continue;
    const soft = await blur(lum, 7), a = await blur(fix, 1.2), cloth = [sr / n, sg / n, sb / n];
    // яркость новой ткани продолжает соседнюю: сглаженная яркость настоящей ткани вокруг просвета
    const wl = new Float32Array(N), ww = new Float32Array(N);
    for (let i = 0; i < N; i++) if (pink[i] && !fix[i]) { wl[i] = lum[i]; ww[i] = 1; }
    const bl = await blur(wl, 22), bw = await blur(ww, 22);
    const mean = (0.2126 * cloth[0] + 0.7152 * cloth[1] + 0.0722 * cloth[2]) / 255;
    for (let i = 0; i < N; i++) if (a[i] > 0.01) {
      const base = bw[i] > 0.03 ? bl[i] / bw[i] / mean : 1;
      const fold = 1 + 0.35 * Math.max(-0.2, Math.min(0.2, lum[i] / Math.max(0.05, soft[i]) - 1));
      // на фоне за силуэтом ничего не рисуем
      const k = fix[i] ? Math.max(a[i], 0.85) : pink[i] ? a[i] : 0;
      for (let c = 0; c < 3; c++) data[i * 3 + c] = Math.round(data[i * 3 + c] * (1 - k) + Math.min(255, cloth[c] * base * fold) * k);
    }
    const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
    writeFileSync(path.join(dir, f), png);
  }
  console.log(`ok ${key}`);
}
