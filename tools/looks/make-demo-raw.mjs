#!/usr/bin/env node
/**
 * Временные исходники для демо примерочной, пока нет съёмки образов.
 * Берёт фото-модель Ж (public/photo-model/f: фото, слои тени и маски, см. tools/photo-model)
 * и перекрашивает верх и брюки в 6 цветов ткани: f_{front|back}_{color}_nocoat.jpg.
 * Мужских кадров и кадров с халатом здесь нет: их даст только съёмка.
 *
 *   node tools/looks/make-demo-raw.mjs            # не трогает уже лежащие в raw файлы
 *   node tools/looks/make-demo-raw.mjs --force    # перезаписать
 */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SRC = path.join(ROOT, "public/photo-model/f");
const OUT = path.join(ROOT, "assets/looks/raw");
const force = process.argv.includes("--force");

// HEX как в src/catalog/data.ts (green = darkgreen каталога)
const COLORS = { navy: "#1F2B5F", blue: "#2738A2", emerald: "#244F56", green: "#28382E", lightblue: "#81A1D2", pink: "#E5B2BB" };
const W = 1800, H = 2400; // 3:4, с запасом над 1600x2133
const FIG_H = Math.round(H * 0.94);

async function recolorPart(view, part, hex, w, h) {
  // цвет, вырезанный маской части; затем multiply по слою тени (как в PhotoRenderer)
  const mask = await sharp(path.join(SRC, `${view}-${part}-mask.png`)).resize(w, h).extractChannel("alpha").toBuffer();
  const color = await sharp({ create: { width: w, height: h, channels: 3, background: hex } }).joinChannel(mask).png().toBuffer();
  return color;
}

async function render(view, hex) {
  const meta = await sharp(path.join(SRC, `${view}.webp`)).metadata();
  const h = FIG_H, w = Math.round((meta.width * h) / meta.height);
  const up = (f) => sharp(path.join(SRC, f)).resize(w, h, { kernel: "lanczos3" }).png().toBuffer();
  let fig = await up(`${view}.webp`);
  for (const part of ["bottom", "top"]) {
    const shade = await up(`${view}-${part}-shade.webp`);
    fig = await sharp(fig).composite([{ input: shade }]).png().toBuffer();
    fig = await sharp(fig).composite([{ input: await recolorPart(view, part, hex, w, h), blend: "multiply" }]).png().toBuffer();
  }
  return sharp({ create: { width: W, height: H, channels: 3, background: "#ffffff" } })
    .composite([{ input: fig, left: Math.round((W - w) / 2), top: H - h - Math.round(H * 0.02) }])
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
}

mkdirSync(OUT, { recursive: true });
let n = 0;
for (const view of ["front", "back"]) {
  for (const [name, hex] of Object.entries(COLORS)) {
    const file = path.join(OUT, `f_${view}_${name}_nocoat.jpg`);
    if (existsSync(file) && !force) continue;
    await sharp(await render(view, hex)).toFile(file);
    n++;
    console.log("raw", path.relative(ROOT, file));
  }
}
console.log(`демо-исходников записано: ${n}`);
