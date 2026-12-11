#!/usr/bin/env node
/** Превью: кадр образа + слои аксессуаров. node tools/looks/acc-preview.mjs <frame.jpg> <accDir> <key> <out.jpg> item:color ... */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
const [frame, dir, key, out, ...picks] = process.argv.slice(2);
const { width: W, height: H } = await sharp(frame).metadata();
const meta = {};
for (const m of ["all", "dokerka"]) { const f = path.join(dir, `${key}_${m}.json`); if (existsSync(f)) Object.assign(meta, JSON.parse(readFileSync(f, "utf8"))); }
const layers = [];
for (const p of picks) {
  const [it, c] = p.split(":"); const r = meta[it]; if (!r) continue;
  layers.push({ input: await sharp(path.join(dir, `${key}_${it}_${c}.png`)).toBuffer(), left: Math.round(r.x * W), top: Math.round(r.y * H) });
}
const full = await sharp(frame).composite(layers).png().toBuffer();
await sharp(full).resize(900).jpeg({ quality: 88 }).toFile(out);
