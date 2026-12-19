#!/usr/bin/env node
// Путь покупателя целиком, Chromium и WebKit, 390/768/1440:
// главная -> каталог -> примерочная (верх и брюки разных цветов, 360) -> карточка -> корзина -> оформление -> тестовая
// оплата -> «Заказ оплачен». На каждом экране: нет ошибок в консоли, нет горизонтальной прокрутки, снимок экрана.
// Заказы оформляются, поэтому только локальный адрес (PAYMENTS_PROVIDER=test DELIVERY_PROVIDER=none).
//   node tests/e2e/buyer.mjs [baseUrl] [--browser=chromium|webkit] [--vp=390,768,1440] [--out=artifacts/buyer]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) { console.error("Тест оформляет заказ: только локальный адрес"); process.exit(2); }
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const name = opt("browser", "chromium"), vps = opt("vp", "390,768,1440").split(",").map(Number);
const out = path.resolve(opt("out", "artifacts/buyer"));
mkdirSync(out, { recursive: true });

let pass = 0; const fails = [];
const browser = await pw[name].launch();
for (const w of vps) {
  const mobile = w < 768;
  const ctx = await browser.newContext({ viewport: { width: w, height: mobile ? 844 : w < 1024 ? 1024 : 900 }, locale: "ru-RU", hasTouch: mobile, isMobile: mobile, serviceWorkers: "block" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-12-19T00:00:00Z" })); } catch {} });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/_rsc=[\s\S]*access control checks/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => { if (!/_rsc=[\s\S]*access control checks/.test(String(e))) errors.push(String(e).slice(0, 200)); });
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  const check = (title, ok, info = "") => { if (ok) pass++; else fails.push(`[${name} ${w}] ${title} ${info}`); console.log(`${ok ? "PASS" : "FAIL"} [${name} ${w}] ${title}${ok ? "" : ` ${info}`}`); };
  const screen = async (title) => {
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${title}: нет горизонтальной прокрутки`, over <= 1, `лишних ${over} px`);
    await page.screenshot({ path: path.join(out, `${name}-${w}-${title.replace(/\s+/g, "-")}.png`) });
  };
  const items = () => page.evaluate(() => JSON.parse(localStorage.getItem("medform-cart") ?? "{}").state?.items ?? []);
  const stage = page.locator("[data-look-photo]:visible");
  const card = (slug) => page.locator(`article[data-card="${slug}"]:visible`);
  const radio = async (slug, label) => { const r = card(slug).getByRole("radio", { name: label, exact: true }); await r.scrollIntoViewIfNeeded(); await r.click(); await page.waitForTimeout(150); if ((await r.getAttribute("aria-checked")) !== "true") await r.click(); };
  const attr = (key, value) => page.waitForFunction(([k, v]) => [...document.querySelectorAll("[data-look-photo]")].some((e) => e.offsetWidth && (e.getAttribute(k) ?? "").startsWith(v)), [key, value], { timeout: 15000 }).then(() => true, () => false);
  try {
    await page.goto(base, { waitUntil: "load" });
    await screen("1 главная");
    await page.locator('main a[href^="/catalog"]:visible').first().click();
    await page.waitForURL(/\/catalog/);
    await stage.waitFor();
    check("каталог: образ по умолчанию на модели", await attr("data-frame", "f_front_pink_nocoat"));
    check("обувь не выбрана: на модели нет сабо с фото", await stage.locator('img[data-acc-layer="barefoot"]').first().waitFor().then(() => true, () => false));
    await radio("anorak", "тёмно-синий"); await radio("joggers", "белый");
    await radio("anorak", "S-M"); await radio("joggers", "L-XL");
    check("примерочная: тёмно-синий верх и белые брюки", await attr("data-frame", "f_front_navy_nocoat_pants-white"));
    await page.evaluate(() => scrollTo(0, 0));
    await screen("2 примерочная");
    await page.locator('button[data-view="360"]:visible').first().click();
    check("360: обзор в выбранных цветах", await attr("data-spin", "f_nocoat.navy.white"));
    check("360: до поворота есть подпись про белые сабо", await page.locator("[data-spin-note]:visible").first().waitFor().then(() => true, () => false));
    await page.waitForTimeout(3500);
    const b = await stage.boundingBox(), i0 = await stage.getAttribute("data-spin");
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
    for (let k = 1; k <= 10; k++) { await page.mouse.move(b.x + b.width / 2 - k * 9, b.y + b.height / 2); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.waitForTimeout(2000); // докрутка по инерции: снимок стоящей модели
    check("360: модель поворачивается", (await stage.getAttribute("data-spin")) !== i0);
    check("360: плашка про сабо не закрывает ноги после поворота", (await page.locator("[data-spin-note]:visible").count()) === 0);
    await screen("3 обзор 360");
    await page.getByRole("button", { name: /^Добавить (весь образ в корзину|образ)$/ }).locator("visible=true").first().click();
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem("medform-cart") ?? "{}").state?.items ?? []).length === 2, null, { timeout: 8000 });
    check("образ в корзине: верх и брюки своих цветов", (await items()).map((i) => `${i.slug}.${i.color}.${i.size}`).sort().join() === "anorak.navy.S-M,joggers.white.L-XL");

    await page.goto(`${base}/product/sabo`, { waitUntil: "load" });
    await page.getByRole("radiogroup", { name: /Цвет/ }).getByRole("radio", { name: "чёрный", exact: true }).click();
    await page.locator("#size-group").getByRole("radio", { name: "40", exact: true }).click();
    await screen("4 карточка");
    await page.getByRole("button", { name: "В корзину" }).locator("visible=true").first().click();
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem("medform-cart") ?? "{}").state?.items ?? []).length === 3, null, { timeout: 8000 });
    check("карточка: чёрные сабо 40 в корзине", (await items()).some((i) => i.slug === "sabo" && i.color === "black" && i.size === "40"));

    await page.goto(`${base}/cart`, { waitUntil: "load" });
    check("корзина: сумма 9 200 ₽", await page.waitForFunction(() => /9\s?200\s?₽/.test(document.querySelector("main")?.textContent ?? ""), null, { timeout: 10000 }).then(() => true, () => false));
    await screen("5 корзина");
    await page.locator('a[href="/checkout"][aria-disabled="false"]:visible').first().click();
    await page.waitForURL(/\/checkout/);
    await page.locator('input[name="deliveryMethod"]').first().waitFor();
    await page.locator("#name").fill("Тест Покупатель"); await page.locator("#phone").fill("+7 900 000-00-00");
    await page.locator("#email").fill("qa@example.com"); await page.locator("#city").fill("Казань");
    await page.locator('input[name="deliveryMethod"][value="self"]').check();
    await page.locator("#consentPd").check();
    await screen("6 оформление");
    await page.locator('button[type="submit"]:visible').click();
    await page.waitForURL(/\/pay\/test\//);
    check("оплата: сумма 9 200", /9\s?200/.test(await page.locator("[data-pay-amount]").innerText()));
    await page.getByRole("button", { name: "Оплатить", exact: true }).click();
    await page.waitForURL(/\/order\//);
    check("заказ оплачен", (await page.locator("[data-order-status]").getAttribute("data-order-status")) === "paid");
    await screen("7 заказ");
    check("корзина после заказа пуста", (await items()).length === 0);
  } catch (e) { check("сценарий дошёл до конца", false, String(e).slice(0, 400)); await page.screenshot({ path: path.join(out, `${name}-${w}-сбой.png`) }).catch(() => {}); }
  check("нет ошибок в консоли и ответов 4xx/5xx", errors.length === 0, [...new Set(errors)].slice(0, 5).join(" | "));
  await ctx.close();
}
await browser.close();
for (const f of fails) console.log("FAIL", f);
console.log(`${name}: ${pass}/${pass + fails.length} PASS`);
process.exit(fails.length ? 1 : 0);
