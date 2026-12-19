#!/usr/bin/env node
/**
 * Ретушь обзора 360 m_coat_pink_cap (мужчина, халат и шапочка).
 *
 * 1) В исходном кадре у края шапочки видна полоска волос, и генератор сделал из неё тёмную щель сбоку.
 *    У товара шапочка сплошная: щель и выбившиеся пряди выше бровей заливаются соседней тканью.
 * 2) Модель моргает на кадрах 8-10 (и на зеркальных 62-64): глаза берутся с соседних кадров.
 *
 *   node tools/looks/spin-cap-seam.mjs m_coat_pink_cap   правит assets/looks/spin72/<ключ>/NN.png
 *   Запускать один раз после spin-half.mjs, до spin-tint.mjs (spin-all.mjs делает это сам).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const W = 900, H = 1200, FRAMES = 72;
/** Ниже этой строки тёмное у края шапочки: настоящие волосы у уха. */
const HAIR = 119;
/** Пока модель смотрит вперёд, пряди торчат только у края шапочки; глубже EDGE px уже брови. */
const FRONT = 13, EDGE = 12, EDGE_TURNED = 18;
/** Закрытые глаза: [кадр, кадр с открытыми, x глаза здесь, x глаза там, полуширина заплатки]. */
const EYES_Y = 122, BLINK = [[8, 7, 455, 449, 15], [8, 7, 486, 487, 13], [9, 11, 463, 478, 15], [9, 11, 494, 509, 11], [10, 11, 468, 478, 15], [10, 11, 503, 511, 10]];

/** Щель и пряди: тёмные точки, которые касаются ткани, и всё тёмное, что с ними связано. */
function seam(data, frame) {
  const n = W * (HAIR + 8), pink = new Uint8Array(n), dark = new Uint8Array(n), lum = new Float32Array(n), grey = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 3] / 255, g = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const h = d < 1e-6 ? 0 : ((mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    grey[i] = d < 0.13 ? 1 : 0;
    dark[i] = lum[i] < 0.5 && i / W < HAIR ? 1 : 0;
    pink[i] = h >= 310 && d / Math.max(mx, 0.01) > 0.1 && lum[i] > 0.58 ? 1 : 0;
  }
  const turned = Math.min(frame, FRAMES - frame), flip = frame > FRAMES / 2;
  const extent = (y) => { let l = W, r = 0; for (let x = 1; x < W - 1; x++) if (pink[y * W + x - 1] && pink[y * W + x] && pink[y * W + x + 1]) { if (x < l) l = x; r = x; } return [l, r]; };
  const [midL, midR] = extent(85), mid = (midL + midR) / 2;
  if (turned <= FRONT) for (let y = 0; y < HAIR; y++) {
    const [l, r] = extent(y);
    // край пряди светлее самой пряди: у силуэта берём и его
    for (let x = 0; x < W; x++) { const i = y * W + x; if (y > 72 && !pink[i] && lum[i] < 0.7 && grey[i] && ((x < l + 5 && l < mid && (flip || y > 82)) || (x > r - 5 && r > mid && (!flip || y > 82)))) dark[i] = 1; }
    if (y < 70) continue; // выше лица лишнего нет
    // со стороны, куда повёрнуто лицо, бровь доходит до самого края
    const low = turned < 8 ? 108 : 100, edge = turned < 9 ? (y > 104 ? 8 : EDGE) : EDGE_TURNED;
    // с другой стороны прядь кончается раньше, чем начинается висок
    if (turned < 9 && y > 111) { dark.fill(0, y * W, (y + 1) * W); continue; }
    const [okL, okR] = [turned < 5 || !flip || y < low, turned < 5 || flip || y < low];
    for (let x = 0; x < W; x++) if (!((okL && l < mid && x < l + edge) || (okR && r > mid && x > r - edge))) dark[y * W + x] = 0;
  }
  const fix = new Uint8Array(n), queue = [];
  for (let i = 5 * W; i < n - 5 * W; i++) if (dark[i]) {
    let near = 0;
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) near += pink[i + y * W + x];
    if (near > 5) { fix[i] = 1; queue.push(i); }
  }
  while (queue.length) { const i = queue.pop(); for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < n && dark[j] && !fix[j]) { fix[j] = 1; queue.push(j); } }
  // мягкая кайма щели тоже меняется
  const area = new Uint8Array(n);
  for (let i = 5 * W; i < n - 5 * W; i++) if (fix[i]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= 17) area[i + y * W + x] = 1;
  // ткань растекается внутрь от чистых розовых точек
  const color = new Float32Array(n * 3), have = new Uint8Array(n), todo = new Set();
  for (let i = 0; i < n; i++) if (area[i]) todo.add(i); else if (pink[i]) { have[i] = 1; for (let c = 0; c < 3; c++) color[i * 3 + c] = data[i * 3 + c]; }
  while (todo.size) {
    const ring = [];
    for (const i of todo) {
      let k = 0; const s = [0, 0, 0];
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const j = i + y * W + x; if (j >= 0 && j < n && have[j]) { k++; for (let c = 0; c < 3; c++) s[c] += color[j * 3 + c]; } }
      if (k) ring.push([i, s.map((v) => v / k)]);
    }
    if (!ring.length) break;
    for (const [i, s] of ring) { have[i] = 1; todo.delete(i); for (let c = 0; c < 3; c++) color[i * 3 + c] = s[c]; }
  }
  // выровнять полосы заливки
  for (let pass = 0; pass < 12; pass++) for (let i = W; i < n - W; i++) if (area[i] && have[i]) for (let c = 0; c < 3; c++) {
    let k = 0, s = 0; for (const j of [i - 1, i + 1, i - W, i + W]) if (have[j]) { k++; s += color[j * 3 + c]; }
    if (k) color[i * 3 + c] = s / k;
  }
  const outside = new Uint8Array(n);
  for (let i = 5 * W; i < n - 5 * W; i++) if (lum[i] > 0.975) for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) outside[i + y * W + x] = 1;
  let count = 0;
  for (let i = 0; i < n; i++) if (area[i] && have[i]) {
    count++;
    // светлая нерозовая точка рядом с фоном: край силуэта на белом фоне, прозрачность сохраняется
    const k = lum[i] > 0.5 && !pink[i] && outside[i] ? Math.min(1, (1 - lum[i]) / 0.45) : 1;
    for (let c = 0; c < 3; c++) data[i * 3 + c] = Math.round(color[i * 3 + c] * k + 255 * (1 - k));
  }
  return count;
}

