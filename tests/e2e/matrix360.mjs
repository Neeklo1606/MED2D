#!/usr/bin/env node
// Обзор 360 и карточки товаров: все сочетания, оба браузера, три ширины.
//  A. Примерочная, режим 360: пол × халат × верх 6 цветов × брюки 6 цветов; футболка 3 цвета × брюки 6 цветов, без
//     халата и с халатом; шапочка и докерка в цвет костюма, белые и не в цвет, без халата и с халатом; белые сабо видны
//     на обзоре; цветные сабо, шнурок, шопер и кружка: слоями на обзоре, без плашки.
//     Ключ обзора верный, кадры пришли (не меньше 9 штук с кодом 200), перетаскивание поворачивает модель;
//     у обзора, который красится на лету, на холсте есть заданные цвета верха и брюк.
//  B. Карточка каждого товара × каждый цвет: главное фото меняется на фото этого цвета, последний слайд — обзор 360
//     в этом цвете, кадры грузятся только когда слайд открыт, перетаскивание поворачивает.
//  Везде: нет ответов 4xx/5xx по /looks/ и /products/, нет ошибок в консоли.
//   node tests/e2e/matrix360.mjs [baseUrl] [--browser=chromium|webkit] [--vp=390,768,1440] [--only=room,cards] [--sheets=m_coat_cap,...]
//  --only=layers: только вещи слоями (сабо, шнурок, шопер, кружка, всё сразу).
//  --sheets: только образы с убором из этих наборов (после досъёмки), итог пишется в отдельный файл; без него идёт всё.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const browserName = opt("browser", "chromium");
const vps = opt("vp", "390,768,1440").split(",").map(Number);
const sheetsOnly = opt("sheets", "").split(",").filter(Boolean);
const only = sheetsOnly.length ? ["room"] : opt("only", "room,cards").split(",");
const run = (sheet) => !sheetsOnly.length || sheetsOnly.includes(sheet);

