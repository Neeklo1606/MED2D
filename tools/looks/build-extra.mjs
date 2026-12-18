#!/usr/bin/env node
/**
 * Файлы сайта для примерочной сверх кадров образов:
 * 1) слои аксессуаров: assets/looks/acc/out/*.png -> public/looks/acc/*.webp + public/looks/acc.json
 *    (рамка слоя в долях кадра 3:4; ключ кадра без цвета: f_front_nocoat);
 * 2) обзор 360: assets/looks/spin/<g>_<coat>/c/sNN_<color>_<coat>.jpg -> public/looks/spin/<g>_<coat>_<color>/NN.webp
 *    (поверх: видео-обзоры assets/looks/spin72/<ключ>, в т.ч. футболка <g>_tee-<цвет>_<брюки> и уборы <g>_nocoat_<цвет>_<cap|dokerka>)
 *    + public/looks/spin.json.
 *   node tools/looks/build-extra.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const SCALE = 1600 / 1800; // кадры образов на сайте 1600 px шириной, базы 1800
const accIn = "assets/looks/acc/out", accOut = "public/looks/acc";
// исходники слоёв (assets/looks/acc/out) не в git: без них слои на сайте не трогаем
if (existsSync(accIn)) {
rmSync(accOut, { recursive: true, force: true });
mkdirSync(accOut, { recursive: true });
const acc = {};
for (const f of readdirSync(accIn).filter((f) => f.endsWith(".json"))) {
  const key = f.replace(/_(all|dokerka)\.json$/, "");
  Object.assign((acc[key] ??= {}), JSON.parse(readFileSync(path.join(accIn, f), "utf8")));
}
const pngs = readdirSync(accIn).filter((f) => f.endsWith(".png"));
await Promise.all(pngs.map(async (f) => {
  const { width } = await sharp(path.join(accIn, f)).metadata();
  await sharp(path.join(accIn, f)).resize(Math.round(width * SCALE)).webp({ quality: 84, alphaQuality: 90, effort: 5 }).toFile(path.join(accOut, f.replace(/\.png$/, ".webp")));
}));
// цвета каждой вещи по файлам
const colors = {};
for (const f of pngs) { const m = f.match(/^[fm]_(?:front|back)_(?:coat|nocoat)_([a-z]+)_([a-z]+)\.png$/); if (m) (colors[m[1]] ??= new Set()).add(m[2]); }
writeFileSync("public/looks/acc.json", JSON.stringify({ colors: Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, [...v].sort()])), frames: acc }));
console.log(`acc: ${pngs.length} layers, ${Object.keys(acc).length} frames`);
} else console.log("acc: нет assets/looks/acc/out, слои не пересобираю");

const spinIn = "assets/looks/spin", spinOut = "public/looks/spin";
rmSync(spinOut, { recursive: true, force: true });
const spin = {};
for (const look of readdirSync(spinIn).filter((d) => /^[fm]_(coat|nocoat)$/.test(d) && existsSync(path.join(spinIn, d, "c")))) {
  const dir = path.join(spinIn, look, "c");
  const files = readdirSync(dir).filter((f) => f.endsWith(".jpg"));
  for (const f of files) {
    const [, n, color] = f.match(/^s(\d+)_([a-z]+)_/);
    const out = path.join(spinOut, `${look}_${color}`);
    mkdirSync(out, { recursive: true });
    await sharp(path.join(dir, f)).resize(720, 960).webp({ quality: 74, effort: 5 }).toFile(path.join(out, `${n}.webp`));
    spin[`${look}_${color}`] = Math.max(spin[`${look}_${color}`] ?? 0, Number(n) + 1);
  }
}
// сочетания, снятые отдельным видео (tools/looks/spin-half.mjs, 72 кадра 900x1200): заменяют перекраску
const fullIn = "assets/looks/spin72";
for (const key of existsSync(fullIn) ? readdirSync(fullIn).filter((d) => /^[fm]_(?:(?:coat|nocoat)_[a-z]+(?:_(?:cap|dokerka)(?:-[a-z]+)?)?|tee-[a-z]+_[a-z]+)$/.test(d)) : []) {
  const files = readdirSync(path.join(fullIn, key)).filter((f) => /^\d+\.png$/.test(f)).sort();
  const out = path.join(spinOut, key);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // q74 + effort 6: кадр ~12 КБ вместо ~15 (на глаз без разницы, фон белый); 72 кадра ≈ 0,9 МБ на сочетание
  await Promise.all(files.map((f) => sharp(path.join(fullIn, key, f)).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(path.join(out, f.replace(".png", ".webp")))));
  spin[key] = files.length;
}
writeFileSync("public/looks/spin.json", JSON.stringify(Object.fromEntries(Object.entries(spin).sort())));
console.log(`spin: ${Object.keys(spin).length} sequences`);