/** Один глаз: совмещение по коже вокруг, перенос с мягким краем. */
function eye(dst, src, cxTo, cxFrom, RX) {
  const RY = 8, at = (b, x, y, c) => b[(y * W + x) * 3 + c];
  let best = Infinity, bx = 0, by = 0;
  const guess = cxFrom - cxTo;
  for (let dy = -4; dy <= 4; dy++) for (let dx = guess - 4; dx <= guess + 4; dx++) {
    let d = 0;
    for (let y = -13; y <= 17; y++) for (let x = -19; x <= 19; x++) {
      if (Math.abs(x) <= RX - 2 && Math.abs(y) <= RY - 2) continue;
      for (let c = 0; c < 3; c++) { const e = at(dst, cxTo + x, EYES_Y + y, c) - at(src, cxTo + x + dx, EYES_Y + y + dy, c); d += e * e; }
    }
    if (d < best) { best = d; bx = dx; by = dy; }
  }
  for (let y = -RY; y <= RY; y++) for (let x = -RX; x <= RX; x++) {
    const r = Math.hypot(x / RX, y / RY), a = Math.min(1, Math.max(0, (1 - r) / 0.3));
    if (a <= 0) continue;
    const i = ((EYES_Y + y) * W + cxTo + x) * 3;
    if (dst[i + 2] > 247 || at(src, cxTo + x + bx, EYES_Y + y + by, 2) > 247) continue; // фон за щекой
    for (let c = 0; c < 3; c++) dst[i + c] = Math.round(dst[i + c] * (1 - a) + at(src, cxTo + x + bx, EYES_Y + y + by, c) * a);
  }
  return [bx, by];
}

for (const key of process.argv.slice(2)) {
  const file = (i) => path.join("assets/looks/spin72", key, `${String(i).padStart(2, "0")}.png`);
  const read = async (i) => sharp(readFileSync(file(i))).removeAlpha().raw().toBuffer();
  const out = new Map();
  for (const [k, from, to, src, rx] of BLINK) for (const back of [false, true]) {
    const i = back ? FRAMES - k : k, j = back ? FRAMES - from : from, m = (x) => (back ? W - 1 - x : x);
    const dst = out.get(i) ?? await read(i);
    console.log(`глаз ${i} <- ${j}: сдвиг ${eye(dst, await read(j), m(to), m(src), rx).join(",")}`);
    out.set(i, dst);
  }
  let total = 0;
  for (let i = 0; i < FRAMES; i++) {
    const data = out.get(i) ?? await read(i);
    total += seam(data, i);
    writeFileSync(file(i), await sharp(data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer());
  }
  console.log(`ok ${key}: залито тканью ${total} точек`);
}
