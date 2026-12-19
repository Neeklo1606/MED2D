// Кадры первого экрана из ролика: node tools/hero/build.mjs <video.mp4> [--frames=151] [--trim=0:1]
//  d: 1600×900 (кадр целиком), m: 720×960 (вертикальный вырез 3:4, следует за моделью по центру масс тёмной ткани).
//  --unblink: убрать моргание модели в конце ролика hero-v3 (tools/hero/unblink.mjs), так собраны кадры v4.
//  Пишет public/hero/{d,m}/NNN.webp и public/hero/hero.json (v+1, чтобы обновился кеш).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { HERO_V3, unblink } from "./unblink.mjs";

const args = process.argv.slice(2);
const video = args.find((a) => !a.startsWith("--"));
if (!video) { console.error("usage: node tools/hero/build.mjs <video.mp4> [--frames=151] [--trim=0:1]"); process.exit(2); }
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const N = Number(opt("frames", "151"));
const [t0, t1] = opt("trim", "0:1").split(":").map(Number); // доля ролика

const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video]).toString());
const tmp = mkdtempSync(path.join(tmpdir(), "hero-"));
const from = dur * t0, len = dur * (t1 - t0);
let input = ["-i", video];
if (args.includes("--unblink")) {
  const raw = mkdtempSync(path.join(tmpdir(), "hero-raw-")), name = (i) => `v${String(i).padStart(4, "0")}.png`;
  execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", "scale=1920:1080:flags=lanczos", "-vsync", "0", "-start_number", "0", path.join(raw, "v%04d.png")]);
  await unblink(raw, name, HERO_V3);
  const fps = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", video]).toString().trim();
  input = ["-framerate", fps, "-start_number", "0", "-i", path.join(raw, "v%04d.png")];
  process.on("exit", () => rmSync(raw, { recursive: true, force: true }));
}
execFileSync("ffmpeg", ["-v", "error", "-ss", String(from), "-t", String(len), ...input,
  "-vf", `fps=${(N - 1) / len},scale=1920:1080:flags=lanczos`, "-frames:v", String(N), path.join(tmp, "%04d.png")]);
const files = readdirSync(tmp).filter((f) => f.endsWith(".png")).sort().slice(0, N);
if (files.length < N) console.warn(`кадров ${files.length} из ${N}`);

// центр модели по x: центр масс тёмных (ткань костюма) пикселей, сглаженный
const cx = [];
for (const f of files) {
  const { data, info } = await sharp(path.join(tmp, f)).resize(192, 108).greyscale().raw().toBuffer({ resolveWithObject: true });
  let s = 0, w = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const v = data[y * info.width + x];
    if (v < 110) { const k = 110 - v; s += x * k; w += k; }
  }
  cx.push(w ? s / w / info.width : 0.6);
}
const smooth = cx.map((_, i) => { let s = 0, n = 0; for (let j = i - 6; j <= i + 6; j++) if (cx[j] !== undefined) { s += cx[j]; n++; } return s / n; });

const out = path.resolve("public/hero");
for (const k of ["d", "m"]) { rmSync(path.join(out, k), { recursive: true, force: true }); mkdirSync(path.join(out, k), { recursive: true }); }
// телефон: над головой запас — сверху дорисовываем полосу фона (стена однотонная, повтор края незаметен)
const HEADROOM = 100;
const cropW = Math.round((1080 + HEADROOM) * 3 / 4);
for (const [i, f] of files.entries()) {
  const src = path.join(tmp, f);
  const name = `${String(i).padStart(3, "0")}.webp`;
  await sharp(src).resize(1600, 900).webp({ quality: 62, effort: 5 }).toFile(path.join(out, "d", name));
  const left = Math.max(0, Math.min(1920 - cropW, Math.round(smooth[i] * 1920 - cropW / 2)));
  const strip = await sharp(src).extract({ left, top: 0, width: cropW, height: 1080 }).toBuffer();
  await sharp(strip).extend({ top: HEADROOM, extendWith: "copy" }).resize(720, 960).webp({ quality: 62, effort: 5 }).toFile(path.join(out, "m", name));
}
const prev = JSON.parse(readFileSync(path.join(out, "hero.json"), "utf8"));
const v = Math.max(prev.d?.v ?? 1, prev.m?.v ?? 1, Number(opt("v", "0")) - 1) + 1;
writeFileSync(path.join(out, "hero.json"), JSON.stringify({ d: { count: files.length, w: 1600, h: 900, v }, m: { count: files.length, w: 720, h: 960, v } }) + "\n");
rmSync(tmp, { recursive: true, force: true });
console.log(`готово: ${files.length} кадров, v${v}`);
