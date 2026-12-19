#!/usr/bin/env node
// Примерочная: полная матрица сочетаний. Для каждого пола, вида (спереди / сзади) и халата (с / без):
//   - костюм в 6 цветах: точный кадр;
//   - футболка в 3 цветах с брюками 6 цветов: точный кадр; сзади под халатом футболки не видно, кадр халата с теми же брюками;
//   - обувь не выбрана: белые сабо с фото закрыты слоем «без обуви»;
//   - каждый аксессуар в каждом цвете каталога: слой нужного файла загружен поверх кадра.
// Нигде не должно быть пустого кадра, битого файла или ошибки в консоли.
//   node tests/e2e/looks-matrix.mjs [baseUrl] [--vp=1440|375]
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const only = args.find((a) => a.startsWith("--vp="))?.slice(5);

const NAMES = { navy: "тёмно-синий", blue: "синий", emerald: "изумрудный", white: "белый", lightblue: "голубой", pink: "розовый", grey: "серый", black: "чёрный", silver: "серебристый" };
const SUIT = ["navy", "blue", "emerald", "white", "lightblue", "pink"];
const TEE = ["white", "grey", "blue"];
const ACC = { cap: SUIT, dokerka: SUIT, lanyard: ["black", "grey", "blue"], shopper: ["silver"], sabo: ["white", "grey", "black", "navy", "pink"] };
const VPS = [
  { label: "1440", opts: { viewport: { width: 1440, height: 900 } } },
  { label: "375", opts: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
].filter((v) => !only || v.label === only);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 6000) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < timeout) { v = await fn(); if (v) return v; await sleep(40); }
  return v;
}

const stats = { pass: 0, fail: 0 };
const fails = [];
const browser = await chromium.launch();
for (const vp of VPS) {
  const ctx = await browser.newContext({ ...vp.opts, locale: "ru-RU" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-cookie", "1"); localStorage.setItem("medform-cookies", "accepted"); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  // оборванная при закрытии страницы предзагрузка ссылок Next (?_rsc=) — не ошибка сайта
  page.on("requestfailed", (r) => { if (!r.url().includes("mc.yandex") && !r.url().includes("_rsc=")) errors.push(`requestfailed ${r.url()}`); });
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/looks/")) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.goto(`${base}/catalog`, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  const cookieBtn = page.getByRole("button", { name: /Принять|Понятно|Хорошо/ });
  if (await cookieBtn.count()) await cookieBtn.first().click().catch(() => {});

  const stage = page.locator("[data-look-photo]:visible");
  const frame = () => stage.getAttribute("data-frame");
  const exact = async () => (await stage.getAttribute("data-exact")) === "1";
  const soon = () => page.locator("[data-look-soon]:visible").count();
  // видимый (проявленный) кадр загружен и не пустой
  const photoOk = () => stage.evaluate((el) => [...el.querySelectorAll("img")].some((i) => !i.dataset.accLayer && i.parentElement?.style.opacity === "1" && i.complete && i.naturalWidth > 0));
  const layer = (slug) => stage.evaluate((el, s) => [...el.querySelectorAll(`img[data-acc-layer="${s}"]`)].filter((i) => i.parentElement?.style.opacity === "1" && i.complete && i.naturalWidth > 0).map((i) => i.getAttribute("src")).at(-1) ?? null, slug);
  const card = (slug) => page.locator(`article[data-card="${slug}"]:visible`);
  const pick = async (slug, color) => { const c = card(slug); await c.scrollIntoViewIfNeeded(); await c.getByRole("radio", { name: NAMES[color], exact: true }).click(); };
  const wear = async (slug) => { const b = card(slug).getByRole("button", { name: "Примерить" }); if (await b.count()) { await b.scrollIntoViewIfNeeded(); await b.click(); } };
  const takeOff = async (slug) => { const b = card(slug).getByRole("button", { name: "Снять" }); if (await b.count()) { await b.scrollIntoViewIfNeeded(); await b.click(); } };
  const rec = (name, ok, info = "") => {
    if (ok) stats.pass++; else { stats.fail++; fails.push(`[${vp.label}] ${name} ${info}`); }
  };

  for (const g of ["f", "m"]) {
    await page.getByRole("button", { name: g === "f" ? "Женская модель" : "Мужская модель" }).click();
    for (const view of ["front", "back"]) {
      await page.getByRole("button", { name: view === "front" ? "Вид спереди" : "Вид сзади" }).locator("visible=true").click();
      for (const coat of [false, true]) {
        if (coat) await wear("halat"); else await takeOff("halat");
        const co = coat ? "coat" : "nocoat";
        const tag = `${g}/${view}/${co}`;
        // костюм: верх и брюки независимо, 6 x 6 сочетаний
        await wear("anorak");
        await wear("joggers");
        for (const c of SUIT) {
          await pick("anorak", c);
          for (const p of SUIT) {
            await pick("joggers", p);
            const want = `${g}_${view}_${c}_${co}${p === c ? "" : `_pants-${p}`}`;
            const got = await waitFor(async () => ((await frame()) === want && (await photoOk()) ? want : null));
            rec(`${tag} верх ${c} + брюки ${p}`, got && (await exact()) && !(await soon()), String(await frame()));
          }
        }
        // футболка + брюки
        await wear("tshirt");
        await wear("joggers");
        for (const t of TEE) {
          await pick("tshirt", t);
          for (const p of SUIT) {
            await pick("joggers", p);
            const want = `${g}_${view}_${p}_${co}${coat && view === "back" ? "" : `_tee-${t}`}`;
            const got = await waitFor(async () => ((await frame()) === want && (await photoOk()) ? want : null));
            rec(`${tag} футболка ${t} + брюки ${p}`, got && (await exact()) && !(await soon()), String(await frame()));
          }
        }
        await wear("anorak");
        await pick("anorak", "navy");
        // аксессуары каждого цвета
        for (const [slug, colors] of Object.entries(ACC)) {
          await wear(slug);
          for (const c of colors) {
            await pick(slug, c);
            const want = `/looks/acc/${g}_${view}_${co}_${slug}_${c}.webp`;
            const got = await waitFor(async () => ((await layer(slug)) === want ? want : null));
            rec(`${tag} ${slug} ${c}`, !!got, String(await layer(slug)));
          }
          if (slug === "sabo") rec(`${tag} в обуви нет слоя «без обуви»`, (await layer("barefoot")) === null, String(await layer("barefoot")));
          if (slug !== "cap") await takeOff(slug); // шапочку снимает докерка, остальное снимаем сами
        }
        // сабо сняты последними: на модели не должно остаться белых сабо с фото
        const bare = `/looks/acc/${g}_${view}_${co}_barefoot_skin.webp`;
        rec(`${tag} без обуви`, await waitFor(async () => (await layer("barefoot")) === bare), String(await layer("barefoot")));
      }
    }
  }
  rec("нет ошибок в консоли", errors.length === 0, errors.slice(0, 5).join(" | "));
  await ctx.close();
}
await browser.close();
for (const f of fails) console.log("FAIL", f);
console.log(`${stats.pass}/${stats.pass + stats.fail} PASS`);
process.exit(stats.fail ? 1 : 0);
