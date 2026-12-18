// Кадры кругового обзора товара → public/products/<slug>/spin/<color>/NN.webp + public/products/spin.json.
// Источник: PNG-кадры с прозрачным фоном (glb-turntable.mjs) в одном цвете; остальные цвета перекрашиваются
// по среднему цвету студийного фото main-<color>.webp (сохраняем светотень исходника, меняем тон).
// node tools/products/spin-build.mjs <slug> <framesDir> <srcColor> [colors...]
import sharp from "sharp";
import { readdirSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const OUT = 800, Q = 78;
const [slug, dir, srcColor, ...colors] = process.argv.slice(2);
const root = path.resolve(new URL("../..", import.meta.url).pathname);
let files = readdirSync(dir).filter((f) => f.endsWith(".png")).sort();
// SPIN_START=k: начать обзор с k-го кадра, чтобы первый кадр совпадал с ракурсом главного фото
const startAt = Number(process.env.SPIN_START || 0); files = [...files.slice(startAt), ...files.slice(0, startAt)];
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const enc = (v) => { v = Math.max(0, Math.min(1, v)); return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); };
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Средний цвет вещи на студийном фото (без белого фона), линейный RGB. */
async function photoColor(c) {
  const f = path.join(root, "public/products", slug, `main-${c}.webp`);
  const { data } = await sharp(f).resize(200, 200).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0, R = 0, G = 0, B = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.min(r, g, b) > 238) continue; // фон
    if (slug === "lanyard" && Math.min(r, g, b) > 140) continue; // карабин и кармашек
    if (Math.max(r, g, b) - Math.min(r, g, b) < 6 && r > 200 && c !== "white" && c !== "grey" && c !== "silver") continue;
    n++; R += lin(r); G += lin(g); B += lin(b);
  }
  return [R / n, G / n, B / n];
}

// общая рамка по всем кадрам
let box = null;
for (const f of files) {
  const { info } = await sharp(path.join(dir, f)).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
  const l = -info.trimOffsetLeft, t = -info.trimOffsetTop, r = l + info.width, b = t + info.height;
  box = box ? [Math.min(box[0], l), Math.min(box[1], t), Math.max(box[2], r), Math.max(box[3], b)] : [l, t, r, b];
}
const meta = await sharp(path.join(dir, files[0])).metadata();
const side = Math.round(Math.max(box[2] - box[0], box[3] - box[1]) * 1.08);
const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
const ext = { left: Math.round(cx - side / 2), top: Math.round(cy - side / 2), width: side, height: side };
const pad = { left: Math.max(0, -ext.left), top: Math.max(0, -ext.top), right: Math.max(0, ext.left + side - meta.width), bottom: Math.max(0, ext.top + side - meta.height) };

const list = colors.length ? colors : [srcColor];
/** Средний цвет вещи на отрендеренном кадре (линейный RGB): от него считаем светотень. */
async function renderColor() {
  const { data } = await sharp(path.join(dir, files[0])).resize(300, 300).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0, R = 0, G = 0, B = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    if (slug === "lanyard" && lum(lin(data[i]), lin(data[i + 1]), lin(data[i + 2])) > 0.6) continue;
    n++; R += lin(data[i]); G += lin(data[i + 1]); B += lin(data[i + 2]);
  }
  return [R / n, G / n, B / n];
}
const src = await renderColor();
const manifestPath = path.join(root, "public/products/spin.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
for (const c of list) {
  const tgt = process.env.SPIN_KEEP === c ? null : await photoColor(c);
  const out = path.join(root, "public/products", slug, "spin", c);
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  let i = 0;
  for (const f of files) {
    let img = sharp(path.join(dir, f)).extend({ ...pad, background: { r: 0, g: 0, b: 0, alpha: 0 } });
    img = sharp(await img.toBuffer()).extract({ left: ext.left + pad.left, top: ext.top + pad.top, width: side, height: side }).resize(OUT, OUT);
    let { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (tgt) {
      const ls = lum(...src), lt = lum(...tgt);
      for (let k = 0; k < data.length; k += 4) {
        if (!data[k + 3]) continue;
        const r = lin(data[k]), g = lin(data[k + 1]), b = lin(data[k + 2]);
        const L = lum(r, g, b);
        if (slug === "lanyard" && L > ls * 2.2) continue; // прозрачный кармашек бейджа не красим
        const s = L / ls; // светотень исходника
        // светлые цели: тени мягче, чтобы белое не стало серым
        const k2 = lt > 0.5 ? 1 - (1 - s) * 0.6 : lt < 0.05 ? s ** 1.3 : s;
        data[k] = enc(tgt[0] * k2); data[k + 1] = enc(tgt[1] * k2); data[k + 2] = enc(tgt[2] * k2);
      }
    }
    // белая подложка: товарные фото на белом, картинке не нужна прозрачность
    await sharp(data, { raw: info }).flatten({ background: "#ffffff" }).webp({ quality: Q, effort: 5 })
      .toFile(path.join(out, String(i++).padStart(2, "0") + ".webp"));
  }
  manifest[slug] = { ...(manifest[slug] ?? {}), [c]: files.length };
  console.log("ok", slug, c, files.length);
}
writeFileSync(manifestPath, JSON.stringify(Object.fromEntries(Object.entries(manifest).sort()), null, 0) + "\n");
