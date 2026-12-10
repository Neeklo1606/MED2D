/**
 * Базовые кадры Ж из фото-модели (public/photo-model/f) для конвейера перекраски:
 * верх светло-розовый, брюки светло-голубые, белый фон, 1800x2400.
 *   node tools/looks/make-f-base.mjs  -> assets/looks/base/f_{front,back}_nocoat.jpg
 */
import sharp from "sharp"; import path from "node:path"; import { mkdirSync } from "node:fs";
const ROOT = path.resolve(import.meta.dirname, "../.."); const SRC = path.join(ROOT, "public/photo-model/f"); const W = 1800, H = 2400, FH = 2256;
mkdirSync(path.join(ROOT, "assets/looks/base"), { recursive: true });
for (const view of ["front", "back"]) {
const meta = await sharp(`${SRC}/${view}.webp`).metadata(); const h = FH, w = Math.round(meta.width * h / meta.height);
const up = (f) => sharp(path.join(SRC, f)).resize(w, h).png().toBuffer();
let fig = await up(`${view}.webp`);
for (const [part, hex] of [["bottom", "#BFD6EE"], ["top", "#F2C6CF"]]) {
  fig = await sharp(fig).composite([{ input: await up(`${view}-${part}-shade.webp`) }]).png().toBuffer();
  const mask = await sharp(`${SRC}/${view}-${part}-mask.png`).resize(w, h).extractChannel("alpha").toBuffer();
  const col = await sharp({ create: { width: w, height: h, channels: 3, background: hex } }).joinChannel(mask).png().toBuffer();
  fig = await sharp(fig).composite([{ input: col, blend: "multiply" }]).png().toBuffer();
}
await sharp({ create: { width: W, height: H, channels: 3, background: "#fff" } }).composite([{ input: fig, left: (W - w) >> 1, top: H - h - 48 }]).jpeg({ quality: 92 }).toFile(path.join(ROOT, `assets/looks/base/f_${view}_nocoat.jpg`));
console.log("ok", view);
}
