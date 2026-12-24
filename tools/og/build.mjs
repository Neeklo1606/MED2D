#!/usr/bin/env node
// OG-картинка по умолчанию 1200x630: public/og/default.jpg (шрифты и фото образов сайта).
//   node tools/og/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = path.resolve(import.meta.dirname, "../..");
const b64 = (p) => readFileSync(path.join(root, p)).toString("base64");

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: U; src: url(data:font/woff2;base64,${b64("public/fonts/bounded-cyrillic.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: U; src: url(data:font/woff2;base64,${b64("public/fonts/bounded-latin.woff2")}) format("woff2"); font-weight: 100 900; unicode-range: U+0000-00FF; }
@font-face { font-family: I; src: url(data:font/woff2;base64,${b64("public/fonts/inter-cyrillic.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: I; src: url(data:font/woff2;base64,${b64("public/fonts/inter-latin.woff2")}) format("woff2"); font-weight: 100 900; unicode-range: U+0000-00FF; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: #F3F3F3; font-family: I; color: #0B0B0C; position: relative; overflow: hidden; }
.l { position: absolute; left: 64px; top: 64px; width: 560px; }
.brand { font-family: U; font-weight: 900; font-size: 30px; letter-spacing: .02em; }
.tag { margin-top: 6px; font-size: 14px; letter-spacing: .3em; text-transform: uppercase; color: #6B6D73; }
h1 { margin-top: 84px; font-family: U; font-weight: 900; font-size: 50px; line-height: 1.02; text-transform: uppercase; letter-spacing: -.03em; }
h1 span { color: #0646B0; }
p { margin-top: 24px; font-size: 24px; line-height: 1.35; color: #3a3b40; }
.ph { position: absolute; right: 0; top: 0; width: 540px; height: 630px; display: flex; background: #fff; }
.ph img { width: 270px; height: 630px; object-fit: cover; object-position: 50% 30%; }
.chip { position: absolute; left: 64px; bottom: 60px; background: #0646B0; color: #fff; font-weight: 600; font-size: 22px; padding: 14px 26px; border-radius: 999px; }
</style></head><body>
<div class="l"><div class="brand">MEDFORM</div><div class="tag">Medicine inside</div>
<h1>Медицинская одежда <span>унисекс</span></h1>
<p>Анораки, джоггеры, халаты. Соберите комплект на модели в шести цветах.</p></div>
<div class="chip">Доставка СДЭКом по России и СНГ</div>
<div class="ph"><img src="data:image/webp;base64,${b64("public/looks/f_front_navy_nocoat.webp")}"><img src="data:image/webp;base64,${b64("public/looks/m_front_pink_nocoat.webp")}"></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);
mkdirSync(path.join(root, "public/og"), { recursive: true });
const buf = await page.screenshot({ type: "jpeg", quality: 86 });
writeFileSync(path.join(root, "public/og/default.jpg"), buf);
await browser.close();
console.log(`public/og/default.jpg ${Math.round(buf.length / 1024)} KB`);
