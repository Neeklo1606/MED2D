#!/usr/bin/env node
// Кабинет покупателя и заказ на отделение: проверка на 375 и 1440.
//   node tests/e2e/account.mjs [baseUrl] [--out=artifacts/account]
// Сервер должен работать без SMTP и с AUTH_DEV_CODE=true (или в dev-режиме): код входа показывается на странице.
// Шаги: заказ через /checkout, вход в /account по коду, заказ в списке и шкала статусов, карточка заказа с историей,
// повтор заказа (товары в корзине), профиль и адрес, выход, «Кабинет» в шапке, форма /team-order, нет ошибок в консоли.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
// networkidle с запасом: на стейдже хостинг дописывает Метрику, и сеть может не затихнуть
async function gotoIdle(page, url) {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
}
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const out = path.resolve(args.find((a) => a.startsWith("--out="))?.slice(6) ?? "artifacts/account");
mkdirSync(out, { recursive: true });

const VPS = [
  { label: "375", opts: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } },
  { label: "1440", opts: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
];
const CART = [
  { slug: "anorak", color: "pink", size: "S-M", qty: 1 },
  { slug: "joggers", color: "pink", size: "S-M", qty: 2 },
];

const results = [];
const check = (vp, name, ok, info = "") => { results.push({ vp, name, ok: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"} [${vp}] ${name}${info ? ` (${info})` : ""}`); };
const run = Date.now().toString(36);

const browser = await chromium.launch();
for (const vp of VPS) {
  const ctx = await browser.newContext({ ...vp.opts, locale: "ru-RU" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: new Date().toISOString() })); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  const shot = (name, full = true) => page.screenshot({ path: path.join(out, `${vp.label}-${name}.png`), fullPage: full });
  const email = `e2e-${vp.label}-${run}@example.com`;
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  try {
    // 0. «Кабинет» в шапке
    await page.goto(`${base}/catalog`, { waitUntil: "domcontentloaded" });
    const accLink = page.locator("header [data-account-link]:visible");
    check(vp.label, "в шапке есть вход в кабинет", (await accLink.count()) === 1, await accLink.first().getAttribute("href"));

    // 1. заказ через оформление
    await page.evaluate((items) => localStorage.setItem("medform-cart", JSON.stringify({ state: { items }, version: 0 })), CART);
    await gotoIdle(page, `${base}/checkout`);
    await page.fill("#name", "Анна Проверка");
    await page.fill("#phone", "+7 900 123-45-67");
    await page.fill("#email", email);
    await page.fill("#city", "Казань");
    await page.fill("#address", "ул. Баумана, 1, пункт выдачи");
    await page.check("#consentPd");
    await page.getByRole("button", { name: /Отправить заявку/ }).click();
    await page.waitForURL(/\/order\//, { timeout: 15000 });
    const number = (await page.locator("strong.font-display").first().innerText()).trim();
    check(vp.label, "заказ оформлен", /^MF-\d+$/.test(number), number);

    // 2. вход по коду
    await gotoIdle(page, `${base}/account`);
    check(vp.label, "без входа /account ведёт на страницу входа", page.url().includes("/account/login"));
    await shot("01-login");
    await page.fill("#acc-email", email);
    await page.getByRole("button", { name: "Получить код" }).click();
    const dev = page.locator("[data-dev-code]");
    await dev.waitFor({ timeout: 10000 });
    const code = await dev.getAttribute("data-dev-code");
    check(vp.label, "код показан в тестовом режиме", /^\d{6}$/.test(code ?? ""));
    await shot("02-code");
    await page.fill("#acc-code", code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Войти" }).click();
    await page.locator("#code-error").waitFor({ timeout: 10000 });
    check(vp.label, "неверный код отклонён", (await page.locator("#code-error").innerText()).includes("Неверный код"));
    await page.fill("#acc-code", code);
    await page.getByRole("button", { name: "Войти" }).click();
    await page.waitForURL((u) => u.pathname === "/account", { timeout: 15000 });
    await page.waitForLoadState("networkidle");

    // 3. мои заказы
    const card = page.locator(`[data-order="${number}"]`);
    check(vp.label, "заказ виден в кабинете", (await card.count()) === 1);
    check(vp.label, "статус и шкала этапов", (await card.locator("[data-status]").innerText()).includes("Новая") && (await card.locator('[aria-current="step"]').count()) === 1);
    check(vp.label, "email покупателя в шапке кабинета", (await page.locator("[data-account-email]").innerText()) === email);
    check(vp.label, "нет горизонтальной прокрутки (заказы)", await noOverflow());
    await shot("03-orders");

    // 4. карточка заказа
    await card.getByRole("link", { name: "Подробнее" }).click();
    await page.waitForURL(new RegExp(`/account/orders/${number}`));
    await page.locator("[data-timeline]").waitFor();
    check(vp.label, "карточка заказа: история статусов", (await page.locator("[data-timeline] li").count()) >= 1);
    check(vp.label, "карточка заказа: товары", (await page.getByText("Медицинские брюки").count()) >= 1);
    const deliv = await page.locator("[data-delivery]").first().innerText().catch(() => "");
    check(vp.label, "карточка заказа: способ получения подписан верно", /^(Доставка по России|Доставка курьером по городу|Самовывоз)/.test(deliv), deliv.slice(0, 60));
    await shot("04-order-detail");

    // 5. повтор заказа
    await page.evaluate(() => localStorage.setItem("medform-cart", JSON.stringify({ state: { items: [] }, version: 0 })));
    await page.locator(`[data-repeat="${number}"]`).click();
    await page.waitForURL(/\/cart$/, { timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const items = await page.evaluate(() => JSON.parse(localStorage.getItem("medform-cart") ?? "{}")?.state?.items ?? []);
    const same = CART.every((c) => items.some((i) => i.slug === c.slug && i.color === c.color && i.size === c.size && i.qty === c.qty));
    check(vp.label, "повтор заказа: товары в корзине", same && items.length === CART.length, JSON.stringify(items));
    await page.getByText("Медицинские брюки").first().waitFor({ timeout: 10000 });
    await shot("05-repeat-cart", false);

    // 6. профиль и адреса
    await gotoIdle(page, `${base}/account/profile`);
    check(vp.label, "профиль подставлен из заказа", (await page.inputValue("#p-name")) === "Анна Проверка");
    await page.fill("#p-phone", "+7 900 765-43-21");
    await page.getByRole("button", { name: "Сохранить" }).click();
    await page.getByRole("status").filter({ hasText: "Сохранено" }).waitFor({ timeout: 10000 });
    check(vp.label, "профиль сохранён", true);
    await page.fill("#a-label", "Работа");
    await page.fill("#a-city", "Казань");
    await page.fill("#a-address", "ул. Карла Маркса, 10");
    await page.locator("form").filter({ has: page.locator("#a-city") }).getByRole("button", { name: "Добавить адрес" }).click();
    await page.locator("[data-address]").first().waitFor({ timeout: 10000 });
    check(vp.label, "адрес сохранён", (await page.locator("[data-address]").count()) === 1);
    await page.reload({ waitUntil: "networkidle" });
    check(vp.label, "телефон сохранён после перезагрузки", (await page.inputValue("#p-phone")).replace(/\D/g, "") === "79007654321");
    check(vp.label, "нет горизонтальной прокрутки (профиль)", await noOverflow());
    await shot("06-profile");

    // 6б. оформление подставляет контакты и адреса из кабинета
    await page.evaluate((items) => { localStorage.setItem("medform-cart", JSON.stringify({ state: { items }, version: 0 })); sessionStorage.removeItem("medform-checkout-draft"); }, CART.slice(0, 1));
    await gotoIdle(page, `${base}/checkout`);
    check(vp.label, "оформление: имя, телефон и email из кабинета", (await page.inputValue("#name")) === "Анна Проверка" && (await page.inputValue("#phone")).replace(/\D/g, "") === "79007654321" && (await page.inputValue("#email")) === email);
    const chip = page.locator("[data-saved-addresses] button").first();
    check(vp.label, "оформление: сохранённый адрес можно выбрать", (await chip.count()) === 1 && (await page.inputValue("#city")) === "Казань");
    await chip.click();
    check(vp.label, "оформление: адрес подставлен", (await page.inputValue("#address")) === "ул. Карла Маркса, 10");
    await page.evaluate(() => { localStorage.setItem("medform-cart", JSON.stringify({ state: { items: [] }, version: 0 })); sessionStorage.removeItem("medform-checkout-draft"); });

    // 7. выход
    await page.goto(`${base}/account`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Выйти" }).click();
    await page.waitForURL(/\/account\/login/, { timeout: 10000 });
    await page.goto(`${base}/account`, { waitUntil: "domcontentloaded" });
    check(vp.label, "после выхода кабинет закрыт", page.url().includes("/account/login"));

    // 8. заказ на отделение
    await gotoIdle(page, `${base}/team-order`);
    await page.getByRole("button", { name: "Отправить заявку" }).click();
    await page.getByText("Укажите организацию или отделение").waitFor({ timeout: 10000 });
    check(vp.label, "заказ на отделение: ошибки без заполнения", (await page.getByText("Нужно согласие").count()) === 1);
    await page.fill("#team-organisation", "ГКБ №1, хирургическое отделение");
    await page.fill("#team-name", "Ольга Петрова");
    await page.fill("#team-phone", "+7 900 111-22-33");
    await page.fill("#team-email", `team-${vp.label}-${run}@example.com`);
    await page.fill("#team-quantity", "24");
    await page.locator('[data-color="navy"]').click();
    await page.locator('[data-color="white"]').click();
    await page.fill("#team-comment", "Нужны верх и брюки, логотип на груди");
    await page.locator("form").getByRole("checkbox", { name: /Согласен|согласие/i }).check().catch(async () => page.locator('form input[type="checkbox"]').check());
    check(vp.label, "заказ на отделение: нет горизонтальной прокрутки", await noOverflow());
    await shot("07-team-form");
    await page.getByRole("button", { name: "Отправить заявку" }).click();
    await page.locator("[data-team-sent]").waitFor({ timeout: 10000 });
    check(vp.label, "заказ на отделение отправлен", true);
    await shot("08-team-sent", false);
  } catch (e) {
    check(vp.label, "сценарий без исключений", false, String(e).split("\n")[0]);
    await shot("error").catch(() => {});
  }
  const relevant = errors.filter((e) => !/mc\.yandex|favicon|status of 422/.test(e));
  check(vp.label, "нет ошибок в консоли", relevant.length === 0, relevant.slice(0, 3).join(" | "));
  await ctx.close();
}
await browser.close();

const failed = results.filter((r) => !r.ok);
writeFileSync(path.join(out, "results.json"), JSON.stringify({ base, at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
