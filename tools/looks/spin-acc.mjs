#!/usr/bin/env node
/**
 * Аксессуары на обзоре 360 модели: шопер, термокружка, шнурок и цвет сабо.
 *
 * Вещи не дорисовываются «на глаз»: шопер и кружка — рендер их 3D-моделей (assets/products/glb) под углом
 * поворота модели, шнурок — шнур, проложенный по шее и груди. Угол берётся из положения кистей на кадре.
 * Что закрыто телом или кистью, вырезано из слоя заранее, поэтому сайту остаётся положить слой сверху.
 *
 *   node tools/looks/acc-render.mjs                  рендер 3D-моделей -> assets/looks/acc360/<вещь>/NN.webp
 *   node tools/looks/spin-acc.mjs [набор ...]        по умолчанию все наборы из spin-tint.json
 *   -> public/looks/spin-acc/<набор>/<вещь>.webp     кадры вещи, уложенные на один лист
 *   -> public/looks/spin-acc/<набор>/<вещь>.json     по кадрам: [x, y на листе, ширина, высота, x, y в кадре] или 0
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const TINT = JSON.parse(readFileSync("public/looks/spin-tint.json", "utf8"));
const RENDER = process.env.ACC_RENDER || "assets/looks/acc360", OUT = "public/looks/spin-acc";
/** --stills: слои для фото образов (вдвое крупнее) вместо обзора 360. */
const STILLS = process.argv.includes("--stills"), K = STILLS ? 2 : 1;
const W = 900 * K, H = 1200 * K, N = W * H, FRAMES = 72;
const pad = (i) => String(i).padStart(2, "0");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Кадр набора: картинка, ткань отдельно (альфа слоёв). */
async function frame(sheet, i) {
  const d = await sharp(`public/looks/spin-tint/${sheet}/b${pad(i)}.webp`).removeAlpha().raw().toBuffer();
  const L = await sharp(`public/looks/spin-tint/${sheet}/${pad(i)}.webp`).ensureAlpha().raw().toBuffer();
  const m = TINT[sheet], cloth = new Float32Array(N), pants = new Float32Array(N);
  for (const [name, [x, y, w, h, at]] of Object.entries(m.parts)) for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) {
    const a = L[((at + j) * m.w + k) * 4 + 3] / 255, o = (y + j) * W + x + k;
    if (a > cloth[o]) cloth[o] = a;
    if (name === "pants") pants[o] = a;
  }
  return { d, cloth, pants };
}
const isSkin = (d, i) => { const r = d[i * 3], g = d[i * 3 + 1], b = d[i * 3 + 2], mx = Math.max(r, g, b); return r === mx && mx > 70 && (mx - Math.min(g, b)) / mx > 0.14 && g > b - 6; };

/** Кисти и предплечья: пятна кожи на уровне бёдер, крупные первыми. */
function hands({ d, cloth }) {
  const Y0 = 560 * K, Y1 = 760 * K, m = new Uint8Array(N), seen = new Uint8Array(N), out = [];
  for (let i = Y0 * W; i < Y1 * W; i++) if (cloth[i] < 0.4 && isSkin(d, i)) m[i] = 1;
  for (let s = Y0 * W; s < Y1 * W; s++) {
    if (!m[s] || seen[s]) continue;
    const st = [s], px = []; seen[s] = 1;
    while (st.length) { const i = st.pop(); px.push(i); for (const j of [i - 1, i + 1, i - W, i + W]) if (m[j] && !seen[j]) { seen[j] = 1; st.push(j); } }
    if (px.length < 250 * K * K) continue;
    const yb = px.reduce((v, i) => Math.max(v, (i / W) | 0), 0);
    // ось кисти: нижние 80 px пятна, без предплечья
    const low = px.filter((i) => ((i / W) | 0) > yb - 80 * K), xs = low.map((i) => i % W);
    out.push({ px, x: xs.reduce((a, b) => a + b, 0) / xs.length, yb });
  }
  return out.sort((a, b) => b.px.length - a.px.length);
}

