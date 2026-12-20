#!/usr/bin/env node
/**
 * Слои ткани для обзора 360 в любых цветах.
 *
 * Ролики сняты только для костюма одного цвета. Чтобы верх, брюки и головной убор можно было крутить в разных
 * цветах, из розового обзора (assets/looks/spin72/<ключ>, 72 кадра 900x1200) вырезаются части ткани:
 * яркость складок (серый) + мягкая маска (альфа). Сайт красит их в цвет каталога на лету (spinPlayer.ts),
 * формула та же, что у фото образов (recolor.mjs): цвет = цвет ткани x яркость складок.
 *
 *   node tools/looks/spin-tint.mjs [ключ ...]       по умолчанию все обзоры для окраски
 *   Имя набора на сайте = ключ без цвета (f_nocoat_pink_cap -> f_nocoat_cap). Футболка под халатом снята
 *   мятной с голубыми брюками (f_teecoat): верх и низ различаются по оттенку, линию низа искать не нужно.
 *   -> public/looks/spin-tint/<ключ>/NN.webp        части кадра столбиком: pants, top, head (в порядке рисования)
 *   -> public/looks/spin-tint/<ключ>/bNN.webp       подложка: тот же кадр, место ткани залито соседними цветами
 *   -> public/looks/spin-tint.json                  { <ключ>: { w, h, parts: { top: [x, y, w, h, yВФайле], ... } } }
 *
 * Верх и брюки одного цвета: граница ищется по тени под резинкой верха. Линия строится по столбцам (сбоку
 * перед верха короче спинки), вертикальный скачок штрафуется, поэтому линия не дрожит между кадрами.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const IN = "assets/looks/spin72", OUT = "public/looks/spin-tint", MANIFEST = "public/looks/spin-tint.json";
const W = 900, H = 1200, N = W * H;
/** Яркость складок хранится с запасом: 255 в файле = 1.08 яркости светлой ткани (предел в recolor.mjs). */
const MAX_SHADE = 1.08;
/** Где искать низ верха (px кадра 1200): [от, до]. */
const HEM = { f_nocoat: [556, 602], m_nocoat: [556, 592], f_coat: [566, 596], m_coat: [550, 586] };

const all = ["f", "m"].flatMap((g) => [`${g}_nocoat_pink`, `${g}_coat_pink`, `${g}_nocoat_pink_cap`, `${g}_nocoat_pink_dokerka`, `${g}_coat_pink_cap`, `${g}_coat_pink_dokerka`, `${g}_teecoat`, `${g}_teecoat_cap`, `${g}_teecoat_dokerka`, `${g}_tee-blue_pink`, `${g}_tee-blue_pink_cap`, `${g}_tee-blue_pink_dokerka`]);
/** Имя набора в spin-tint.json и в src/configurator/looks.ts. */
const sheetOf = (key) => key.replace("_pink", "").replace("tee-blue", "tee");
const keys = process.argv.slice(2).length ? process.argv.slice(2) : all;

function morph(m, r, dilate) {
  const tmp = new Uint8Array(N), out = new Uint8Array(N);
  const pass = (src, dst, step, len, lines, lineStep) => {
    for (let l = 0; l < lines; l++) {
      const o = l * lineStep;
      for (let i = 0; i < len; i++) {
        let v = dilate ? 0 : 1;
        for (let k = -r; k <= r; k++) { const j = i + k; const p = j >= 0 && j < len ? src[o + j * step] : 0; if (dilate ? p : !p) { v = dilate ? 1 : 0; break; } }
        dst[o + i * step] = v;
      }
    }
  };
  pass(m, tmp, 1, W, H, W);
  pass(tmp, out, W, H, W, 1);
  return out;
}
function clean(m, minArea) {
  const seen = new Uint8Array(N), out = new Uint8Array(N), stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (!m[s] || seen[s]) continue;
    let sp = 0; stack[sp++] = s; seen[s] = 1; const comp = [];
    while (sp) {
      const i = stack[--sp]; comp.push(i); const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && m[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
    }
    if (comp.length >= minArea) for (const i of comp) out[i] = 1;
  }
  return out;
}

/** Убирает мелкие пятна ткани вплотную к коже на уровне кистей. */
function dropFingers(m, data) {
  const out = Uint8Array.from(m), seen = new Uint8Array(N);
  const skin = (i) => { const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2]; return r > 70 && r > g && g > b && (r - b) / r > 0.16; };
  for (let s = 590 * W; s < 725 * W; s++) {
    if (!m[s] || seen[s]) continue;
    const st = [s], px = []; seen[s] = 1; let touch = 0;
    while (st.length) { const i = st.pop(); px.push(i); for (const j of [i - 1, i + 1, i - W, i + W]) if (m[j]) { if (!seen[j]) { seen[j] = 1; st.push(j); } } for (const j of [i - 5, i + 5, i - 5 * W, i + 5 * W]) if (!m[j] && skin(j)) touch++; }
    if (px.length < 2200 && touch > 12) for (const i of px) out[i] = 0;
  }
  return out;
}

