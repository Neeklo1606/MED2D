#!/usr/bin/env node
/**
 * Кадры первого экрана «Полотно»: node tools/hero/build.mjs [папка с роликами = assets/hero/v9] [--per=50]
 *  Ролики идут по имени файла, стык в стык: последний кадр каждого — первый кадр следующего.
 *  d: 1920×1080 (кадр целиком), m: 900×1200 (вырез 3:4, середина выреза едет по CX).
 *  cloth: последний кадр (ткань во весь экран) в остальных цветах коллекции, краска как на фото образов (recolor.mjs).
 *  Пишет public/hero/{d,m}/NNN.webp, public/hero/cloth/<d|m>-<цвет>.webp, public/hero/hero.json (v+1: обновить кеш).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

const args = process.argv.slice(2), dir = args.find((a) => !a.startsWith("--")) ?? "assets/hero/v9";
const PER = Number(args.find((a) => a.startsWith("--per="))?.split("=")[1] ?? 50);
const W = 1920, H = 1080;
/** Середина телефонного выреза (доля ширины) на остановках: общий план, портрет, сумка, ткань. */
const CX = [0.735, 0.74, 0.7, 0.6];
const CLOTH = { blue: "#2738A2", emerald: "#244F56", lightblue: "#81A1D2", pink: "#E5B2BB", white: "#F4F4F2" };

const clips = readdirSync(dir).filter((f) => f.endsWith(".mp4")).sort();
const tmp = mkdtempSync(path.join(tmpdir(), "hero-"));
const list = [];
for (const [c, f] of clips.entries()) {
  const raw = path.join(tmp, String(c)); mkdirSync(raw);
  execFileSync("ffmpeg", ["-v", "error", "-i", path.join(dir, f), "-vf", `scale=${W}:${H}:flags=lanczos,unsharp=5:5:0.35:5:5:0`, "-fps_mode", "passthrough", path.join(raw, "%04d.png")]);
  const src = readdirSync(raw).sort(), n = src.length;
  // первый кадр ролика повторяет последний предыдущего
  for (let k = c ? 1 : 0; k <= PER; k++) list.push({ file: path.join(raw, src[Math.round((k / PER) * (n - 1))]), at: c + k / PER });
}

/**
 * Генератор оставил на ткани у кружки пятнышко телесного цвета: небольшие пятна кожи, со всех сторон окружённые
 * тёмной тканью, закрашиваем её же текстурой (сдвиг вправо).
 */
function despeck(d) {
  const skin = new Uint8Array(W * H), seen = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { const r = d[i * 3], b = d[i * 3 + 2]; if (r > 70 && r > b + 4) skin[i] = 1; }
  const dark = (i) => i >= 0 && i < W * H && d[i * 3] < 75 && d[i * 3 + 2] > d[i * 3] + 15;
  let fixed = 0;
  for (let s = 0; s < W * H; s++) {
    if (!skin[s] || seen[s]) continue;
    const st = [s], px = []; seen[s] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (st.length) {
      const i = st.pop(), x = i % W, y = (i / W) | 0; px.push(i);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && skin[j] && !seen[j]) { seen[j] = 1; st.push(j); }
    }
    if (px.length < 12 || px.length > 900 || x1 - x0 > 45 || y1 - y0 > 45) continue;
    const my = (y0 + y1) >> 1, mx = (x0 + x1) >> 1;
    // справа, сверху и снизу ткань; слева может стоять кружка
    if (![my * W + x1 + 12, my * W + x1 + 30, (y0 - 12) * W + mx, (y1 + 12) * W + mx].every(dark)) continue;
    const pad = 7, sh = x1 - x0 + pad * 2 + 6;
    for (let y = y0 - pad; y <= y1 + pad; y++) for (let x = x0 - pad; x <= x1 + pad; x++) {
      if (x < 0 || y < 0 || x + sh >= W || y >= H) continue;
      const i = y * W + x, e = Math.max(x0 - x, x - x1, y0 - y, y - y1, 0), k = Math.min(1, (pad + 1 - e) / pad);
      if (x < x0 && !dark(i) && !skin[i] && d[i * 3] > 85) continue; // край кружки не трогаем
      for (let c = 0; c < 3; c++) d[i * 3 + c] = d[i * 3 + c] * (1 - k) + d[(i + sh) * 3 + c] * k;
    }
    fixed++;
  }
  return fixed;
}

