#!/usr/bin/env node
// Вёрстка всех страниц на 390 / 768 / 1440 в Chromium и WebKit:
//   нет горизонтальной прокрутки, нет ошибок в консоли и 4xx по своим файлам, сдвиг вёрстки (CLS) < 0,1
//   при загрузке и при переключении цвета в карточке; скриншот каждой страницы в artifacts/responsive/.
// Страницы: главная, примерочная, карточки, корзина, оформление, заказ, кабинет (вход), админка (вход, заказы,
// каталог, товар с блоком «Обзор 360», тексты).
//   node tests/e2e/responsive.mjs [baseUrl] [--browser=chromium|webkit] [--vp=390,768,1440] [--email=owner@medform.test]
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3400").replace(/\/$/, "");
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const browserName = opt("browser", "chromium");
const vps = opt("vp", "390,768,1440").split(",").map(Number);
const email = opt("email", "owner@medform.test");
const outDir = `artifacts/responsive/${browserName}`;
mkdirSync(outDir, { recursive: true });

const order = await fetch(`${base}/api/orders`, {
  method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
  body: JSON.stringify({ name: "Тест Вёрстка", phone: "+7 900 555-12-34", email: "layout@medform.test", city: "Москва", deliveryMethod: "self", consentPd: true, items: [{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }] }),
}).then((r) => r.json());
if (!order?.token) throw new Error(`заказ не создан: ${JSON.stringify(order)}`);

const rows = [];
const rec = (vp, page, name, ok, info = "") => rows.push({ browser: browserName, vp, page, name, ok: !!ok, info: ok ? "" : String(info) });
const browser = await pw[browserName].launch(browserName === "chromium" ? { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : {});
for (const w of vps) {
  const mobile = w < 768;
  const ctx = await browser.newContext({ viewport: { width: w, height: mobile ? 844 : w < 1024 ? 1024 : 900 }, locale: "ru-RU", hasTouch: mobile, serviceWorkers: "block" });
  await ctx.addInitScript(() => {
    try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-12-18T00:00:00Z" })); } catch {}
    // CLS: сумма сдвигов без недавнего ввода
    window.__cls = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch { window.__cls = -1; }
  });
  const page = await ctx.newPage();
  let errors = [];
  // WebKit пишет оборванную при переходе предзагрузку страниц Next (?_rsc=) как «access control checks»: это не ошибка сайта
  page.on("console", (m) => { if (m.type() === "error" && !/mc\.yandex|Metrika|favicon/i.test(m.text()) && !/_rsc=[\s\S]*access control checks/.test(m.text())) errors.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => { if (!/_rsc=[\s\S]*access control checks/.test(String(e))) errors.push(String(e).slice(0, 160)); });
  page.on("response", (r) => { const u = new URL(r.url()); if (u.origin === base && r.status() >= 400 && !u.pathname.startsWith("/api/")) errors.push(`HTTP ${r.status()} ${u.pathname}`); });
  const check = async (name, url, after) => {
    errors = [];
    await page.goto(url, { waitUntil: "load" });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    if (after) await after();
    await page.waitForTimeout(400);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, cls: window.__cls }));
    rec(w, name, "нет горизонтальной прокрутки", m.sw <= m.cw + 1, `${m.sw}>${m.cw}`);
    if (m.cls >= 0) rec(w, name, "CLS < 0,1", m.cls < 0.1, m.cls.toFixed(3));
    rec(w, name, "нет ошибок и 4xx", errors.length === 0, [...new Set(errors)].slice(0, 4).join(" | "));
    await page.screenshot({ path: `${outDir}/${w}-${name}.png`, fullPage: false });
  };
  await check("home", `${base}/`);
  await check("catalog", `${base}/catalog`);
  await check("product-anorak", `${base}/product/anorak`, async () => {
    // переключение цвета: сдвиг вёрстки при смене не больше 0,02
    const before = await page.evaluate(() => window.__cls);
    for (const c of ["синий", "розовый", "белый"]) { await page.getByRole("radiogroup", { name: /Цвет/ }).getByRole("radio", { name: c, exact: true }).click(); await page.waitForTimeout(300); }
    const d = (await page.evaluate(() => window.__cls)) - before;
    if (before >= 0) rec(w, "product-anorak", "смена цвета без сдвига вёрстки", d < 0.02, d.toFixed(3));
  });
  await check("product-cap", `${base}/product/cap`);
  await check("product-mug", `${base}/product/mug`);
  // корзина с товаром
  await page.goto(`${base}/product/anorak`, { waitUntil: "load" });
  await page.locator("#size-group").getByRole("radio", { name: "S-M", exact: true }).click().catch(() => {});
  await page.getByRole("button", { name: "В корзину" }).first().click().catch(() => {});
  await page.waitForTimeout(400);
  await check("cart", `${base}/cart`);
  await check("checkout", `${base}/checkout`);
  await check("order", `${base}/order/${order.token}`);
  await check("account-login", `${base}/account/login`);
  // админка
  errors = [];
  await page.goto(`${base}/admin`, { waitUntil: "load" });
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Получить код" }).click();
  await page.getByLabel("Код из письма").waitFor();
  const code = await page.locator("[data-dev-code]").getAttribute("data-dev-code").catch(() => null);
  await page.screenshot({ path: `${outDir}/${w}-admin-login.png` });
  await page.getByLabel("Код из письма").fill(code ?? "");
  await page.getByRole("button", { name: "Войти" }).click();
  const inAdmin = await page.waitForURL(/\/admin\/orders/, { timeout: 15000 }).then(() => true, () => false);
  rec(w, "admin", "вход по коду", inAdmin, page.url());
  if (inAdmin) {
    await check("admin-orders", `${base}/admin/orders`);
    await check("admin-catalog", `${base}/admin/catalog`);
    const href = await page.locator('a[href^="/admin/catalog/"]').filter({ hasText: /Шапочка/ }).first().getAttribute("href").catch(() => null);
    if (href) await check("admin-product", `${base}${href}`, async () => {
      rec(w, "admin-product", "блок «Обзор 360» с цветами", (await page.locator('[data-testid="spin-list"] li').count()) >= 6);
      await page.locator('[data-testid="spin-form"]').scrollIntoViewIfNeeded();
    });
    else rec(w, "admin-product", "товар найден в каталоге админки", false);
    await check("admin-content", `${base}/admin/content`);
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`artifacts/responsive/${browserName}.json`, JSON.stringify(rows, null, 1));
const fail = rows.filter((r) => !r.ok);
for (const f of fail) console.log("FAIL", `[${f.browser} ${f.vp}] ${f.page}: ${f.name} ${f.info}`);
console.log(`${browserName}: ${rows.length - fail.length}/${rows.length} PASS`);
process.exit(fail.length ? 1 : 0);