/** Линия низа верха: для каждого столбца y, где тень под резинкой темнее всего (путь с минимальной ценой). */
function hemLine(lum, pink, [a, b]) {
  const n = b - a + 1;
  const cost = (x, y) => {
    const i = y * W + x;
    if (!pink[i]) return 0;
    const up = pink[i - 9 * W] ? lum[i - 9 * W] : lum[i], dn = pink[i + 9 * W] ? lum[i + 9 * W] : lum[i];
    return lum[i] - (up + dn) / 2; // отрицательно в тени
  };
  let prev = new Float32Array(n); const back = [];
  for (let x = 0; x < W; x++) {
    const cur = new Float32Array(n), bk = new Int16Array(n);
    let mn = Infinity, mi = 0;
    for (let k = 0; k < n; k++) if (prev[k] < mn) { mn = prev[k]; mi = k; }
    for (let k = 0; k < n; k++) {
      // соседний столбец: сдвиг на 1 px дёшев, скачок (шлица сбоку) стоит фиксированно
      let best = mn + 0.9, from = mi;
      for (const d of [0, -1, 1]) { const j = k + d; if (j >= 0 && j < n) { const c = prev[j] + (d ? 0.06 : 0); if (c < best) { best = c; from = j; } } }
      cur[k] = best + cost(x, a + k); bk[k] = from;
    }
    back.push(bk); prev = cur;
  }
  let k = 0; for (let j = 1; j < n; j++) if (prev[j] < prev[k]) k = j;
  const line = new Int16Array(W);
  for (let x = W - 1; x >= 0; x--) { line[x] = a + k; k = back[x][k]; }
  return line;
}

async function parse(key, f) {
  const data = await sharp(path.join(IN, key, f)).flatten({ background: "#fff" }).raw().toBuffer();
  // футболка под халатом снята мятной с голубыми брюками, без халата — синей с розовыми
  const tee = key.includes("_tee"), solo = key.includes("_tee-");
  const lum = new Float32Array(N), raw = new Uint8Array(N), blue = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const sat = mx > 0 ? d / mx : 0;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (solo) { raw[i] = h >= 205 && h < 250 && sat > 0.45 ? 1 : 0; blue[i] = h >= 300 && sat > 0.07 && mx > 0.2 ? 1 : 0; if (raw[i]) lum[i] = b; }
    else if (tee) { raw[i] = h >= 130 && h < 182 && sat > 0.12 && mx > 0.2 ? 1 : 0; blue[i] = h >= 190 && h < 235 && sat > 0.1 && mx > 0.2 ? 1 : 0; }
    else raw[i] = h >= 300 && sat > 0.07 && mx > 0.2 ? 1 : 0;
  }
  const [g, coat] = key.split("_"), head = /_(cap|dokerka)$/.exec(key)?.[1];
  // плечи: первая широкая строка ткани ниже головы (губы и румянец тоже розовые)
  const rows = new Int32Array(H);
  for (let i = 0; i < N; i++) rows[(i / W) | 0] += raw[i];
  // халат: полоска верха сбоку уже любого порога, поэтому граница постоянная (ниже подбородка и убора)
  let neck = coat === "nocoat" ? 0 : 205;
  if (!neck) for (let y = 190; y < H; y++) if (rows[y] > W * 0.05) { neck = Math.max(190, y - 12); break; }
  if (tee) neck = 205;
  const line = tee ? null : hemLine(lum, raw, HEM[`${g}_${coat}`]);
  let suit = new Uint8Array(N);
  for (let i = neck * W; i < N; i++) suit[i] = raw[i];
  const solid = (m, min) => morph(morph(clean(m, min), 2, true), 2, false);
  suit = solid(suit, tee ? 30 : 60);
  // халат: розовые кончики пальцев у кармана не ткань, иначе пальцы красятся в цвет брюк
  if (coat === "coat") suit = dropFingers(suit, data);
  // брюки заходят под верх на 4 px: мягкий край верха ложится на брюки, а не на подложку
  const under = new Uint8Array(N), over = new Uint8Array(N);
  if (tee) {
    over.set(suit);
    const lo = new Uint8Array(N); for (let i = 480 * W; i < N; i++) lo[i] = blue[i];
    const legs = solid(lo, 400);
    for (let i = 0; i < N; i++) if (legs[i]) { under[i] = 1; for (let k = 1; k <= 16; k++) if (over[i - k * W]) under[i - k * W] = 1; else if (k > 6) break; }
  } else for (let i = 0; i < N; i++) if (suit[i]) { const y = (i / W) | 0, l = line[i % W]; if (y <= l) over[i] = 1; if (y > l - 4) under[i] = 1; }
  const parts = { pants: under, top: over };
  if (head) { const m = new Uint8Array(N); for (let i = 0; i < neck * W; i++) { const r = data[i * 3], gg = data[i * 3 + 1], b = data[i * 3 + 2]; m[i] = tee ? (r > 60 && b > gg && r > b && (r - gg) / r > 0.07 ? 1 : 0) : raw[i]; } parts.head = solid(m, 900); }
  // край: в видео цвет хранится вчетверо грубее яркости, граница по оттенку идёт «лесенкой» -> сглаживаем контур
  const alpha = {}, cloth = new Uint8Array(N);
  for (const [name, m] of Object.entries(parts)) {
    const b = await sharp(Buffer.from(m.map((v) => v * 255)), { raw: { width: W, height: H, channels: 1 } }).blur(2.6).extractChannel(0).raw().toBuffer();
    alpha[name] = Float32Array.from(b, (v) => { const t = Math.min(1, Math.max(0, (v / 255 - 0.3) / 0.36)); return t * t * (3 - 2 * t); });
    for (let i = 0; i < N; i++) if (m[i]) cloth[i] = 1;
  }
  return { data, lum, alpha, cloth };
}