/** --cloth: пересобрать только ткань в других цветах. */
const ONLY_CLOTH = args.includes("--cloth");
const out = path.resolve("public/hero");
for (const k of ONLY_CLOTH ? ["cloth"] : ["d", "m", "cloth"]) { rmSync(path.join(out, k), { recursive: true, force: true }); mkdirSync(path.join(out, k), { recursive: true }); }
const cropW = Math.round((H * 3) / 4);
const crop = (at) => { const k = Math.min(CX.length - 2, Math.floor(at)), u = at - k, e = u * u * (3 - 2 * u), cx = CX[k] + (CX[k + 1] - CX[k]) * e; return Math.max(0, Math.min(W - cropW, Math.round(cx * W - cropW / 2))); };
let specks = 0, last;
for (const [i, { file, at }] of list.entries()) {
  if (ONLY_CLOTH && i < list.length - 1) continue;
  const d = await sharp(file).removeAlpha().raw().toBuffer(), name = `${String(i).padStart(3, "0")}.webp`;
  specks += despeck(d);
  last = d;
  if (ONLY_CLOTH) break;
  const img = () => sharp(d, { raw: { width: W, height: H, channels: 3 } });
  const opt = { quality: i === 0 ? 84 : 76, effort: 5, smartSubsample: true };
  await img().webp(opt).toFile(path.join(out, "d", name));
  await img().extract({ left: crop(at), top: 0, width: cropW, height: H }).resize(900, 1200, { kernel: "lanczos3" }).webp(opt).toFile(path.join(out, "m", name));
}

// ткань в других цветах: яркость складок относительно средней, тёмные складки светлой ткани мягче
let mean = 0; const lum = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) { lum[i] = 0.2126 * last[i * 3] + 0.7152 * last[i * 3 + 1] + 0.0722 * last[i * 3 + 2]; mean += lum[i] / (W * H); }
for (const [name, hex] of Object.entries(CLOTH)) {
  const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), L = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  const amp = 1 - 0.62 * L, buf = Buffer.alloc(W * H * 3); // у светлой ткани контраст складок ниже
  for (let i = 0; i < W * H; i++) { const s = Math.max(0.3, 1 + (lum[i] / mean - 1) * amp * 0.85) * (L > 0.9 ? 0.9 : L > 0.5 ? 0.95 : 0.86); for (let c = 0; c < 3; c++) buf[i * 3 + c] = Math.min(252, rgb[c] * s); }
  const img = () => sharp(buf, { raw: { width: W, height: H, channels: 3 } });
  await img().webp({ quality: 80, effort: 5, smartSubsample: true }).toFile(path.join(out, "cloth", `d-${name}.webp`));
  await img().extract({ left: crop(CX.length - 1), top: 0, width: cropW, height: H }).resize(900, 1200).webp({ quality: 80, effort: 5, smartSubsample: true }).toFile(path.join(out, "cloth", `m-${name}.webp`));
}

const prev = JSON.parse(readFileSync(path.join(out, "hero.json"), "utf8")), v = Math.max(prev.d?.v ?? 1, prev.m?.v ?? 1) + 1;
writeFileSync(path.join(out, "hero.json"), JSON.stringify({ d: { count: list.length, w: W, h: H, v }, m: { count: list.length, w: 900, h: 1200, v }, stops: clips.reduce((s, _, i) => [...s, (i + 1) * PER], [0]) }) + "\n");
rmSync(tmp, { recursive: true, force: true });
console.log(`готово: ${list.length} кадров, v${v}, убрано пятен: ${specks}`);