async function soft(m, sigma) { return sharp(Buffer.from(m.map((v) => (v ? 255 : 0))), { raw: { width: W, height: H, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer(); }

/** Силуэт модели: всё, что не соединено с белым фоном. */
function body({ d, cloth }) {
  const bg = new Uint8Array(N), st = [];
  const white = (i) => cloth[i] < 0.5 && Math.min(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]) > 247;
  for (let y = 0; y < H; y++) for (const x of [0, W - 1]) { const i = y * W + x; if (!bg[i]) { bg[i] = 1; st.push(i); } }
  while (st.length) { const i = st.pop(), x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !bg[j] && white(j)) { bg[j] = 1; st.push(j); } }
  return bg.map((v) => 1 - v);
}

/** Угол поворота каждого кадра: из положения ближней кисти (на ней нет перекрытий). */
function angles(hs, even = 0, c0) {
  const front = hs[0].slice(0, 2).map((h) => h.x).sort((a, b) => a - b), back = hs[36].slice(0, 2).map((h) => h.x).sort((a, b) => a - b);
  const cx = (front[0] + front[1] + back[0] + back[1]) / 4, R = (front[1] - front[0] + back[1] - back[0]) / 4;
  // в ролике модель чуть ходит вбок: сдвиг середины корпуса от оси (сама ось на 10 px впереди середины)
  const drift = (i) => c0[i] - (c0[0] + c0[36]) / 2;
  const raw = new Array(FRAMES).fill(0);
  // ближняя кисть: идём от кадра к кадру за одной и той же рукой, начиная с вида спереди и с вида сзади
  const near = new Array(FRAMES).fill(null);
  const track = (from, to, x0) => { let x = x0, miss = 0; for (let i = from, st = Math.sign(to - from); i !== to + st; i += st) { const h = hs[i].slice(0, 3).sort((p, q) => Math.abs(p.x - x) - Math.abs(q.x - x))[0]; if (h && Math.abs(h.x - x) < 26 * K + miss * 12) { near[i] = h; x = h.x; miss = 0; } else miss++; } };
  track(1, 18, front[1]); track(35, 19, back[0]); track(71, 54, front[0]); track(37, 53, back[1]);
  for (let i = 1; i < 36; i++) {
    const c = [near[i] && (near[i].x - cx - drift(i)) / R, near[72 - i] && -(near[72 - i].x - cx - drift(72 - i)) / R].filter((v) => v !== null && v !== undefined);
    if (!c.length) { raw[i] = -1; continue; }
    raw[i] = (Math.acos(clamp(c.reduce((a, b) => a + b, 0) / c.length, -1, 1)) * 180) / Math.PI;
  }
  raw[36] = 180;
  for (let i = 1; i < 36; i++) if (raw[i] < 0) { let k = i; while (raw[k] < 0) k++; raw[i] = raw[i - 1] + (raw[k] - raw[i - 1]) / (k - i + 1); }
  // у лица и спины косинус почти не меняется: там угол идёт ровно от 0 и к 180, без дрожания
  const a = new Array(FRAMES).fill(0);
  for (let i = 1; i < 36; i++) { let s = 0, n = 0; for (let k = -4; k <= 4; k++) { const j = i + k, v = j < 0 ? -raw[-j] : j > 36 ? 360 - raw[72 - j] : raw[j], w = 5 - Math.abs(k); s += v * w; n += w; } a[i] = s / n; }
  for (let i = 1; i <= 36; i++) a[i] = i === 36 ? 180 : Math.min(180 - (36 - i) * 0.5, Math.max(a[i], a[i - 1] + 0.5));
  for (let i = 37; i < 72; i++) a[i] = 360 - a[72 - i];
  // в ролике с футболкой девушка шагает и выносит руку вперёд: угол корпуса ближе к равномерному повороту
  const yaw = a.map((v, i) => v * (1 - even) + i * 5 * even);
  const shift = c0.map((_, i) => drift(i) - 10 * Math.sin((yaw[i] * Math.PI) / 180));
  return { phi: a, yaw, cx, R, shift };
}

/** Лист: кадры вещи рядами, по размеру каждого. */
async function atlas(sheet, name, cells, quality = 82) {
  const LW = 1600; let x = 0, y = 0, rh = 0; const man = [], put = [];
  for (const c of cells) {
    if (!c) { man.push(0); continue; }
    if (x + c.w + 2 > LW) { x = 0; y += rh + 2; rh = 0; }
    man.push([x, y, c.w, c.h, c.x, c.y]); put.push({ input: c.buf, raw: { width: c.w, height: c.h, channels: 4 }, left: x, top: y });
    x += c.w + 2; rh = Math.max(rh, c.h);
  }
  const dir = path.join(OUT, sheet); mkdirSync(dir, { recursive: true });
  const info = await sharp({ create: { width: LW, height: y + rh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(put).webp({ quality, alphaQuality: 90, effort: 5 }).toFile(path.join(dir, `${name}.webp`));
  writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(man));
  return info.size;
}
/** Обрезка слоя во весь кадр до непрозрачной части. */
function trim(rgba) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0; i < N; i++) if (rgba[i * 4 + 3] > 3) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, buf = Buffer.alloc(w * h * 4);
  for (let j = 0; j < h; j++) rgba.copy(buf, j * w * 4, ((y0 + j) * W + x0) * 4, ((y0 + j) * W + x0 + w) * 4);
  return { x: x0, y: y0, w, h, buf };
}

/** Вещи в руке. hand: +1 — левая рука модели (справа на виде спереди), -1 — правая. */
const HELD = {
  shopper: { hand: 1, size: 900, scale: 0.5, apex: 44, out: 20, grip: 0.012 },
  mug: { hand: -1, size: 500, scale: 0.4, apex: 92, out: 4, grip: 0.06 },
};
const renders = {};
async function held(name, a) {
  const c = HELD[name], i = ((Math.round(a / 5) % 72) + 72) % 72;
  return (renders[`${name}${i}`] ??= await (async () => {
    const s = Math.round(c.size * c.scale * K);
    const { data } = await sharp(path.join(RENDER, name, `${pad(i)}.webp`)).resize(s, s, { kernel: "lanczos3" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let top = 0; while (top < s && !data.subarray(top * s * 4, (top + 1) * s * 4).some((v, k) => k % 4 === 3 && v > 40)) top++;
    // сталь: блики света по цилиндру (свет неподвижен, поэтому не зависят от угла кружки)
    if (name === "mug") for (let y = 0; y < s; y++) {
      let x0 = s, x1 = 0; for (let x = 0; x < s; x++) if (data[(y * s + x) * 4 + 3] > 60) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
      if (x1 <= x0) continue;
      for (let x = x0; x <= x1; x++) {
        const u = (x - x0) / (x1 - x0), g = (m, w) => Math.exp(-(((u - m) / w) ** 2));
        const k = 0.74 + 0.95 * g(0.3, 0.12) + 0.42 * g(0.78, 0.09) - 0.3 * g(0, 0.07) - 0.34 * g(1, 0.08) - 0.16 * g(0.55, 0.1), q = (y * s + x) * 4;
        for (let c2 = 0; c2 < 3; c2++) data[q + c2] = clamp(data[q + c2] * k, 0, 250);
      }
    }
    return { s, data, top };
  })());
}

const LANYARD = { black: "#23242a", blue: "#2738A2", grey: "#8d9097" };
/** Шнурок: точки шнура по шее и груди -> линия на кадре. Видна часть, обращённая к камере. */
function lanyardSvg(phi, g, hex) {
  const a = (phi * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const { cx, y0, y1, neck, zf, zb, hw, zmax } = g;
  const P = (x, y, z) => [cx + x * c - z * s, y, x * s + z * c];
  // одна петля: сзади по шее, через плечи, по груди к бейджу
  const C = [[0, y0 - 9, -zb], [neck * 0.72, y0 - 5, -zb * 0.72], [neck, y0 + 9, zf(y0 + 9) * 0.12], [neck * 0.86, y0 + 48, zf(y0 + 48) * 0.8], [neck * 0.46, y0 + 122, zf(y0 + 122) * 0.97], [0, y1, zf(y1)]];
  const ctl = [[-C[1][0], C[1][1], C[1][2]], ...C, [-C[4][0], C[4][1], C[4][2]]], half = [];
  for (let k = 1; k < ctl.length - 2; k++) for (let n = 0; n < 16; n++) {
    const u = n / 16, [p0, p1, p2, p3] = ctl.slice(k - 1, k + 3);
    const q = [0, 1, 2].map((j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * u + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u * u + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * u ** 3));
    // шнур лежит на теле: не шире шеи и не дальше груди
    q[0] = Math.min(q[0], hw(q[1])); q[2] = Math.min(q[2], zmax(q[1]));
    half.push(q);
  }
  half.push(C[5]);
  // ограничения выше могли дать излом: сглаживаем, концы на месте
  for (let r = 0; r < 4; r++) { const c0 = half.map((q) => [...q]); for (let k = 1; k < half.length - 1; k++) for (const j of [0, 1, 2]) half[k][j] = (c0[k - 1][j] + 2 * c0[k][j] + c0[k + 1][j]) / 4; }
  const runs = []; let cur = [];
  for (const [x, y, z] of [...half].reverse().map(([x, y, z]) => [-x, y, z]).concat(half.slice(1))) {
    // ниже воротника шнур лежит на груди и смотрит вперёд: со спины его не видно
    const chest = clamp((y - y0 - 14) / 26, 0, 1), nx = x / 62, nz = Math.max(z / Math.max(24, z > 0 ? zf(y) : zb), chest ? 0.8 * chest : -9), v = (nx * s + nz * c) / Math.hypot(nx, nz);
    if (v > -0.12) cur.push(P(x, y, z)); else { if (cur.length > 1) runs.push(cur); cur = []; }
  }
  if (cur.length > 1) runs.push(cur);
  const dark = hex === LANYARD.black ? 0.35 : 0.28;
  const line = (r) => "M" + r.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L");
  let svg = runs.map((r) => `<path d="${line(r)}" stroke="#000" stroke-opacity=".16" stroke-width="9" transform="translate(1.5 3)" filter="url(#b)"/><path d="${line(r)}" stroke="${hex}" stroke-width="6.4"/><path d="${line(r)}" stroke="#000" stroke-opacity="${dark}" stroke-width="1.6" transform="translate(1.9 .6)"/><path d="${line(r)}" stroke="#fff" stroke-opacity=".28" stroke-width="1.3" transform="translate(-1.5 -.4)"/>`).join("");
  // подвес как у товара: карабин, круглая бирка и прозрачный держатель; сбоку виден ребром, сзади закрыт телом
  const [bx, by] = P(0, y1, zf(y1) + 3), f = Math.max(0.12, Math.abs(c));
  if (c > -0.12) svg += `<g transform="translate(${bx.toFixed(1)} ${by.toFixed(1)}) scale(${f.toFixed(3)} 1)"><rect x="-5" y="-6" width="10" height="16" rx="2.5" fill="${hex}" stroke="none"/>
   <circle cx="0" cy="15" r="4.6" stroke="#8f959d" stroke-width="2.2"/><path d="M-3.6 20h7.2l1.4 15a5 5 0 0 1-10 0z" fill="#c4c9cf" stroke="#868c94" stroke-width="1.2"/><path d="M-1.6 23l-.8 11" stroke="#fff" stroke-width="1.6"/><circle cx="0" cy="43" r="3.4" stroke="#8f959d" stroke-width="1.8"/>
   <circle cx="14" cy="32" r="10.5" fill="#000" fill-opacity=".18" stroke="none" transform="translate(1 3)" filter="url(#b)"/><circle cx="14" cy="32" r="10.5" fill="#e6e9ec" stroke="#9aa0a8" stroke-width="1.4"/><path d="M8 27a8 8 0 0 1 7-4" stroke="#fff" stroke-width="2"/><path d="M4 20l6 4" stroke="#9aa0a8" stroke-width="1.6"/>
   <rect x="-22" y="47" width="44" height="20" rx="5" fill="#000" fill-opacity=".16" stroke="none" transform="translate(1 3)" filter="url(#b)"/><rect x="-22" y="47" width="44" height="20" rx="5" fill="#fff" fill-opacity=".72" stroke="#b7bdc6" stroke-width="1.3"/><path d="M-16 51.5h20" stroke="#fff" stroke-width="2" stroke-opacity=".9"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="b" x="-50%" y="-20%" width="200%" height="140%"><feGaussianBlur stdDeviation="2"/></filter></defs><g fill="none" stroke-linecap="round" stroke-linejoin="round">${svg}</g></svg>`;
}

/** Слой вещи в руке на кадре: закрытое телом (дальняя рука) или кистью (ближняя) вырезано. */
async function holdLayer(name, phi, yaw, hs, b, { cx, R, yb, shift = 0 }) {
  const c = HELD[name], behind = c.hand * Math.sin((phi * Math.PI) / 180) < -0.04;
  // дальнюю кисть не видно: место считаем по повороту корпуса, а не по вынесенной вперёд ближней руке
  const a = ((behind ? yaw : phi) * Math.PI) / 180;
  const depth = c.hand * Math.sin(a), r = await held(name, c.hand > 0 ? 90 - yaw : 270 - yaw);
  // кисть на кадре; если её закрыло тело — расчётное место
  const exp = cx + (behind ? shift : 0) + c.hand * R * Math.cos(a);
  const h = hs.filter((q) => Math.abs(q.x - exp) < 34 * K).sort((p, q) => Math.abs(p.x - exp) - Math.abs(q.x - exp))[0];
  const hx = exp + c.hand * c.out * K * Math.cos(a), hy = yb + (5 * depth - 4) * K;
  const left = Math.round(hx - r.s / 2), top = Math.round(hy - c.apex * K - r.top);
  const rgba = Buffer.alloc(N * 4), al = new Uint8Array(N);
  for (let y = 0; y < r.s; y++) for (let x = 0; x < r.s; x++) { const X = left + x, Y = top + y; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const q = (y * r.s + x) * 4, o = Y * W + X; rgba[o * 4] = r.data[q]; rgba[o * 4 + 1] = r.data[q + 1]; rgba[o * 4 + 2] = r.data[q + 2]; al[o] = r.data[q + 3]; }
  const far = behind, lid = top + r.top + 30 * K;
  const mask = new Uint8Array(N); if (h) for (const p of h.px) mask[p] = 1;
  const hm = await soft(mask, 1.1 * K);
  const sh = far ? null : await sharp(Buffer.from(al), { raw: { width: W, height: H, channels: 1 } }).blur(9 * K).extractChannel(0).raw().toBuffer();
  for (let p = 0; p < N; p++) {
    const keep = far || (name === "mug" && ((p / W) | 0) < lid) ? 1 - b[p] / 255 : 1 - hm[p] / 255;
    const A = (al[p] / 255) * keep;
    // мягкая тень вещи на одежде рядом с ней
    const q = p - 5 * K * W, S = sh && q >= 0 ? (sh[q] / 255) * 0.22 * (b[p] / 255) * keep * (1 - al[p] / 255) : 0;
    const o = A + S; if (o < 0.012) { rgba[p * 4 + 3] = 0; continue; }
    for (let k = 0; k < 3; k++) rgba[p * 4 + k] = (rgba[p * 4 + k] * A) / o;
    rgba[p * 4 + 3] = Math.round(o * 255);
  }
  return trim(rgba);
}

/** Фото образов: те же вещи в той же руке, что и на обзоре 360. */
async function stills() {
  const file = "public/looks/acc.json", man = JSON.parse(readFileSync(file, "utf8"));
  for (const g of ["f", "m"]) for (const view of ["front", "back"]) for (const coat of ["nocoat", "coat"]) {
    const base = `${g}_${view}_${coat}`;
    const { data: d } = await sharp(`public/looks/${g}_${view}_emerald_${coat}.webp`).removeAlpha().resize(W, H).raw().toBuffer({ resolveWithObject: true });
    const f = { d, cloth: new Float32Array(N) }, hs = hands(f).slice(0, 2), xs = hs.map((h) => h.x).sort((p, q) => p - q);
    const phi = view === "front" ? 0 : 180, b = await soft(body(f), 1.1 * K);
    for (const name of Object.keys(HELD)) {
      const l = await holdLayer(name, phi, phi, hs, b, { cx: (xs[0] + xs[1]) / 2, R: (xs[1] - xs[0]) / 2, yb: Math.max(...hs.map((h) => h.yb)) });
      await sharp(l.buf, { raw: { width: l.w, height: l.h, channels: 4 } }).webp({ quality: 84, alphaQuality: 92, effort: 6 }).toFile(`public/looks/acc/${base}_${name}_silver.webp`);
      man.frames[base][name] = { x: l.x / W, y: l.y / H, w: l.w / W, h: l.h / H };
    }
    console.log(base, "кисти", xs.map((x) => x | 0).join("/"));
  }
  writeFileSync(file, JSON.stringify(man));
}
if (STILLS) { await stills(); process.exit(0); }

const only = process.argv.slice(2).filter((v) => !v.startsWith("--"));
for (const sheet of only.length ? only : Object.keys(TINT)) {
  const fr = [], hs = [], bd = [];
  for (let i = 0; i < FRAMES; i++) { const f = await frame(sheet, i); fr.push(f); hs.push(hands(f)); bd.push(body(f)); }
  // часть роликов снята с поворотом в другую сторону: приводим все к одному (ближняя кисть идёт справа налево),
  // сайт читает такой набор с конца (rev в spin-tint.json), поэтому модель всегда крутится за пальцем одинаково
  const at = (a, b) => { let s = 0, n = 0; for (let i = a; i <= b; i++) if (hs[i][0]) { s += hs[i][0].x; n++; } return s / n; };
  const rev = at(7, 12) < at(24, 29);
  if (rev) for (const l of [fr, hs, bd]) l.splice(1, 71, ...l.slice(1).reverse());
  const meta = JSON.parse(readFileSync("public/looks/spin-tint.json", "utf8"));
  if (rev) meta[sheet].rev = true; else delete meta[sheet].rev;
  writeFileSync("public/looks/spin-tint.json", JSON.stringify(meta));
  if (process.argv.includes("--dir")) { console.log(sheet, rev ? "обратный" : "прямой", at(7, 12) | 0, at(24, 29) | 0); continue; }
  const mid = bd.map((b) => { let s = 0, n = 0; for (let y = 330; y < 520; y += 6) { let l = 0, q = W - 1; while (l < W && !b[y * W + l]) l++; while (q > 0 && !b[y * W + q]) q--; if (q > l) { s += (l + q) / 2; n++; } } return s / n; });
  const c0 = mid.map((_, i) => { let s = 0, n = 0; for (let k = -4; k <= 4; k++) { const w = 5 - Math.abs(k); s += mid[(i + k + FRAMES) % FRAMES] * w; n += w; } return s / n; });
  const { phi, yaw, cx, R, shift } = angles(hs, /^f_tee(_|$)/.test(sheet) ? 0.75 : 0, c0);
  if (process.env.YAW) { console.log(sheet, yaw.filter((_, i) => i % 3 === 0 && i <= 36).map((v) => v | 0).join(" "), "|", shift.filter((_, i) => i % 6 === 0).map((v) => v | 0).join(" ")); if (process.env.YAW === "2") continue; }
  const yb = Math.max(...hs[0].slice(0, 2).map((h) => h.yb));
  const cells = { shopper: [], mug: [], feet: [], ...Object.fromEntries(Object.keys(LANYARD).map((c) => [`lanyard-${c}`, []])) };

  // профиль груди для шнурка: сбоку передний край силуэта, по строкам
  const pi = yaw.findIndex((p) => p >= 88), prof = new Float32Array(H);
  for (let y = 0; y < H; y++) { let x = 0; while (x < W && !bd[pi][y * W + x]) x++; prof[y] = x < W ? cx + shift[pi] - x : 0; }
  const coat = sheet.includes("coat") && !sheet.includes("nocoat"), y0 = (sheet[0] === "f" ? 206 : 200) + (coat ? 6 : /_tee(_|$)/.test(sheet) ? 10 : 0);
  const zf = (y) => { let s = 0; for (let k = -8; k <= 8; k++) s += prof[clamp(Math.round(y) + k, 0, H - 1)]; return clamp(s / 17 + 1, 18, 130); };
  // задняя сторона шеи на виде сбоку
  let xr = W - 1; while (xr > cx + shift[pi] && !bd[pi][(y0 - 9) * W + xr]) xr--;
  const zb = clamp(xr - cx - shift[pi], 18, 60);
  const half0 = new Float32Array(H);
  for (let y = 0; y < H; y++) { let l = 0, r = W - 1; while (l < cx && !bd[0][y * W + l]) l++; while (r > cx && !bd[0][y * W + r]) r--; half0[y] = Math.max(0, (r - l) / 2); }
  const geo = { cx, y0, y1: y0 + 200, neck: sheet[0] === "f" ? 41 : 50, zf, zb, zmax: (y) => Math.max(14, prof[Math.round(y)] + 1), hw: (y) => half0[Math.round(y)] + 1 };

  for (let i = 0; i < FRAMES; i++) {
    const a = (phi[i] * Math.PI) / 180, b = await soft(bd[i], 1.1), wide = await soft(bd[i], 4);
    for (const name of Object.keys(HELD)) cells[name].push(await holdLayer(name, phi[i], yaw[i], hs[i], b, { cx, R, yb, shift: shift[i] }));
    for (const [color, hex] of Object.entries(LANYARD)) {
      const raw = await sharp(Buffer.from(lanyardSvg(yaw[i], { ...geo, cx: cx + shift[i] }, hex))).ensureAlpha().raw().toBuffer();
      // шнур лежит на теле: над плечом и за шеей его не видно (подвес может выступать за силуэт)
      for (let p = 0; p < (geo.y1 - 12) * W; p++) raw[p * 4 + 3] = Math.round(raw[p * 4 + 3] * clamp((wide[p] / 255 - 0.12) / 0.2, 0, 1));
      cells[`lanyard-${color}`].push(trim(raw));
    }
    // сабо: яркость обуви + маска, цвет накладывает сайт; кожа и штанины не красятся
    const { d, cloth, pants } = fr[i], m = new Uint8Array(N);
    for (let p = 1040 * W; p < N; p++) if (bd[i][p] && !isSkin(d, p)) m[p] = 1;
    // у женского набора с футболкой снята тень на полу: она бледная и тонкая, обувь высокая
    const shade = /^f_tee(_|$)/.test(sheet);
    if (shade) for (let p = 1040 * W; p < 1112 * W; p++) if (m[p] && Math.min(d[p * 3], d[p * 3 + 1], d[p * 3 + 2]) > 236) m[p] = 0;
    const tall = new Uint8Array(W);
    for (let x = 0; x < W; x++) { let run = 0; for (let y = 1040; y < H; y++) { run = m[y * W + x] || pants[y * W + x] > 0.5 ? run + 1 : 0; if (run >= 34) tall[x] = 1; } }
    if (shade) for (let p = 1040 * W; p < N; p++) if (m[p]) { const x = p % W; let ok = 0; for (let k = -9; k <= 9; k++) ok |= tall[clamp(x + k, 0, W - 1)]; if (!ok) m[p] = 0; }
    if (shade && (i <= 8 || i >= 64)) { // лицом: между штанинами на полу только тень
      // тень холодная, обувь тёплая: средняя разница синего и красного по столбцу
      const cool = []; for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let y = 1088; y < 1168; y++) { const p = y * W + x; if (m[p] && pants[p] < 0.3) { s += d[p * 3 + 2] - d[p * 3]; n++; } } cool.push(n > 8 ? s / n : 9); }
      const avg = cool.map((_, x) => { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { const v = cool[x + k]; if (v !== undefined && v !== 9) { s += v; n++; } } return n ? s / n : 9; });
      let run = [0, 0]; for (let x = 400, s = -1; x <= 510; x++) { const on = x < 510 && avg[x] > -1.6; if (on && s < 0) s = x; if (!on && s >= 0) { if (x - s > run[1] - run[0]) run = [s, x]; s = -1; } }
      for (let x = run[0]; x < run[1]; x++) for (let y = 1040; y < H; y++) m[y * W + x] = 0;
      // снаружи тень лежит выше подошвы: столбцы, где окраска кончается заметно выше низа своей туфли, не обувь
      const low = (x) => { for (let y = H - 1; y >= 1040; y--) if (m[y * W + x] && pants[y * W + x] < 0.3) return y; return 0; };
      const bot = Array.from({ length: W }, (_, x) => low(x)), sole = [Math.max(...bot.slice(0, 450)), Math.max(...bot.slice(450))];
      for (let x = 0; x < W; x++) if (bot[x] && (x < 400 || x > 510) && bot[x] < sole[x < 450 ? 0 : 1] - (avg[x] > -2.2 ? 12 : 34)) for (let y = 1060; y < H; y++) m[y * W + x] = 0;
      // край после среза скругляем, чтобы носок не был прямоугольным
      const R0 = 30;
      for (const [edge, dir] of [[run[0] - 1, -1], [run[1], 1]]) for (let k = 0; k < R0; k++) {
        const x = edge + dir * k, b = low(x), cut = R0 - Math.sqrt(R0 * R0 - (R0 - k) ** 2);
        for (let y = Math.ceil(b - cut); y <= b; y++) m[y * W + x] = 0;
      }
    }
    const fm = await soft(m, 0.9), rgba = Buffer.alloc(N * 4);
    for (let p = 1040 * W; p < N; p++) {
      const A = clamp((fm[p] / 255 - 0.35) / 0.4, 0, 1) * (1 - Math.max(pants[p], cloth[p])) * clamp((((p / W) | 0) - 1040) / 12, 0, 1);
      if (A < 0.01) continue;
      const v = clamp((0.2126 * d[p * 3] + 0.7152 * d[p * 3 + 1] + 0.0722 * d[p * 3 + 2]) / 232, 0, 1.08);
      rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = Math.round((v / 1.08) * 255); rgba[p * 4 + 3] = Math.round(A * 255);
    }
    cells.feet.push(trim(rgba));
  }
  let bytes = 0; const sz = [];
  for (const [name, c] of Object.entries(cells)) { const b = await atlas(sheet, name, c); bytes += b; sz.push(`${name} ${(b / 1024) | 0}`); }
  console.log(sheet, `cx ${cx.toFixed(0)} R ${R.toFixed(0)}`, `${(bytes / 1e6).toFixed(2)} МБ`, sz.join(", "));
}
