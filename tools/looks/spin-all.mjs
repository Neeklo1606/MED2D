#!/usr/bin/env node
/**
 * Все видео сочетаний assets/looks/spin/video/<g>_<coat>_<color>.mp4 -> assets/looks/spin72/<key>/NN.png
 * (полоборота + зеркало, см. spin-half.mjs). Готовые пропускаются; --force пересобирает.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const force = process.argv.includes("--force");
const dir = "assets/looks/spin/video";
// кадр, где модель стоит спиной, проверенный глазами (иначе ищется автоматически)
const backs = existsSync(path.join(dir, "back.json")) ? JSON.parse(readFileSync(path.join(dir, "back.json"), "utf8")) : {};
for (const f of readdirSync(dir).filter((x) => /^[fm]_(?:(?:coat|nocoat)_[a-z]+|tee-[a-z]+_[a-z]+|teecoat|(?:no)?coat_[a-z]+_(?:cap|dokerka)(?:-[a-z]+)?)\.mp4$/.test(x))) {
  const key = f.replace(".mp4", ""), out = path.join("assets/looks/spin72", key);
  if (!force && existsSync(path.join(out, "71.png"))) continue;
  execFileSync("node", ["tools/looks/spin-half.mjs", path.join(dir, f), out, "72", ...(backs[key] ? [String(backs[key])] : [])], { stdio: "inherit" });
  // шапочка под халатом: сетку сзади, которой у товара нет, заменить тканью (сразу после нарезки, один раз)
  if (key === "f_coat_pink_cap") execFileSync("node", ["tools/looks/spin-cap-fix.mjs", key], { stdio: "inherit" });
  // мужская шапочка под халатом: щель сбоку от пряди волос и моргание
  if (key === "m_coat_pink_cap") execFileSync("node", ["tools/looks/spin-cap-seam.mjs", key], { stdio: "inherit" });
}