const NAMES = { navy: "тёмно-синий", blue: "синий", emerald: "изумрудный", white: "белый", lightblue: "голубой", pink: "розовый", grey: "серый", black: "чёрный", silver: "серебристый" };
// цвета ткани на фото и в 360 (FABRIC в src/configurator/looks.ts)
const HEX = { navy: "#1F2B5F", blue: "#2738A2", emerald: "#244F56", white: "#F4F4F2", lightblue: "#81A1D2", pink: "#E5B2BB", grey: "#9A9DA3" };
// наборы для окраски, которые сняты: остальные уборы с халатом и футболкой показываются без убора, с плашкой
const SHEETS = Object.keys(JSON.parse(readFileSync(new URL("../../public/looks/spin-tint.json", import.meta.url), "utf8")));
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
  if ((only.includes("room") || only.includes("layers"))) {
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
    /** На холсте есть каждый из цветов ткани: доля точек с этим цветом, умноженным на яркость складок 0.55…1.08. */
    const painted = (names) => stage.locator("canvas[data-spin-frame]").evaluate((cv, list) => {
      const { data } = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height);
      return list.every((hex) => {
        const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), m = Math.max(...c);
        let hit = 0;
        for (let i = 0; i < data.length; i += 4 * 7) {
          const k = Math.max(data[i], data[i + 1], data[i + 2]) / m;
          if (data[i + 3] > 250 && k > 0.55 && k < 1.1 && c.every((v, n) => Math.abs(data[i + n] - v * k) < 9)) hit++;
        }
        return hit > 60;
      });
    }, names.map((n) => HEX[n])).catch(() => false);
    /** Обзор с ключом want: ключ совпал, плашки «скоро» нет, кадры пришли, перетаскивание поворачивает. */
    const checkSpin = async (name, want, { note = false } = {}) => {
      const got = await waitFor(async () => ((await spinKey()) === want ? want : null));
      const soon = await page.locator("[data-spin-soon]:visible").count();
      // ключ с точками (набор.верх.брюки[.убор]): обзор красится на лету, у каждого кадра два файла
      const [sheet, top, pants, head] = want.split("+")[0].split(".");
      const dir = top ? `/looks/spin-tint/${sheet}/` : `/looks/spin/${want}/`, min = top ? 18 : 9;
      const frames = await waitFor(async () => (framesOf(dir) >= min ? framesOf(dir) : 0), 15000);
      await stage.scrollIntoViewIfNeeded();
      // ракурс остаётся от прошлого образа; сзади халат закрывает верх, поэтому крутим, пока не видны все цвета
      const all = top ? [top.replace("tee-", ""), pants, head].filter(Boolean) : [];
      let colors = !top || (await waitFor(() => painted(all), 1500));
      for (let k = 0; k < 8 && !colors; k++) { await dragX(stage); colors = await waitFor(() => painted(all), 1200); }
      const i0 = await spinIdx();
      await dragX(stage);
      const turned = await waitFor(async () => (await spinIdx()) !== i0, 3000);
      const noteOk = ((await page.locator("[data-spin-note]:visible").count()) > 0) === note;
      rec("примерочная 360", name, got && !soon && frames && turned && noteOk && colors, `key=${await spinKey()} soon=${soon} frames=${frames} turned=${turned} note=${noteOk} цвета=${!!colors}`);
    };
    /** Костюм: верх и брюки заданных цветов. */
    const suit = async (top, pants = top) => { await pick("anorak", top); await pick("joggers", pants); };
    for (const g of ["f", "m"].filter((x) => !sheetsOnly.length || sheetsOnly.some((s) => s.startsWith(`${x}_`)))) {
      await page.getByRole("button", { name: g === "f" ? "Женская модель" : "Мужская модель" }).first().click();
      // белые сабо: модель снята в них, обзор точный, плашки нет
      await wear("sabo"); await pick("sabo", "white");
      for (const coat of only.includes("layers") ? [] : [false, true]) {
        if (coat) await wear("halat"); else await takeOff("halat");
        const co = coat ? "coat" : "nocoat", tag = `${g} ${coat ? "с халатом" : "без халата"}`;
        await wear("anorak"); await wear("joggers");
        if (run("")) for (const c of SUIT) for (const p of SUIT) { await suit(c, p); await checkSpin(`${tag} верх ${c} + брюки ${p}`, c === p ? `${g}_${co}_${c}` : `${g}_${co}.${c}.${p}`); }
        // головные уборы: в цвет, белые и не в цвет
        for (const slug of ["cap", "dokerka"]) {
          const sheet = `${g}_${co}_${slug}`, shot = SHEETS.includes(sheet);
          if (!run(sheet)) continue;
          await wear(slug);
          const filmed = coat ? [] : slug === "cap" ? ["navy", "blue", "emerald"] : ["navy", "blue"]; // белый убор снят отдельно
          for (const [c, p, h] of [...SUIT.map((c) => [c, c, c]), ...SUIT.filter((c) => c !== "white").map((c) => [c, c, "white"]), ["navy", "navy", "pink"], ["white", "navy", "emerald"], ["pink", "white", "lightblue"]]) {
            await suit(c, p); await pick(slug, h);
            const plain = c === p ? `${g}_${co}_${c}` : `${g}_${co}.${c}.${p}`;
            const own = !coat && c === p && (h === c ? `${plain}_${slug}` : h === "white" && filmed.includes(c) ? `${plain}_${slug}-white` : null);
            await checkSpin(`${tag} ${slug} ${h}, верх ${c}, брюки ${p}`, own || (shot ? `${sheet}.${c}.${p}.${h}` : plain), { note: !own && !shot });
          }
          await takeOff(slug);
        }
        if (!run("")) continue;
        // футболка каждого цвета с брюками каждого цвета
        await wear("tshirt"); await wear("joggers");
        for (const tee of ["white", "grey", "blue"]) for (const pants of SUIT) {
          await pick("tshirt", tee); await pick("joggers", pants);
          await checkSpin(`${tag} футболка ${tee} + брюки ${pants}`, coat ? `${g}_teecoat.tee-${tee}.${pants}` : `${g}_tee-${tee}_${pants}`);
        }
        await wear("anorak");
      }
      if (!run("")) continue;
      await takeOff("halat"); await suit("navy");
      // вещи слоями на наборе: видны на обзоре, плашки нет, нажатие на вещь ведёт к её карточке
      const layer = async (name, want, file) => {
        await checkSpin(name, want);
        rec("примерочная 360", `${name}: слой загружен`, await waitFor(() => [...ok200].some(([p, st]) => p === `/looks/spin-acc/${g}_nocoat/${file}.webp` && st === 200)), "файла нет");
      };
      const plain = `${g}_nocoat.navy.navy`;
      for (const c of PRODUCTS.sabo.filter((x) => x !== "white")) { await pick("sabo", c); await layer(`${g} сабо ${c}`, `${plain}+sabo-${c}`, "feet"); }
      await pick("sabo", "white");
      await wear("lanyard");
      for (const c of PRODUCTS.lanyard) { await pick("lanyard", c); await layer(`${g} шнурок ${c}`, `${plain}+lanyard-${c}`, `lanyard-${c}`); }
      await takeOff("lanyard");
      for (const slug of ["shopper", "mug"]) { await wear(slug); await layer(`${g} ${slug}`, `${plain}+${slug}`, slug); await takeOff(slug); }
      // всё сразу: шопер в одной руке, кружка в другой, шнурок, цветные сабо
      await pick("sabo", "black"); for (const slug of ["shopper", "mug", "lanyard"]) await wear(slug);
      await pick("lanyard", "blue");
      await checkSpin(`${g} все вещи сразу`, `${plain}+sabo-black+shopper+mug+lanyard-blue`);
      for (const slug of ["shopper", "mug", "lanyard"]) await takeOff(slug);
      await pick("sabo", "white");
      await takeOff("sabo"); // подпись «снята в белых сабо» видна до первого поворота и потом не закрывает ноги (появление проверяет buyer.mjs)
      await checkSpin(`${g} обувь не выбрана: обзор, после поворота без плашки`, `${g}_nocoat_navy`);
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
        // кадры грузятся, когда слайд виден больше чем наполовину, а выбор цвета мог прокрутить страницу ниже галереи
        await gal.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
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
for (const s of sheetsOnly) if (!SHEETS.includes(s)) rows.push({ browser: browserName, vp: 0, area: "общее", name: `набор ${s} есть в манифесте`, ok: false, info: "набора нет" });
const fail = rows.filter((r) => !r.ok);
mkdirSync("artifacts/matrix360", { recursive: true });
writeFileSync(`artifacts/matrix360/${browserName}${sheetsOnly.length ? `-${sheetsOnly.join("+")}-${vps.join("-")}` : ""}.json`, JSON.stringify(rows, null, 1));
for (const f of fail) console.log("FAIL", `[${f.browser} ${f.vp}]`, f.area, f.name, f.info);
console.log(`${browserName}: ${rows.length - fail.length}/${rows.length} PASS`);
process.exit(fail.length ? 1 : 0);
