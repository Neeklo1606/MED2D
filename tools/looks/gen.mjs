#!/usr/bin/env node
/**
 * Генерация базовых кадров образов через Replicate (google/nano-banana-pro).
 *   node tools/looks/gen.mjs <out.jpg> "<prompt>" [ref1 ref2 ...] [--ar=3:4] [--res=2K]
 * Ключ: сетевой секрет окружения для api.replicate.com (подставляет прокси). Локально: REPLICATE_API_TOKEN.
 * В генерацию уходят только фото товара и синтетических моделей.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (n, d) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const [out, prompt, ...refs] = args.filter((a) => !a.startsWith("--"));
const token = process.env.REPLICATE_API_TOKEN ?? "proxy";
const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
const mime = (f) => (f.endsWith(".png") ? "image/png" : f.endsWith(".webp") ? "image/webp" : "image/jpeg");
const image_input = refs.map((f) => `data:${mime(f)};base64,${readFileSync(f).toString("base64")}`);

const t0 = Date.now();
let r = await fetch("https://api.replicate.com/v1/models/google/nano-banana-pro/predictions", {
  method: "POST",
  headers: { ...H, Prefer: "wait=60" },
  body: JSON.stringify({ input: { prompt, image_input, aspect_ratio: opt("ar", "3:4"), resolution: opt("res", "2K"), output_format: "jpg", safety_filter_level: "block_only_high" } }),
});
let p = await r.json();
if (!r.ok) { console.error("HTTP", r.status, JSON.stringify(p).slice(0, 500)); process.exit(1); }
while (p.status && !["succeeded", "failed", "canceled"].includes(p.status)) {
  await new Promise((s) => setTimeout(s, 3000));
  p = await (await fetch(p.urls.get, { headers: H })).json();
}
if (p.status !== "succeeded") { console.error("FAIL", p.status, p.error ?? p.detail ?? JSON.stringify(p).slice(0, 400)); process.exit(1); }
const url = Array.isArray(p.output) ? p.output[0] : p.output;
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(await (await fetch(url)).arrayBuffer()));
writeFileSync(out.replace(/\.\w+$/, ".json"), JSON.stringify({ id: p.id, prompt, refs, metrics: p.metrics, created: p.created_at }, null, 2));
console.log(`ok ${out} ${((Date.now() - t0) / 1000).toFixed(0)}s predict=${p.metrics?.predict_time?.toFixed?.(1)}s`);
