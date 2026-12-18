#!/usr/bin/env node
// Обзор 360 и карточки товаров: все сочетания, оба браузера, три ширины.
//  A. Примерочная, режим 360: пол × халат × 6 цветов костюма; футболка 3 цвета × брюки 6 цветов; шапочка и докерка
//     в цвет костюма × 6 цветов и белые к цветным костюмам; сабо/шнурок/шопер: обзор + плашка про аксессуары.
//     Ключ обзора верный, кадры пришли (не меньше 9 штук с кодом 200), перетаскивание поворачивает модель.
//  B. Карточка каждого товара × каждый цвет: главное фото меняется на фото этого цвета, последний слайд — обзор 360
//     в этом цвете, кадры грузятся только когда слайд открыт, перетаскивание поворачивает.
//  Везде: нет ответов 4xx/5xx по /looks/ и /products/, нет ошибок в консоли.
//   node tests/e2e/matrix360.mjs [baseUrl] [--browser=chromium|webkit] [--vp=390,768,1440] [--only=room,cards]
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const browserName = opt("browser", "chromium");
const vps = opt("vp", "390,768,1440").split(",").map(Number);
const only = opt("only", "room,cards").split(",");

const NAMES = { navy: "тёмно-синий", blue: "синий", emerald: "изумрудный", white: "белый", lightblue: "голубой", pink: "розовый", grey: "серый", black: "чёрный", silver: "серебристый" };
const SUIT = ["navy", "blue", "emerald", "white", "lightblue", "pink"];
const PRODUCTS = { tshirt: ["white", "grey", "blue"], anorak: SUIT, joggers: SUIT, sabo: ["white", "grey", "black", "navy", "pink"], halat: ["white"], cap: SUIT, dokerka: SUIT, lanyard: ["black", "grey", "blue"], shopper: ["silver"], mug: ["silver"] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 8000) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < timeout) { v = await fn(); if (v) return v; await sleep(60); }
  return v;
}

