#!/usr/bin/env node
// Примерочная на фото образов: проверка демо на 375 и 1440.
//   node tests/e2e/looks.mjs [baseUrl] [--out=artifacts/looks-demo]
// Шаги: 6 цветов верха (брюки свои), верх и брюки разных цветов, вид сзади, халат, Ж/М (все кадры точные; ближайший кадр + плашка проверяются юнит-тестами), зум + / −,
// перетаскивание, щипок (375), двойной тап, «Скоро» у вещей без фото, нет ошибок в консоли, нет пустого кадра при смене.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const out = path.resolve(args.find((a) => a.startsWith("--out="))?.slice(6) ?? "artifacts/looks-demo");
mkdirSync(out, { recursive: true });

const COLORS = [["navy", "тёмно-синий"], ["blue", "синий"], ["emerald", "изумрудный"], ["white", "белый"], ["lightblue", "голубой"], ["pink", "розовый"]];
const VPS = [
  { label: "375", opts: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } },
  { label: "1440", opts: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } },
];

const results = [];
const check = (vp, name, ok, info = "") => { results.push({ vp, name, ok: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"} [${vp}] ${name}${info ? ` (${info})` : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 5000) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < timeout) { v = await fn(); if (v) return v; await sleep(50); }
  return v;
}

const browser = await chromium.launch();
for (const vp of VPS) {
  const ctx = await browser.newContext({ ...vp.opts, locale: "ru-RU" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-cookie", "1"); localStorage.setItem("medform-cookies", "accepted"); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfailed", (r) => { if (!r.url().includes("mc.yandex")) errors.push(`requestfailed ${r.url()}`); });
  const shot = (name) => page.screenshot({ path: path.join(out, `${vp.label}-${name}.png`) });

  await page.goto(`${base}/catalog`, { waitUntil: "networkidle" });
  const stage = page.locator("[data-look-photo]:visible");
  const frame = () => stage.getAttribute("data-frame");
  const exact = async () => (await stage.getAttribute("data-exact")) === "1";
  const zoom = async () => Number(await stage.getAttribute("data-zoom"));
  const shown = () => stage.evaluate((el) => [...el.querySelectorAll("img")].filter((i) => !i.dataset.accLayer && (i.style.opacity === "1" || i.parentElement?.style.opacity === "1") && i.complete).map((i) => i.getAttribute("src")));
  const card = (slug) => page.locator(`article[data-card="${slug}"]:visible`);
  const banner = page.locator("[data-look-soon]:visible");
  const cookieBtn = page.getByRole("button", { name: /Принять|Понятно|Хорошо/ });
  if (await cookieBtn.count()) await cookieBtn.first().click().catch(() => {});

  // 0. стартовый кадр, нет переключателя 3D
  await waitFor(async () => (await frame()) === "f_front_pink_nocoat" && (await shown()).length > 0);
  check(vp.label, "старт: Ж, спереди, розовый, без халата", (await frame()) === "f_front_pink_nocoat" && (await exact()));
  check(vp.label, "нет переключателя 3D / Фото и canvas", (await page.getByRole("button", { name: "3D" }).count()) === 0 && (await page.locator("canvas").count()) === 0);
  check(vp.label, "плашки нет на точном кадре", (await banner.count()) === 0);
  await shot("01-start-pink");

  // 1. 6 цветов верха: брюки свой цвет не меняют, кадр меняется без пустого кадра
  for (const [key, name] of COLORS) {
    const blankFrames = page.evaluate(() => new Promise((res) => {
      const el = [...document.querySelectorAll("[data-look-photo]")].find((e) => e.offsetParent !== null);
      let blank = 0, n = 0;
      const t0 = performance.now();
      const tick = () => {
        const vis = [...el.querySelectorAll("img")].some((i) => Number(getComputedStyle(i).opacity) > 0.99);
        if (!vis) blank++;
        n++;
        if (performance.now() - t0 < 700) requestAnimationFrame(tick); else res({ blank, n });
      };
      tick();
    }));
    await card("anorak").getByRole("radio", { name, exact: true }).click();
    // брюки остаются розовыми: верх и брюки красятся независимо
    const want = key === "pink" ? "f_front_pink_nocoat" : `f_front_${key}_nocoat_pants-pink`;
    const ok = await waitFor(async () => (await frame()) === want && (await shown()).some((s) => s.includes(want)));
    const pantsPink = await card("joggers").getByRole("radio", { name: "розовый", exact: true }).getAttribute("aria-checked");
    const bf = await blankFrames;
    check(vp.label, `верх ${key}: кадр ${want}, брюки остались розовыми, без пустых кадров`, ok && pantsPink === "true" && bf.blank === 0, `blank ${bf.blank}/${bf.n}`);
    await sleep(260);
    await shot(`02-color-${key}`);
  }
  // цвет брюк меняет только брюки: розовый верх + белые брюки, затем изумрудный костюм целиком
  await card("joggers").getByRole("radio", { name: "белый", exact: true }).click();
  await waitFor(async () => (await frame()) === "f_front_pink_nocoat_pants-white");
  check(vp.label, "розовый верх + белые брюки: свой кадр, верх не изменился", (await frame()) === "f_front_pink_nocoat_pants-white" && (await exact()) && (await card("anorak").getByRole("radio", { name: "розовый", exact: true }).getAttribute("aria-checked")) === "true");
  await shot("02-pink-top-white-pants");
  await card("anorak").getByRole("radio", { name: "изумрудный", exact: true }).click();
  await card("joggers").getByRole("radio", { name: "изумрудный", exact: true }).click();
  await waitFor(async () => (await frame()) === "f_front_emerald_nocoat");
  check(vp.label, "изумрудный верх и брюки: кадр костюма", (await frame()) === "f_front_emerald_nocoat");
  const totalText = await page.locator("div.bg-accent:visible").first().innerText();
  check(vp.label, "в ИТОГО верх и брюки", /Анорак SCAPULA/.test(totalText) && /Джоггеры FEMUR/.test(totalText));

  // 2. вид сзади
  await page.getByRole("button", { name: "Вид сзади" }).locator("visible=true").click();
  await waitFor(async () => (await frame()) === "f_back_emerald_nocoat");
  check(vp.label, "вид сзади", (await frame()) === "f_back_emerald_nocoat" && (await exact()));
  await sleep(260);
  await shot("03-back-emerald");
  await page.getByRole("button", { name: "Вид спереди" }).locator("visible=true").click();
  await waitFor(async () => (await frame()) === "f_front_emerald_nocoat");
  await sleep(300);

  // 3. халат: точный кадр, цвет костюма сохранён, плашки нет
  await card("halat").getByRole("button", { name: "Примерить" }).click();
  await waitFor(async () => (await frame()) === "f_front_emerald_coat");
  check(vp.label, "халат: точный кадр того же цвета", (await frame()) === "f_front_emerald_coat" && (await exact()) && (await banner.count()) === 0);
  check(vp.label, "халат: кадр не пустой", (await shown()).length > 0);
  await sleep(260);
  await shot("04-coat");
  await card("halat").getByRole("button", { name: "Снять" }).click();
  await waitFor(async () => (await frame()) === "f_front_emerald_nocoat");
  check(vp.label, "халат снят", (await exact()) && (await frame()) === "f_front_emerald_nocoat");

  // 4. М: свои кадры для всех цветов, вида сзади и халата
  await page.getByRole("button", { name: "Мужская модель" }).click();
  await waitFor(async () => (await frame()) === "m_front_emerald_nocoat");
  check(vp.label, "М: точный кадр, без плашки", (await exact()) && (await banner.count()) === 0 && (await shown()).length > 0, await frame());
  let mOk = true;
  for (const [key, name] of COLORS) {
    await card("anorak").getByRole("radio", { name, exact: true }).click();
    await card("joggers").getByRole("radio", { name, exact: true }).click();
    const want = `m_front_${key}_nocoat`;
    await waitFor(async () => (await frame()) === want);
    if (!((await frame()) === want && (await exact()))) mOk = false;
  }
  check(vp.label, "М: 6 цветов, все кадры точные", mOk);
  await sleep(260);
  await shot("05-male-pink");
  await card("anorak").getByRole("radio", { name: "тёмно-синий", exact: true }).click();
  await card("joggers").getByRole("radio", { name: "тёмно-синий", exact: true }).click();
  await card("halat").getByRole("button", { name: "Примерить" }).click();
  await waitFor(async () => (await frame()) === "m_front_navy_coat");
  check(vp.label, "М: халат, точный кадр", (await exact()) && (await frame()) === "m_front_navy_coat");
  await sleep(260);
  await shot("06-male-navy-coat");
  await page.getByRole("button", { name: "Вид сзади" }).locator("visible=true").click();
  await waitFor(async () => (await frame()) === "m_back_navy_coat");
  check(vp.label, "М: вид сзади в халате", (await exact()) && (await frame()) === "m_back_navy_coat");
  await sleep(260);
  await shot("07-male-back-coat");
  await page.getByRole("button", { name: "Вид спереди" }).locator("visible=true").click();
  await card("halat").getByRole("button", { name: "Снять" }).click();
  await card("anorak").getByRole("radio", { name: "изумрудный", exact: true }).click();
  await card("joggers").getByRole("radio", { name: "изумрудный", exact: true }).click();
  await page.getByRole("button", { name: "Женская модель" }).click();
  await waitFor(async () => (await frame()) === "f_front_emerald_nocoat");
  check(vp.label, "Ж снова точный кадр", (await exact()) && (await frame()) === "f_front_emerald_nocoat");

  // 5. зум + / −, перетаскивание, двойной тап
  await page.getByRole("button", { name: "Приблизить" }).click();
  await page.getByRole("button", { name: "Приблизить" }).click();
  await waitFor(async () => (await zoom()) > 1.7);
  check(vp.label, "зум +", (await zoom()) > 1.7, String(await zoom()));
  await page.getByRole("button", { name: "Отдалить" }).click();
  await waitFor(async () => (await zoom()) < 1.5);
  check(vp.label, "зум −", (await zoom()) > 1 && (await zoom()) < 1.5, String(await zoom()));
  await page.getByRole("button", { name: "Приблизить" }).click();
  const before = await stage.locator('[role="img"]').evaluate((e) => e.style.transform);
  const b = await stage.boundingBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  if (vp.opts.hasTouch) {
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await touch("touchStart", [[cx, cy]]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [[cx + i * 6, cy + i * 6]]);
    await touch("touchEnd", []);
  } else {
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(cx + i * 6, cy + i * 6);
    await page.mouse.up();
  }
  const after = await stage.locator('[role="img"]').evaluate((e) => e.style.transform);
  check(vp.label, "перетаскивание при зуме", before !== after, after);
  await sleep(250);
  await shot("08-zoomed-panned");
  // двойной тап / двойной клик: сброс
  if (vp.opts.hasTouch) { await page.touchscreen.tap(cx, cy); await sleep(80); await page.touchscreen.tap(cx, cy); }
  else await page.mouse.dblclick(cx, cy);
  await waitFor(async () => (await zoom()) === 1);
  check(vp.label, "двойной тап сбрасывает зум", (await zoom()) === 1);
  // щипок (два пальца, CDP) только на телефоне; на десктопе ctrl + колесо (щипок тачпада)
  if (vp.opts.hasTouch) {
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await touch("touchStart", [[cx - 20, cy], [cx + 20, cy]]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [[cx - 20 - i * 8, cy], [cx + 20 + i * 8, cy]]);
    await touch("touchEnd", []);
    await waitFor(async () => (await zoom()) > 1.5);
    check(vp.label, "щипок приближает", (await zoom()) > 1.5, String(await zoom()));
  } else {
    await page.mouse.move(cx, cy);
    await page.keyboard.down("Control");
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -60);
    await page.keyboard.up("Control");
    await waitFor(async () => (await zoom()) > 1.5);
    check(vp.label, "щипок тачпада (ctrl + колесо) приближает", (await zoom()) > 1.5, String(await zoom()));
  }
  if (vp.opts.hasTouch) { await page.touchscreen.tap(cx, cy); await sleep(80); await page.touchscreen.tap(cx, cy); }
  else await page.mouse.dblclick(cx, cy);
  await waitFor(async () => (await zoom()) === 1);

  // 6. аксессуары надеваются слоями, цвет в карточке меняет слой; кружка: «Скоро»
  const accSrc = (slug) => stage.evaluate((el, s) => [...el.querySelectorAll(`img[data-acc-layer="${s}"]`)].filter((i) => i.parentElement?.style.opacity === "1" && i.complete && i.naturalWidth > 0).map((i) => i.getAttribute("src")).at(-1) ?? null, slug);
  for (const slug of ["cap", "lanyard", "shopper", "sabo"]) {
    const c = card(slug);
    await c.scrollIntoViewIfNeeded();
    const tryBtn = c.getByRole("button", { name: "Примерить" });
    if (await tryBtn.count()) await tryBtn.click();
    const src = await waitFor(() => accSrc(slug));
    check(vp.label, `${slug}: надевается на модель`, src && src.startsWith("/looks/acc/f_"), String(src));
  }
  {
    const c = card("sabo");
    await c.getByRole("radio", { name: "чёрный" }).click();
    const src = await waitFor(async () => { const v = await accSrc("sabo"); return v?.endsWith("_sabo_black.webp") ? v : null; });
    check(vp.label, "сабо: цвет из карточки виден на модели", !!src, String(src));
    await card("dokerka").getByRole("radio", { name: "тёмно-синий" }).click();
    const dok = await waitFor(async () => { const v = await accSrc("dokerka"); return v?.endsWith("_dokerka_navy.webp") ? v : null; });
    const capGone = await waitFor(async () => !(await accSrc("cap")));
    check(vp.label, "докерка заменяет шапочку", !!dok && capGone, String(dok));
  }
  await sleep(300);
  await shot("08-accessories");
  {
    check(vp.label, "mug: есть примерка, «Скоро» нет", (await card("mug").locator("button[data-soon]").count()) === 0);
  }
  // 6б. футболка: кадр с футболкой, смена цвета футболки, брюки своего цвета; потом обратно медицинский верх
  {
    const c = card("tshirt");
    await c.scrollIntoViewIfNeeded();
    await c.getByRole("button", { name: "Примерить" }).click();
    const k1 = await waitFor(async () => { const v = await frame(); return v?.includes("_tee-") ? v : null; });
    check(vp.label, "футболка надевается", !!k1 && (await stage.getAttribute("data-exact")) === "1", String(k1));
    await c.getByRole("radio", { name: "серый" }).click();
    const k2 = await waitFor(async () => { const v = await frame(); return v?.endsWith("_tee-grey") ? v : null; });
    check(vp.label, "футболка: цвет меняется на модели", !!k2, String(k2));
    await sleep(300);
    await shot("08b-tshirt");
    const a = card("anorak");
    await a.scrollIntoViewIfNeeded();
    await a.getByRole("button", { name: "Примерить" }).click();
    const k3 = await waitFor(async () => { const v = await frame(); return v && !v.includes("_tee-") ? v : null; });
    check(vp.label, "медицинский верх заменяет футболку", !!k3, String(k3));
  }
  // 7. обзор 360: кнопка, все кадры, вращение перетаскиванием и стрелками
  await page.locator("button[data-view='360']:visible").click();
  const spinAttr = () => stage.getAttribute("data-spin");
  const sp0 = await waitFor(spinAttr);
  check(vp.label, "360: режим включён", !!sp0 && sp0.startsWith("f_nocoat_"), String(sp0));
  const loaded = await waitFor(() => stage.evaluate((el) => { const c = el.querySelector("canvas[data-spin-frame]"); if (!c || !c.width) return false; const d = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return d[3] > 0; }), 8000);
  check(vp.label, "360: кадр загружен", !!loaded);
  await sleep(3200); // автоповорот
  // подложка под моделью повторяет её контур: в центре закрывает знак, по бокам кадра прозрачна
  const under = await stage.locator("canvas[data-spin-under]").evaluate((c) => {
    const x = c.getContext("2d"), at = (px, py) => x.getImageData(Math.round(c.width * px), Math.round(c.height * py), 1, 1).data;
    const body = at(0.5, 0.35);
    return { body: body[3], color: `rgb(${body[0]}, ${body[1]}, ${body[2]})`, css: getComputedStyle(c).color, left: at(0.15, 0.35)[3], right: at(0.85, 0.35)[3] };
  });
  check(vp.label, "360: знак виден вплотную к модели", under.body === 255 && under.color === under.css && under.left === 0 && under.right === 0, JSON.stringify(under));
  const box360 = await stage.boundingBox();
  const spinBefore = (await spinAttr()).split(":")[1];
  await page.mouse.move(box360.x + box360.width / 2, box360.y + box360.height / 2);
  await page.mouse.down();
  await page.mouse.move(box360.x + box360.width / 2 - box360.width * 0.3, box360.y + box360.height / 2, { steps: 8 });
  await page.mouse.up();
  await sleep(700); // модель плавно догоняет палец и встаёт на кадр
  const spinAfter = (await spinAttr()).split(":")[1];
  check(vp.label, "360: перетаскивание вращает", spinBefore !== spinAfter, `${spinBefore} -> ${spinAfter}`);
  await shot("09-360");
  await page.locator("button[data-view='front']:visible").click();
  await sleep(300);

  // предзагрузка кадров пола
  const preloaded = await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("/looks/f_")).length);
  check(vp.label, "кадры Ж предзагружены", preloaded >= 12, `${preloaded} файлов`);
  await page.getByRole("button", { name: "Вид спереди" }).locator("visible=true").click().catch(() => {});
  await sleep(300);
  await shot("10-final");

  check(vp.label, "нет ошибок в консоли", errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}
await browser.close();

const fails = results.filter((r) => !r.ok);
writeFileSync(path.join(out, "results.json"), JSON.stringify({ base, date: new Date().toISOString(), pass: results.length - fails.length, fail: fails.length, results }, null, 2));
console.log(`\n${results.length - fails.length}/${results.length} PASS, скриншоты: ${path.relative(process.cwd(), out)}`);
process.exit(fails.length ? 1 : 0);
