#!/usr/bin/env node
/**
 * Фигуры лукбука на главной: кадр образа + слои вещей одной картинкой, чтобы карусель двигала шесть файлов,
 * а не десятки слоёв. Образы: src/site/lookbook-data.json. Поля кадра по бокам срезаны (CROP), фон доведён до чистого белого.
 *   node tools/looks/lookbook.mjs  -> public/lookbook/{id}.webp (675×1500) и -sm (360×800)
 */
import { mkdirSync, readFileSync } from "node:fs";
import sharp from "sharp";

const CROP = [0.2, 0.8], W = 1600, H = 2133;
const acc = JSON.parse(readFileSync("public/looks/acc.json", "utf8"));
const looks = JSON.parse(readFileSync("src/site/lookbook-data.json", "utf8"));
mkdirSync("public/lookbook", { recursive: true });
for (const l of looks) {
  const base = `${l.g}_front_${/_coat/.test(l.frame) ? "coat" : "nocoat"}`;
  const layers = [];
  for (const slot of ["feet", "hand", "neck", "head"]) {
    const [slug, color] = (l.items[slot] ?? "").split("."), r = slug && acc.frames[base][slug];
    if (!slug) continue;
    if (!r || !acc.colors[slug].includes(color)) throw new Error(`${l.id}: нет слоя ${slug}.${color}`);
    const left = Math.round(r.x * W), top = Math.round(r.y * H);
    const w = Math.min(W - left, Math.round(r.w * W)), h = Math.min(H - top, Math.round(r.h * H));
    layers.push({ input: await sharp(`public/looks/acc/${base}_${slug}_${color}.webp`).resize(w, h, { fit: "fill" }).png().toBuffer(), left, top });
  }
  const full = await sharp(`public/looks/${l.frame}.webp`).resize(W, H, { fit: "fill" }).composite(layers).removeAlpha().raw().toBuffer();
  for (let i = 0; i < W * H * 3; i += 3) if (Math.min(full[i], full[i + 1], full[i + 2]) >= 250) full[i] = full[i + 1] = full[i + 2] = 255;
  // тень под ногами есть не у всех баз и обрезается краем: убираем, мягкую общую тень рисует вёрстка
  const f = acc.frames[base].sabo;
  for (let y = Math.round(H * 0.88); y < H; y++) for (let x = 0; x < W; x++) if (x < f.x * W || x > (f.x + f.w) * W) full.fill(255, (y * W + x) * 3, (y * W + x) * 3 + 3);
  const png = await sharp(full, { raw: { width: W, height: H, channels: 3 } }).extract({ left: Math.round(W * CROP[0]), top: 0, width: Math.round(W * (CROP[1] - CROP[0])), height: H }).png().toBuffer();
  await sharp(png).resize({ height: 1500 }).webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(`public/lookbook/${l.id}.webp`);
  await sharp(png).resize({ height: 800 }).webp({ quality: 80, effort: 6, smartSubsample: true }).toFile(`public/lookbook/${l.id}-sm.webp`);
}
console.log("готово:", looks.length);