const rows = []; // { browser, vp, area, name, ok, info }
const browser = await pw[browserName].launch(browserName === "chromium" ? { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : {});
for (const w of vps) {
  const mobile = w < 768;
  const ctx = await browser.newContext({ viewport: { width: w, height: mobile ? 844 : w < 1024 ? 1024 : 900 }, locale: "ru-RU", hasTouch: mobile, isMobile: mobile && browserName === "chromium", serviceWorkers: "block" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-cookie", "1"); localStorage.setItem("medform-cookies", "accepted"); localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-12-18T00:00:00Z" })); } catch {} });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000); // на загруженной машине (swiftshader) 30 с иногда мало
  const errors = [];
  const ok200 = new Map(); // путь кадра -> статус
  page.on("console", (m) => { if (m.type() === "error" && !/mc\.yandex|Metrika|Content Security Policy.*yandex/i.test(m.text()) && !/_rsc=[\s\S]*access control checks/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (/^\/(looks|products)\//.test(u.pathname)) { ok200.set(u.pathname, r.status()); if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${u.pathname}`); }
  });
  const rec = (area, name, ok, info = "") => rows.push({ browser: browserName, vp: w, area, name, ok: !!ok, info: ok ? "" : String(info) });
  const framesOf = (prefix) => [...ok200.entries()].filter(([p, s]) => p.startsWith(prefix) && s === 200).length;
  const dragX = async (loc) => {
    const b = await loc.boundingBox();
    if (!b) return;
    const y = b.y + b.height * 0.5, x0 = b.x + b.width * 0.5;
    await page.mouse.move(x0, y); await page.mouse.down();
    for (let k = 1; k <= 8; k++) { await page.mouse.move(x0 - k * Math.min(30, b.width / 20), y); await sleep(16); }
    await page.mouse.up();
  };

  /* ---------- A. примерочная ---------- */
  if (only.includes("room")) {
    await page.goto(`${base}/catalog`, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    const stage = page.locator("[data-look-photo]:visible");
    const card = (slug) => page.locator(`article[data-card="${slug}"]:visible`);
    // клик по цвету иногда теряется, пока карточка перестраивается: проверяем, что цвет выбран, и повторяем
    const pick = async (slug, color) => {
      const c = card(slug); await c.scrollIntoViewIfNeeded();
      const r = c.getByRole("radio", { name: NAMES[color], exact: true });
      for (let k = 0; k < 3; k++) { await r.click(); if (await waitFor(async () => (await r.getAttribute("aria-checked")) === "true", 1500)) return; }
    };
    const wear = async (slug) => { const b = card(slug).getByRole("button", { name: "Примерить" }); if (await b.count()) { await b.scrollIntoViewIfNeeded(); await b.click(); } };
    const takeOff = async (slug) => { const b = card(slug).getByRole("button", { name: "Снять" }); if (await b.count()) { await b.scrollIntoViewIfNeeded(); await b.click(); } };
    // смена режима обновляет адрес страницы; если Chromium ждёт «навигацию» дольше обычного, проверяем по aria-pressed
    const v360 = page.locator('button[data-view="360"]:visible').first();
    for (let k = 0; k < 3 && (await v360.getAttribute("aria-pressed")) !== "true"; k++) await v360.click({ timeout: 8000 }).catch(() => {});
    const spinKey = async () => (await stage.getAttribute("data-spin"))?.split(":")[0] ?? null;
    const spinIdx = async () => Number((await stage.getAttribute("data-spin"))?.split(":")[1] ?? -1);
    /** Обзор с ключом want: ключ совпал, плашки «скоро» нет, кадры пришли, перетаскивание поворачивает. */
    const checkSpin = async (name, want, { note = false } = {}) => {
      const got = await waitFor(async () => ((await spinKey()) === want ? want : null));
      const soon = await page.locator("[data-spin-soon]:visible").count();
      const frames = await waitFor(async () => (framesOf(`/looks/spin/${want}/`) >= 9 ? framesOf(`/looks/spin/${want}/`) : 0), 15000);
      await stage.scrollIntoViewIfNeeded();
      const i0 = await spinIdx();
      await dragX(stage);
      const turned = await waitFor(async () => (await spinIdx()) !== i0, 3000);
      const noteOk = note ? (await page.locator("[data-spin-note]:visible").count()) > 0 : true;
      rec("примерочная 360", name, got && !soon && frames && turned && noteOk, `key=${await spinKey()} soon=${soon} frames=${frames} turned=${turned} note=${noteOk}`);
    };
    for (const g of ["f", "m"]) {
      await page.getByRole("button", { name: g === "f" ? "Женская модель" : "Мужская модель" }).first().click();
      for (const coat of [false, true]) {
        if (coat) await wear("halat"); else await takeOff("halat");
        await wear("anorak");
        for (const c of SUIT) { await pick("anorak", c); await checkSpin(`${g} ${coat ? "с халатом" : "без халата"} костюм ${c}`, `${g}_${coat ? "coat" : "nocoat"}_${c}`); }
      }
      await takeOff("halat");
      // головные уборы в цвет костюма
      for (const slug of ["cap", "dokerka"]) {
        await wear(slug);
        for (const c of SUIT) { await pick("anorak", c); await pick(slug, c); await checkSpin(`${g} ${slug} ${c}`, `${g}_nocoat_${c}_${slug}`); }
        // белый убор к цветному костюму: снят отдельно
        for (const c of slug === "cap" ? ["navy", "blue", "emerald"] : ["navy", "blue"]) { await pick("anorak", c); await pick(slug, "white"); await checkSpin(`${g} ${slug} белый + костюм ${c}`, `${g}_nocoat_${c}_${slug}-white`); }
        // прочие сочетания не в цвет: обычный обзор и плашка, что убор виден на фото
        await pick("anorak", "navy"); await pick(slug, "pink");
        await checkSpin(`${g} ${slug} не в цвет костюма`, `${g}_nocoat_navy`, { note: true });
        await takeOff(slug);
      }
      // аксессуары без своего 360: обзор костюма + плашка
      for (const slug of ["sabo", "lanyard", "shopper"]) { await wear(slug); await checkSpin(`${g} ${slug}: обзор + плашка`, `${g}_nocoat_navy`, { note: true }); await takeOff(slug); }
      // футболка каждого цвета с брюками каждого цвета
      await wear("tshirt"); await wear("joggers");
      for (const tee of ["white", "grey", "blue"]) for (const pants of SUIT) { await pick("tshirt", tee); await pick("joggers", pants); await checkSpin(`${g} футболка ${tee} + брюки ${pants}`, `${g}_tee-${tee}_${pants}`); }
      await wear("anorak");
    }
  }

  /* ---------- B. карточки ---------- */
  if (only.includes("cards")) {
    for (const [slug, colors] of Object.entries(PRODUCTS)) {
      ok200.clear(); // у верха и брюк один и тот же обзор: считаем загрузки заново на каждой странице
      await page.goto(`${base}/product/${slug}`, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      const gal = page.locator('[role="region"][aria-roledescription="галерея"]').first();
      for (const c of colors) {
        if (colors.length > 1) await page.getByRole("radiogroup", { name: /Цвет/ }).getByRole("radio", { name: NAMES[c], exact: true }).click();
        // первый слайд: фото этого цвета
        const photo = await waitFor(async () => gal.evaluate((el, col) => {
          const img = el.querySelector("figure img");
          return img && img.complete && img.naturalWidth > 0 && (img.currentSrc || img.src).includes(`-${col}`) ? (img.currentSrc || img.src) : null;
        }, c));
        rec("карточка", `${slug} ${c}: фото цвета`, photo, "фото не сменилось");
        // до открытия слайда 360 кадры обзора не грузятся (кроме первого)
        const sp = gal.locator("[data-spin360]");
        const id = await sp.getAttribute("data-spin360").catch(() => null);
        const prefix = id ? (id.includes("/") ? `/products/${id.split("/")[0]}/spin/${id.split("/")[1]}/` : `/looks/spin/${id}/`) : "";
        const early = prefix ? framesOf(prefix) : 0;
        // к последнему слайду
        const next = gal.getByRole("button", { name: /Следующ|Дальше|›/ });
        for (let k = 0; k < 20 && (await next.isEnabled().catch(() => false)); k++) { await next.click({ timeout: 1500 }).catch(() => {}); await sleep(450); }
        if (!id) { rec("карточка", `${slug} ${c}: обзор 360`, false, "нет слайда 360"); continue; }
        const expectId = ["anorak", "joggers", "halat", "tshirt"].includes(slug) ? null : `${slug}/${c}`;
        const loaded = await waitFor(async () => Number(await sp.getAttribute("data-spin-loaded")) >= 9, 15000);
        const i0 = Number(await sp.getAttribute("data-spin-frame-idx", { timeout: 5000 }).catch(() => -1));
        await dragX(sp);
        const turned = await waitFor(async () => Number(await sp.getAttribute("data-spin-frame-idx")) !== i0, 3000);
        rec("карточка", `${slug} ${c}: обзор 360 (${id})`, (!expectId || id === expectId) && loaded && turned && early <= 1,
          `id=${id} loaded=${loaded} turned=${turned} заранее=${early}`);
        // назад к первому слайду для следующего цвета
        const prev = gal.getByRole("button", { name: /Предыдущ|Назад|‹/ });
        for (let k = 0; k < 20 && (await prev.isEnabled().catch(() => false)); k++) { await prev.click({ timeout: 1500 }).catch(() => {}); await sleep(450); }
      }
    }
  }
  rec("общее", `нет ошибок в консоли и 4xx по ассетам (${w})`, errors.length === 0, [...new Set(errors)].slice(0, 6).join(" | "));
  await ctx.close();
}
await browser.close();
const fail = rows.filter((r) => !r.ok);
mkdirSync("artifacts/matrix360", { recursive: true });
writeFileSync(`artifacts/matrix360/${browserName}.json`, JSON.stringify(rows, null, 1));
for (const f of fail) console.log("FAIL", `[${f.browser} ${f.vp}]`, f.area, f.name, f.info);
console.log(`${browserName}: ${rows.length - fail.length}/${rows.length} PASS`);
process.exit(fail.length ? 1 : 0);
