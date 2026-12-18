#!/usr/bin/env node
/**
 * Исходные кадры для видео 360 с головным убором: кадр образа (без халата) + слой шапочки/докерки в цвет костюма.
 *   node tools/looks/spin-src-head.mjs  ->  assets/looks/spin/src/<g>_<view>_<color>_<cap|dokerka>.jpg
 * Убор не в цвет костюма (белый убор к цветным костюмам — самое частое сочетание):
 *   node tools/looks/spin-src-head.mjs mix  ->  assets/looks/spin/src/<g>_<view>_<костюм>_<убор>-<цвет убора>.jpg
 */
import { mkdirSync, readFileSync } from "node:fs";
import sharp from "sharp";

const acc = JSON.parse(readFileSync("public/looks/acc.json", "utf8"));
const out = "assets/looks/spin/src";
mkdirSync(out, { recursive: true });
const COLORS = ["navy", "blue", "emerald", "white", "lightblue", "pink"];
const MIX = [["navy", "cap", "white"], ["blue", "cap", "white"], ["emerald", "cap", "white"], ["navy", "dokerka", "white"], ["blue", "dokerka", "white"]];
const mix = process.argv[2] === "mix";
const jobs = [];
for (const g of ["f", "m"]) for (const view of ["front", "back"]) {
  if (mix) for (const [color, head, hc] of MIX) jobs.push([g, view, color, head, hc]);
  else for (const color of COLORS) for (const head of ["cap", "dokerka"]) jobs.push([g, view, color, head, color]);
}
for (const [g, view, color, head, hc] of jobs) {
  const base = `public/looks/${g}_${view}_${color}_nocoat.webp`;
  const { width: W, height: H } = await sharp(base).metadata();
  const r = acc.frames[`${g}_${view}_nocoat`][head];
  const layer = await sharp(`public/looks/acc/${g}_${view}_nocoat_${head}_${hc}.webp`).resize(Math.round(r.w * W), Math.round(r.h * H), { fit: "fill" }).png().toBuffer();
  await sharp(base).flatten({ background: "#ffffff" }).composite([{ input: layer, left: Math.round(r.x * W), top: Math.round(r.y * H) }]).jpeg({ quality: 92 }).toFile(`${out}/${g}_${view}_${color}_${head}${hc === color ? "" : `-${hc}`}.jpg`);
}
console.log("ok");
