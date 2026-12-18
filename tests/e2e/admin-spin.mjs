#!/usr/bin/env node
// Админка: менеджер загружает обзор 360 для цвета без разработчика.
// Вход по коду → товар «Шапочка» → «Обзор 360»: 12 кадров для тёмно-синего → на карточке /product/cap
// последний слайд крутит загруженные кадры (/media/...) → удаление возвращает готовый набор.
//   node tests/e2e/admin-spin.mjs [baseUrl] [--email=owner@medform.test] [--browser=chromium|webkit]
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const email = opt("email", "owner@medform.test");
if (!/localhost|127\.0\.0\.1/.test(base) && !args.includes("--allow-remote")) { console.error("меняет данные: только локально или с --allow-remote"); process.exit(2); }
const dir = "public/products/sabo/spin/white";
const files = readdirSync(dir).filter((f) => f.endsWith(".webp")).sort().filter((_, i) => i % 3 === 0).map((f) => path.resolve(dir, f));

let pass = 0, fail = 0;
const check = (name, ok, info = "") => { if (ok) pass++; else fail++; console.log(ok ? "PASS" : "FAIL", name, ok ? "" : info); };
const b = await pw[opt("browser", "chromium")].launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-12-18T00:00:00Z" })); } catch {} });
const page = await ctx.newPage();
await page.goto(`${base}/admin`, { waitUntil: "load" });
await page.getByLabel("Email").fill(email);
await page.getByRole("button", { name: "Получить код" }).click();
await page.getByLabel("Код из письма").waitFor();
await page.getByLabel("Код из письма").fill((await page.locator("[data-dev-code]").getAttribute("data-dev-code")) ?? "");
await page.getByRole("button", { name: "Войти" }).click();
await page.waitForURL(/\/admin\/orders/, { timeout: 15000 });
await page.goto(`${base}/admin/catalog`, { waitUntil: "load" });
const href = await page.locator('a[href^="/admin/catalog/"]').filter({ hasText: /Шапочка/ }).first().getAttribute("href");
await page.goto(`${base}${href}`, { waitUntil: "load" });
const form = page.locator('[data-testid="spin-form"]');
await form.locator('input[type="file"]').setInputFiles(files);
await form.locator("select").selectOption("navy");
await form.getByRole("button", { name: "Загрузить 360" }).click();
check("загрузка: сообщение об успехе", await page.getByText(`Обзор 360 загружен: ${files.length} кадров`).waitFor({ timeout: 20000 }).then(() => true, () => false));
const row = page.locator('[data-testid="spin-list"] li').filter({ hasText: "Тёмно-синий" });
check("в списке: загружен", /загружен, 12 кадров/.test(await row.innerText()), await row.innerText());

const shop = await ctx.newPage();
await shop.goto(`${base}/product/cap`, { waitUntil: "networkidle" });
const id = await shop.locator("[data-spin360]").getAttribute("data-spin360");
check("карточка: слайд 360 из админки", id?.startsWith("up:/media/products/spin-"), id);
const next = shop.getByRole("button", { name: "Следующее фото" });
for (let k = 0; k < 10 && (await next.isEnabled()); k++) { await next.click({ timeout: 1500 }).catch(() => {}); await shop.waitForTimeout(450); }
const sp = shop.locator("[data-spin360]");
const loaded = await shop.waitForFunction(() => Number(document.querySelector("[data-spin360]")?.getAttribute("data-spin-loaded")) >= 12, null, { timeout: 15000 }).then(() => true, () => false);
check("карточка: 12 кадров загружены", loaded, await sp.getAttribute("data-spin-loaded"));

page.once("dialog", (d) => d.accept());
await row.getByRole("button", { name: "Удалить" }).click();
await page.getByText("Обзор 360 удалён").waitFor({ timeout: 15000 }).catch(() => {});
await page.reload({ waitUntil: "load" });
const after = await page.locator('[data-testid="spin-list"] li').filter({ hasText: "Тёмно-синий" }).innerText();
check("удаление: готовый набор снова", /готовый, 36 кадров/.test(after), after);
// витрина обновляется сразу после записи (страница пересобирается при следующем запросе); запас до 30 с
let id2 = null;
for (let k = 0; k < 10 && id2 !== "cap/navy"; k++) {
  await shop.goto(`${base}/product/cap`, { waitUntil: "load" });
  id2 = await shop.locator("[data-spin360]").getAttribute("data-spin360");
  if (id2 !== "cap/navy") await shop.waitForTimeout(3000);
}
check("карточка: снова готовый 360", id2 === "cap/navy", id2);
await b.close();
console.log(`${pass}/${pass + fail} PASS`);
process.exit(fail ? 1 : 0);
