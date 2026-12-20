#!/usr/bin/env node
/**
 * Слой «термокружка в руке» для фото образов (вид спереди). Правки базы лежат в assets/looks/mug: на них
 * рука держит кружку. Слой = кисть и кружка; ткань за ними не берём, чтобы слой подходил к любому цвету костюма.
 * У мужской модели в халате своей правки нет: берём кисть с кружкой от кадра без халата, ниже манжеты.
 *   node tools/looks/mug.mjs   -> public/looks/acc/{f,m}_front_{coat,nocoat}_mug_silver.webp и рамки в acc.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const X0 = 440, Y0 = 1130, W = 320, H = 500, N = W * H, SCALE = 1600 / 1800;
/** from: строка окна, с которой рука берётся из правки (выше остаётся рука базы); dx, dy: сдвиг слоя.
 *  edge: правая кромка корпуса [x, y] -> [x, y], прямая: ткань за ней близка по тону, и маска по цвету рвёт край. */
const JOBS = {
  f_front_nocoat: { edit: "f_front_nocoat", from: 30, dx: 0, dy: 0, edge: [239, 196, 239, 372] },
  f_front_coat: { edit: "f_front_coat", from: 92, dx: 0, dy: 0 },
  m_front_nocoat: { edit: "m_front_nocoat", from: 30, dx: 0, dy: 0, edge: [225, 188, 224, 358] },
  m_front_coat: { edit: "m_front_nocoat", from: 44, dx: 8, dy: 14, over: true, cuff: 84, edge: [225, 188, 224, 358] },
};
const acc = JSON.parse(readFileSync("public/looks/acc.json", "utf8"));
const hsv = (d, i) => {
  const r = d[i * 3] / 255, g = d[i * 3 + 1] / 255, b = d[i * 3 + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
  const h = c < 1e-6 ? 0 : mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return [(h * 60 + 360) % 360, mx > 0 ? c / mx : 0, mx];
};
/** Ткань базы: розовая или голубая. */
const cloth = (d, i) => { const [h, s] = hsv(d, i); return (h >= 318 && s > 0.12) || (h >= 190 && h < 250 && s > 0.1); };
const skin = (d, i) => { const [h, s, v] = hsv(d, i); return (h < 40 || h > 350) && s > 0.12 && v > 0.25; };
const cut = (f) => sharp(f).removeAlpha().extract({ left: X0, top: Y0, width: W, height: H }).raw().toBuffer();

/** Связная область от самого большого пятна + заливка дыр. */
function solid(m) {
  const lab = new Int32Array(N); let best = 0, bestN = 0, id = 0;
  const flood = (s, test, mark) => { const q = [s]; mark(s); let n = 0; while (q.length) { const i = q.pop(); n++; const x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && test(j)) { mark(j); q.push(j); } } return n; };
  for (let i = 0; i < N; i++) if (m[i] && !lab[i]) { id++; const n = flood(i, (j) => m[j] && !lab[j], (j) => { lab[j] = id; }); if (n > bestN) { bestN = n; best = id; } }
  const out = new Uint8Array(N).fill(1), bg = new Uint8Array(N);
  for (let x = 0; x < W; x++) for (const s of [x, N - W + x]) if (lab[s] !== best && !bg[s]) flood(s, (j) => lab[j] !== best && !bg[j], (j) => { bg[j] = 1; });
  for (let i = 0; i < N; i++) if (bg[i]) out[i] = 0;
  return out;
}

for (const [base, o] of Object.entries(JOBS)) {
  const src = await cut(`assets/looks/base/${o.edit}.jpg`), edit = await cut(`assets/looks/mug/edit_${o.edit}.jpg`);
  const m = new Uint8Array(N);
  for (let y = o.from; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let d = 0; for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(src[i * 3 + k] - edit[i * 3 + k]));
    const white = Math.min(edit[i * 3], edit[i * 3 + 1], edit[i * 3 + 2]) > 238;
    m[i] = !cloth(edit, i) && !(white && !o.edit.endsWith("_coat")) && (d > 16 || skin(edit, i)) ? 1 : 0;
  }
  if (o.edge) for (let y = o.edge[1]; y < o.edge[3]; y++) {
    const e = Math.round(o.edge[0] + ((o.edge[2] - o.edge[0]) * (y - o.edge[1])) / (o.edge[3] - o.edge[1]));
    for (let x = e - 40; x < W; x++) m[y * W + x] = x <= e ? 1 : 0;
  }
  const body = solid(m);
  // прежняя кисть базы там, где в правке уже фон: закрываем белым
  const raw = Buffer.alloc(N);
  for (let i = 0; i < N; i++) if (body[i]) raw[i] = 255;
  const soft = await sharp(raw, { raw: { width: W, height: H, channels: 1 } }).median(5).blur(1.1).extractChannel(0).raw().toBuffer();
  // прежняя кисть целевой базы
  const tgt = o.over ? await cut(`assets/looks/base/${base}.jpg`) : src;
  const out = Buffer.alloc(N * 4, 255);
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, sx = x - o.dx, sy = y - o.dy, j = sy * W + sx, inside = sx >= 0 && sy >= 0 && sx < W && sy < H;
    const a = inside ? soft[j] : 0;
    const ghost = y > o.from + 40 && x < 190 && skin(tgt, i) && !a && (o.over || Math.min(edit[i * 3], edit[i * 3 + 1], edit[i * 3 + 2]) > 238);
    // у манжеты кисть выходит из-под рукава: рукав остаётся поверх
    const sleeve = o.cuff && y < o.cuff && !skin(tgt, i) && Math.min(tgt[i * 3], tgt[i * 3 + 1], tgt[i * 3 + 2]) < 250;
    const fade = sleeve ? 0 : Math.min(1, Math.max(0, (y - o.from) / (o.from > 60 ? 4 : 40)));
    const al = ghost ? 255 : a * fade;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = ghost ? 255 : inside ? edit[j * 3 + k] : 255;
    out[i * 4 + 3] = al;
    if (al > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const l = Math.max(0, x0 - 4), t = Math.max(0, y0 - 4), w = Math.min(W, x1 + 5) - l, h = Math.min(H, y1 + 5) - t;
  await sharp(out, { raw: { width: W, height: H, channels: 4 } }).extract({ left: l, top: t, width: w, height: h }).resize(Math.round(w * SCALE))
    .webp({ quality: 86, alphaQuality: 92, effort: 5 }).toFile(`public/looks/acc/${base}_mug_silver.webp`);
  acc.frames[base].mug = { x: +((X0 + l) / 1800).toFixed(5), y: +((Y0 + t) / 2400).toFixed(5), w: +(w / 1800).toFixed(5), h: +(h / 2400).toFixed(5) };
  console.log("ok", base, w, h);
}
acc.colors.mug = ["silver"];
writeFileSync("public/looks/acc.json", JSON.stringify(acc));