/** Подложка: ткань и розовая кайма вокруг неё заливаются от краёв соседними цветами (фон, кожа, халат). */
function underlay(data, cloth) {
  const out = Buffer.from(data), hole = morph(cloth, 3, true);
  let edge = [];
  for (let i = W; i < N - W; i++) if (hole[i] && (!hole[i - 1] || !hole[i + 1] || !hole[i - W] || !hole[i + W])) edge.push(i);
  while (edge.length) {
    const fill = [];
    for (const i of edge) {
      let n = 0, r = 0, g = 0, b = 0;
      for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (j >= 0 && j < N && !hole[j]) { n++; r += out[j * 3]; g += out[j * 3 + 1]; b += out[j * 3 + 2]; }
      fill.push([i, r / n, g / n, b / n]);
    }
    for (const [i, r, g, b] of fill) { out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b; hole[i] = 0; }
    const next = new Set();
    for (const [i] of fill) for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= W && j < N - W && hole[j]) next.add(j);
    edge = [...next];
  }
  return out;
}

const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : {};
for (const key of keys) {
  const files = readdirSync(path.join(IN, key)).filter((f) => /^\d+\.png$/.test(f)).sort();
  // 1) общий уровень светлой ткани и рамки частей: одинаковые для всех кадров, иначе оттенок «дышит» при повороте
  const lv = {}, box = {};
  for (const f of files) {
    const { lum, alpha } = await parse(key, f);
    for (const [p, a] of Object.entries(alpha)) {
      const b = (box[p] ??= [W, H, 0, 0]), v = (lv[p] ??= []);
      for (let i = 0; i < N; i++) if (a[i] > 0.02) {
        const x = i % W, y = (i / W) | 0;
        if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
        if (a[i] === 1 && i % 41 === 0) v.push(lum[i]);
      }
    }
  }
  const ref = Object.fromEntries(Object.entries(lv).map(([p, v]) => { v.sort((a, b) => a - b); return [p, v[Math.floor(v.length * 0.86)]]; }));
  const parts = {}; let y0 = 0, w = 0;
  for (const [p, [x1, y1, x2, y2]] of Object.entries(box)) { const r = [x1, y1, x2 - x1 + 1, y2 - y1 + 1, y0]; parts[p] = r; y0 += r[3]; w = Math.max(w, r[2]); }
  const h = y0, out = path.join(OUT, sheetOf(key));
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const f of files) {
    const { data, lum, alpha, cloth } = await parse(key, f);
    const base = await sharp(underlay(data, cloth), { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 74, effort: 5, smartSubsample: true }).toFile(path.join(out, `b${f.replace(".png", ".webp")}`));
    const buf = Buffer.alloc(w * h * 4);
    for (const [p, [x, y, pw, ph, at]] of Object.entries(parts)) for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
      const s = (y + j) * W + x + i, d = ((at + j) * w + i) * 4;
      const v = Math.round((Math.min(MAX_SHADE, lum[s] / ref[p]) / MAX_SHADE) * 255);
      buf[d] = buf[d + 1] = buf[d + 2] = v; buf[d + 3] = Math.round(alpha[p][s] * 255);
    }
    const info = await sharp(buf, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 74, alphaQuality: 85, effort: 5 }).toFile(path.join(out, f.replace(".png", ".webp")));
    bytes += info.size + base.size;
  }
  manifest[sheetOf(key)] = { w, h, parts };
  writeFileSync(MANIFEST, JSON.stringify(Object.fromEntries(Object.entries(manifest).sort())));
  console.log(`ok ${key}: ${files.length} кадров, ${w}x${h}, ${(bytes / 1e6).toFixed(2)} МБ`, JSON.stringify(parts));
}
