#!/usr/bin/env node
/**
 * Обзор «футболка + головной убор» без новой съёмки: тело из ролика с футболкой, голова в уборе из ролика
 * того же человека в костюме. Кадры сводятся по углу поворота (кисти рук), шов идёт по шее, кожа к коже.
 *   node tools/looks/spin-tee-head.mjs  ->  assets/looks/spin72/<g>_tee-blue_pink_<убор>, <g>_teecoat_<убор>
 */
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const D = "assets/looks/spin72", W = 900, H = 1200, pad = (i) => String(i).padStart(2, "0");
const load = (k, i) => sharp(`${D}/${k}/${pad(i)}.png`).flatten({ background: "#fff" }).raw().toBuffer();
const skin = (d, i) => { const r = d[i * 3], g = d[i * 3 + 1], b = d[i * 3 + 2]; return r > 70 && r >= g && r >= b && (r - Math.min(g, b)) / r > 0.14 && g > b - 6; };

/** Угол поворота кадров по ближней кисти (самое крупное пятно кожи у бедра). */
async function phi(key) {
  const x = [];
  for (let i = 0; i < 72; i++) {
    const d = await load(key, i), m = new Uint8Array(W * H); let best = { n: 0, x: 0 };
    for (let p = 610 * W; p < 705 * W; p++) if (skin(d, p)) m[p] = 1;
    for (let s = 610 * W; s < 705 * W; s++) if (m[s]) { const st = [s]; m[s] = 0; let n = 0, sx = 0; while (st.length) { const p = st.pop(); n++; sx += p % W; for (const q of [p - 1, p + 1, p - W, p + W]) if (m[q]) { m[q] = 0; st.push(q); } } if (n > best.n) best = { n, x: sx / n }; }
    x.push(best.x);
  }
  const mid = (x[18] + x[54]) / 2, R = Math.max(...x.slice(1, 35).map((v, k) => Math.abs(v - mid) * (k < 5 || k > 28 ? 1 : 0)));
  const raw = x.map((v, i) => (i === 0 ? 0 : i === 36 ? 180 : (Math.acos(Math.max(-1, Math.min(1, ((i < 36 ? 1 : -1) * (v - mid)) / R))) * 180) / Math.PI));
  const a = raw.slice(0, 37).map((v, i) => { if (!i || i === 36) return i * 5; const r = raw[72 - i]; return (v + r) / 2; });
  const s = a.map((_, i) => { if (!i || i === 36) return i * 5; let t = 0, n = 0; for (let k = -3; k <= 3; k++) { const j = i + k, v = j < 0 ? -a[-j] : j > 36 ? 360 - a[72 - j] : a[j]; t += v * (4 - Math.abs(k)); n += 4 - Math.abs(k); } return t / n; });
  return Array.from({ length: 72 }, (_, i) => (i <= 36 ? s[i] : 360 - s[72 - i]));
}
/** Середина шеи на строках y. */
const neck = (d, ys) => { let s = 0, n = 0; for (const y of ys) { let a = -1, b = -1; for (let x = 0; x < W; x++) if (Math.min(d[(y * W + x) * 3], d[(y * W + x) * 3 + 1], d[(y * W + x) * 3 + 2]) < 225) { if (a < 0) a = x; b = x; } if (a >= 0) { s += (a + b) / 2; n++; } } return s / n; };

for (const g of ["f", "m"]) for (const head of ["cap", "dokerka"]) for (const [bodyKey, headKey] of [[`${g}_tee-blue_pink`, `${g}_nocoat_pink_${head}`], [`${g}_teecoat`, `${g}_coat_pink_${head}`]]) {
  const pb = await phi(bodyKey), ph = await phi(headKey), out = `${D}/${bodyKey}_${head}`;
  mkdirSync(out, { recursive: true });
  const Y0 = g === "f" ? 192 : 186, Y1 = Y0 + 14, ys = [Y0 + 2, Y0 + 6, Y0 + 10];
  // сдвиг шеи сглажен по соседним кадрам, чтобы голова не дрожала
  const pick = pb.map((a) => ph.reduce((b, v, j) => (Math.abs(v - a) < Math.abs(ph[b] - a) ? j : b), 0));
  const dx = []; for (let i = 0; i < 72; i++) dx.push(neck(await load(bodyKey, i), ys) - neck(await load(headKey, pick[i]), ys));
  for (let i = 0; i < 72; i++) {
    const b = await load(bodyKey, i), h = await load(headKey, pick[i]);
    let s = 0, n = 0; for (let k = -2; k <= 2; k++) { s += dx[(i + k + 72) % 72]; n++; }
    const sh = Math.round(s / n), r = Buffer.from(b);
    for (let y = 0; y < Y1; y++) { const t = y < Y0 ? 1 : 1 - (y - Y0) / (Y1 - Y0); for (let x = 0; x < W; x++) { const q = Math.max(0, Math.min(W - 1, x - sh)), o = (y * W + x) * 3, p = (y * W + q) * 3; for (let c = 0; c < 3; c++) r[o + c] = h[p + c] * t + b[o + c] * (1 - t); } }
    await sharp(r, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 4 }).toFile(`${out}/${pad(i)}.png`);
  }
  console.log("ok", out, "сдвиг", Math.min(...dx).toFixed(0), Math.max(...dx).toFixed(0));
}
