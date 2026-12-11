#!/usr/bin/env node
/**
 * Маска для замены медицинского верха футболкой: торс и рукава от основания шеи до бёдер.
 * Лицо, кисти, брюки и обувь в маску не входят. Рамка считается по фигуре на базе
 * (как ручная маска для f_front_nocoat, по которой проверено качество правки).
 *   node tools/looks/tee-mask.mjs            -> assets/looks/tshirt/mask_<base>.png для всех 8 баз
 */
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const IN = "assets/looks/base", OUT = "assets/looks/tshirt";
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(IN).filter((x) => /^[fm]_(front|back)_(coat|nocoat)\.jpg$/.test(x))) {
  const { data, info } = await sharp(path.join(IN, f)).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const ink = (x, y) => data[y * W + x] < 232;
  let y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x += 3) if (ink(x, y)) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const FH = y1 - y0, yw = Math.round(y0 + FH * 0.45);
  let a = W, b = 0;
  for (let x = 0; x < W; x++) if (ink(x, yw)) { if (x < a) a = x; if (x > b) b = x; }
  const rect = { x0: Math.max(0, a - 150), x1: Math.min(W, b + 150), y0: Math.round(y0 + FH * 0.18), y1: Math.round(y0 + FH * 0.51) };
  const svg = `<svg width="${W}" height="${H}"><rect width="100%" height="100%" fill="black"/><rect x="${rect.x0}" y="${rect.y0}" width="${rect.x1 - rect.x0}" height="${rect.y1 - rect.y0}" fill="white"/></svg>`;
  const out = path.join(OUT, `mask_${f.replace(".jpg", ".png")}`);
  await sharp(Buffer.from(svg)).greyscale().png().toFile(out);
  console.log("ok", out, rect);
}
