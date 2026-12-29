#!/usr/bin/env node
/**
 * Контур модели на каждом кадре обзора 360: подложка цвета фона под моделью, чтобы фирменный знак подходил к ней
 * вплотную и не просвечивал сквозь белую одежду. Запускать после замены public/looks/spin или spin-tint:
 *   node tools/looks/spin-mask.mjs [ключ ...]
 *   -> public/looks/spin-mask/<ключ>.webp   72 контура сеткой 9 × 8 (маска в альфе); ключ ролика из spin или набора из spin-tint
 *
 * Фон на роликах ровно белый: он отделяется заливкой от краёв кадра. На белой одежде заливка местами заходит внутрь,
 * эти разрывы замыкаются. Общего контура на разные цвета нет: каждый ролик снят отдельно, поза в них разная.
 * Размеры ячейки повторены в src/configurator/renderers/spinPlayer.ts (MASK).
 */
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import sharp from "sharp";

const LOOKS = "public/looks", OUT = `${LOOKS}/spin-mask`;
const FRAMES = 72, COLS = 9;
/** Кадр уменьшен до W × H, в файл идут столбцы [LEFT, LEFT + CELL_W): по краям только фон. */
const W = 225, H = 300, LEFT = 40, CELL_W = 145;
/** Светлее — фон (на роликах он ровно белый), темнее — модель. */
const BG = 252;
/** Наименьший кусок контура (px маски): мельче — шум сжатия. */
const SPECK = 60;
/** Радиус замыкания разрывов: у белой одежды и халата пересвеченные места шире. */
const closeRadius = (key) => (/white|(^|_)(tee)?coat/.test(key) ? 12 : 5);

const tint = JSON.parse(readFileSync(`${LOOKS}/spin-tint.json`, "utf8"));
const pad = (i) => String(i).padStart(2, "0");

const grey = (file) => sharp(file).flatten({ background: "#fff" }).greyscale().resize(W, H, { fit: "fill" }).raw().toBuffer();

/** Связная область от стартовых точек: 1 там, куда дошли по условию. */
function flood(starts, ok) {
  const seen = new Uint8Array(W * H), stack = [];
  const visit = (i) => { if (!seen[i] && ok(i)) { seen[i] = 1; stack.push(i); } };
  starts.forEach(visit);
  let size = 0;
  while (stack.length) {
    const i = stack.pop(), x = i % W;
    size++;
    if (x > 0) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (i >= W) visit(i - W);
    if (i < W * (H - 1)) visit(i + W);
  }
  return { seen, size };
}
const EDGE = [...Array.from({ length: W }, (_, x) => [x, (H - 1) * W + x]), ...Array.from({ length: H }, (_, y) => [y * W, y * W + W - 1])].flat();
const disc = (r) => Array.from({ length: (2 * r + 1) ** 2 }, (_, k) => [(k % (2 * r + 1)) - r, Math.floor(k / (2 * r + 1)) - r]).filter(([x, y]) => x * x + y * y <= r * r);

/** Фигура = всё, кроме фона, связанного с краями кадра. */
const figure = (isBg) => flood(EDGE, isBg).seen.map((v) => 1 - v);

/** Расширение и сужение на радиус: узкие разрывы закрываются, внешний край остаётся на месте. */
function close(m, r) {
  const around = disc(r);
  const spread = (src, want) => {
    const out = Uint8Array.from(src, (v) => +(v === want));
    for (let i = 0; i < src.length; i++) if (src[i] === want) {
      const x = i % W, y = (i - x) / W;
      if (src[i - 1] === want && src[i + 1] === want && src[i - W] === want && src[i + W] === want) continue;
      for (const [dx, dy] of around) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) out[i + dx + dy * W] = 1;
    }
    return out;
  };
  return spread(spread(m, 1), 0).map((v) => 1 - v);
}

function outline(px, r) {
  const closed = close(figure((i) => px[i] >= BG), r);
  const solid = figure((i) => !closed[i]);
  const out = new Uint8Array(W * H), done = new Uint8Array(W * H);
  for (let i = 0; i < solid.length; i++) if (solid[i] && !done[i]) {
    const part = flood([i], (p) => solid[p]);
    for (let p = 0; p < part.seen.length; p++) if (part.seen[p]) { done[p] = 1; if (part.size >= SPECK) out[p] = 1; }
  }
  return out;
}

/** Кадр i целиком: готовый ролик или подложка с накрытыми слоями ткани. */
async function frame(key, i) {
  if (!tint[key]) return grey(`${LOOKS}/spin/${key}/${pad(i)}.webp`);
  const { rev, parts } = tint[key], at = pad(rev ? (FRAMES - i) % FRAMES : i), dir = `${LOOKS}/spin-tint/${key}`;
  const cloth = await Promise.all(Object.values(parts).map(async ([left, top, width, height, y]) => ({
    input: await sharp(`${dir}/${at}.webp`).extract({ left: 0, top: y, width, height }).ensureAlpha().linear([0, 0, 0, 1], [0, 0, 0, 0]).png().toBuffer(),
    left, top,
  })));
  return grey(await sharp(`${dir}/b${at}.webp`).composite(cloth).png().toBuffer());
}

mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
for (const key of args.length ? args : [...readdirSync(`${LOOKS}/spin`), ...Object.keys(tint)]) {
  let cut = 0;
  const cells = await Promise.all(Array.from({ length: FRAMES }, async (_, i) => {
    const mask = outline(await frame(key, i), closeRadius(key)), cell = Buffer.alloc(CELL_W * H * 4);
    for (let p = 0; p < mask.length; p++) if (mask[p]) {
      const x = (p % W) - LEFT;
      if (x < 0 || x >= CELL_W) cut++;
      else cell[(Math.floor(p / W) * CELL_W + x) * 4 + 3] = 255;
    }
    return { input: cell, raw: { width: CELL_W, height: H, channels: 4 }, left: (i % COLS) * CELL_W, top: Math.floor(i / COLS) * H };
  }));
  const sheet = sharp({ create: { width: COLS * CELL_W, height: (FRAMES / COLS) * H, channels: 4, background: "#0000" } }).composite(cells);
  const { size } = await sheet.webp({ lossless: true }).toFile(`${OUT}/${key}.webp`);
  console.log(`${key}: ${(size / 1024).toFixed(0)} КБ${cut ? `, не влезло в ячейку: ${cut} px` : ""}`);
}
