#!/usr/bin/env node
/**
 * Сборка фото образов для примерочной.
 *   assets/looks/raw/{f|m}_{front|back}_{navy|blue|emerald|white|lightblue|pink}_{coat|nocoat}[_pants-{цвет брюк}].jpg
 *   -> public/looks/{key}.webp (1600x2133, q82), public/looks/{key}-m.webp (800x1067, q82),
 *      LQIP 24 px (data: URI) и public/looks/manifest.json.
 * Файлы с другим именем пропускаются с предупреждением. Устаревшие webp в public/looks удаляются.
 *
 *   node tools/looks/build.mjs
 *   node tools/looks/build.mjs --only=_coat_tee-     только файлы с этой подстрокой: остальные кадры и манифест
 *                                                    сохраняются (исходники *_pants-* в git не лежат, полная сборка
 *                                                    без них удалила бы готовые кадры)
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "../..");
const RAW = path.join(ROOT, "assets/looks/raw");
const OUT = path.join(ROOT, "public/looks");
const KEY = /^(f|m)_(front|back)_(navy|blue|emerald|white|lightblue|pink)_(coat|nocoat)(?:_tee-(white|grey|blue)|_pants-(navy|blue|emerald|white|lightblue|pink))?$/;
const SIZES = { full: [1600, 2133], mobile: [800, 1067] };
const QUALITY = 82;
const BG = { r: 255, g: 255, b: 255 };

const t0 = Date.now();
mkdirSync(OUT, { recursive: true });
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const files = readdirSync(RAW).filter((f) => /\.jpe?g$/i.test(f) && (!only || f.includes(only))).sort();
const manifest = [];
// acc.json и spin.json пишет build-extra.mjs: их не трогаем, даже если исходников слоёв нет в этой копии
const keep = new Set(["manifest.json", "acc.json", "spin.json"]);

for (const file of files) {
  const key = file.replace(/\.jpe?g$/i, "");
  const m = KEY.exec(key);
  if (!m) { console.warn(`пропуск: ${file} (имя не по схеме {f|m}_{front|back}_{цвет}_{coat|nocoat})`); continue; }
  const [, gender, view, suitColor, coat, tee, pants] = m;
  const src = path.join(RAW, file);
  // contain: кадр не обрезается, поля добиваются белым (фон съёмки)
  const fit = (w, h) => sharp(src).rotate().resize(w, h, { fit: "contain", background: BG }).flatten({ background: BG });
  await fit(...SIZES.full).webp({ quality: QUALITY }).toFile(path.join(OUT, `${key}.webp`));
  await fit(...SIZES.mobile).webp({ quality: QUALITY }).toFile(path.join(OUT, `${key}-m.webp`));
  const lqip = await sharp(src).rotate().resize(24, 32, { fit: "contain", background: BG }).flatten({ background: BG }).webp({ quality: 40 }).toBuffer();
  keep.add(`${key}.webp`).add(`${key}-m.webp`);
  manifest.push({
    key, gender, view, suitColor, coat: coat === "coat", tee: tee ?? null, ...(pants ? { pants } : {}),
    src: `/looks/${key}.webp`, srcMobile: `/looks/${key}-m.webp`,
    // LQIP нужен только до первого кадра; у кадров «верх и брюки разных цветов» он не хранится (манифест в JS-бандле)
    ...(pants ? {} : { lqip: `data:image/webp;base64,${lqip.toString("base64")}` }),
  });
  console.log("ok", key);
}

if (only) {
  const fresh = new Set(manifest.map((f) => f.key));
  for (const f of JSON.parse(readFileSync(path.join(OUT, "manifest.json"), "utf8"))) if (!fresh.has(f.key)) manifest.push(f);
  manifest.sort((a, b) => (a.key < b.key ? -1 : 1));
} else {
  // полная сборка: не даём молча удалить готовые кадры, исходников которых нет в этой копии
  const lost = readdirSync(OUT).filter((f) => /\.webp$/.test(f) && !keep.has(f));
  if (lost.length > 40 && !process.argv.includes("--prune")) {
    console.error(`нет исходников для ${lost.length} готовых файлов (например, ${lost[0]}): соберите точечно (--only=...) или подтвердите удаление (--prune)`);
    process.exit(1);
  }
}

// подпапки (spin, acc) собираются своими скриптами и не трогаются
if (!only) for (const f of readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name)) if (!keep.has(f)) { rmSync(path.join(OUT, f)); console.log("удалён устаревший", f); }
writeFileSync(path.join(OUT, "manifest.json"), "[\n" + manifest.map((f) => JSON.stringify(f)).join(",\n") + "\n]\n");
console.log(`кадров: ${manifest.length}, ${((Date.now() - t0) / 1000).toFixed(1)} с -> public/looks/manifest.json`);
