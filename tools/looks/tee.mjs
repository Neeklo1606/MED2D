#!/usr/bin/env node
/**
 * Кадры образа с футболкой.
 *
 * Исходник: правка базового кадра (tools/looks + генерация), где верх заменён футболкой мятного цвета,
 * брюки остались розовыми, как у базы. Скрипт:
 *   1) приводит правку к размеру базы (1800x2400, поза та же);
 *   2) перекрашивает брюки в 6 цветов костюма (tools/looks/recolor.mjs: розовое = брюки);
 *   3) перекрашивает мятную футболку в цвета каталога (белый, серый, синий) с сохранением складок;
 *   4) пишет assets/looks/raw/{g}_{view}_{брюки}_{coat}_tee-{цвет}.jpg, дальше их берёт build.mjs.
 *
 *   node tools/looks/tee.mjs <edit.png> <g_view_coat: f_front_nocoat|...>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const [edit, base] = process.argv.slice(2);
if (!edit || !/^[fm]_(front|back)_(coat|nocoat)$/.test(base ?? "")) {
  console.error("usage: tee.mjs <edit.png> <f_front_nocoat|...>");
  process.exit(1);
}
const [g, view, coat] = base.split("_");
// HEX как в src/catalog/data.ts
const TEE = { white: "#F4F4F2", grey: "#9A9DA3", blue: "#2738A2" };
const W = 1800, H = 2400;

const tmp = path.join(os.tmpdir(), `tee-${base}`);
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const aligned = path.join(tmp, "aligned.jpg");
await sharp(edit).removeAlpha().resize(W, H, { fit: "fill", kernel: "lanczos3" }).jpeg({ quality: 96 }).toFile(aligned);

// 2) брюки: розовое в кадре теперь только брюки
execFileSync("node", ["tools/looks/recolor.mjs", aligned, tmp, `${g}_${view}`, ...(coat === "coat" ? ["--coat"] : [])], { stdio: "inherit" });

// 3) футболка: маска по мятному оттенку, мягкие края по насыщенности
function hsv(r, g2, b) {
  const mx = Math.max(r, g2, b), mn = Math.min(r, g2, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g2 - b) / d) % 6 : mx === g2 ? (b - r) / d + 2 : (r - g2) / d + 4;
  return [(h * 60 + 360) % 360, mx > 0 ? d / mx : 0, mx];
}
const out = path.join("assets/looks/raw");
for (const f of readdirSync(tmp).filter((x) => /_(navy|blue|emerald|white|lightblue|pink)_(coat|nocoat)\.jpg$/.test(x))) {
  const pants = f.split("_")[2];
  const { data } = await sharp(path.join(tmp, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const N = W * H, alpha = new Float32Array(N), lum = new Float32Array(N);
  const lv = [];
  for (let i = 0; i < N; i++) {
    const r = data[i * 3] / 255, gg = data[i * 3 + 1] / 255, b = data[i * 3 + 2] / 255;
    const [h, s, v] = hsv(r, gg, b);
    lum[i] = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    if (h >= 135 && h <= 185 && v > 0.12) {
      alpha[i] = Math.min(1, Math.max(0, (s - 0.06) / 0.18));
      if (alpha[i] === 1 && i % 5 === 0) lv.push(lum[i]);
    }
  }
  lv.sort((a, b2) => a - b2);
  const ref = lv[Math.floor(lv.length * 0.92)] || 1;
  for (const [name, hex] of Object.entries(TEE)) {
    const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
    const white = name === "white";
    const buf = Buffer.from(data);
    for (let i = 0; i < N; i++) {
      const a = alpha[i];
      if (!a) continue;
      // складки: яркость относительно светлой ткани; белый поднят, чтобы не выглядел серым
      const s = lum[i] / ref;
      const sh = white ? Math.min(1.035, 0.14 + 0.86 * s) : Math.min(1.08, s);
      for (let k = 0; k < 3; k++) {
        // на краях ткань смешана с белым фоном: смешиваем с исходным пикселем без зелёного оттенка
        const v = Math.min(255, c[k] * sh);
        const grey = lum[i] * 255;
        buf[i * 3 + k] = Math.round(grey * (1 - a) + v * a);
      }
    }
    // фон правки чуть холоднее белого: доводим почти белое до чистого белого (на сайте кадр без рамки)
    for (let i = 0; i < N; i++) {
      const j = i * 3, mn = Math.min(buf[j], buf[j + 1], buf[j + 2]);
      if (mn > 236 && !alpha[i]) { const t = Math.min(1, (mn - 236) / 10); for (let k = 0; k < 3; k++) buf[j + k] = Math.round(buf[j + k] * (1 - t) + 255 * t); }
    }
    const name2 = `${g}_${view}_${pants}_${coat}_tee-${name}.jpg`;
    await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 94 }).toFile(path.join(out, name2));
    console.log("ok", name2);
  }
}
rmSync(tmp, { recursive: true, force: true });
