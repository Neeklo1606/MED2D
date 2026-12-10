#!/usr/bin/env node
// Админка: вход по коду, статус заказа, цена товара и текст сайта с проверкой на витрине. 375 и 1440.
//   node tests/e2e/admin.mjs --base=http://localhost:3000 [--email=owner@medform.test] [--log=/path/server.log] [--out=artifacts/admin]
// Код входа берётся из плашки режима разработки (data-dev-code) или из лога сервера (--log), если почта настроена.
// После проверки цена и текст возвращаются как были.
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require("/opt/node22/lib/node_modules/playwright"); }
const { chromium } = playwright;

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const base = (opt("base") ?? args.find((a) => !a.startsWith("--")) ?? "http://localhost:3000").replace(/\/$/, "");
const email = opt("email", "owner@medform.test");
const log = opt("log");
const out = path.resolve(opt("out", "artifacts/admin"));
const PRODUCT = opt("product", "joggers");
const FIELD = "product.buy.add";
mkdirSync(out, { recursive: true });

const VPS = [
  { label: "375", opts: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, status: ["confirmed", "Подтверждён"] },
  { label: "1440", opts: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, status: ["shipped", "Отправлен"] },
];

const results = [];
const check = (vp, name, ok, info = "") => { results.push({ vp, name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"} [${vp}] ${name}${info ? ` (${info})` : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 8000, step = 150) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < timeout) { try { v = await fn(); } catch { v = null; } if (v) return v; await sleep(step); }
  return v;
}
const norm = (s) => String(s ?? "").replace(/[\s  ]+/g, " ").trim();

/** Переход и ожидание тишины в сети (не дольше 5 с: prefetch ссылок может идти долго). */
async function go(p, url) {
  await p.goto(url, { waitUntil: "load" });
  await p.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
}

async function createOrder(tag) {
  const r = await fetch(`${base}/api/orders`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: `Тест Админка ${tag}`, phone: "+7 900 555-12-34", email: "e2e@medform.test", city: "Москва", deliveryMethod: "pickup",
      address: "ПВЗ СДЭК, ул. Тестовая, 1", consentPd: true, items: [{ slug: "anorak", color: "navy", size: "M", qty: 1 }, { slug: PRODUCT, color: "navy", size: "M", qty: 2 }],
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`order create failed ${r.status} ${JSON.stringify(j)}`);
  return j.number;
}

function codeFromLog(after) {
  if (!log) return null;
  const lines = readFileSync(log, "utf8").split("\n").slice(Math.max(0, after - 1));
  const hits = lines.map((l) => /код входа для (\S+): (\d{6})/.exec(l)).filter((m) => m && m[1] === email.toLowerCase());
  return hits.at(-1)?.[2] ?? null;
}
const logLines = () => (log ? readFileSync(log, "utf8").split("\n").length : 0);

// доступ без входа
{
  const r1 = await fetch(`${base}/api/admin/export/orders`, { redirect: "manual" });
  check("api", "без входа: /api/admin -> 401", r1.status === 401, String(r1.status));
  const r2 = await fetch(`${base}/admin/settings`, { redirect: "manual" });
  check("api", "без входа: /admin -> вход", r2.status === 307 && (r2.headers.get("location") ?? "").includes("/admin/login"), `${r2.status} ${r2.headers.get("location")}`);
  const r3 = await fetch(`${base}/admin/orders`, { redirect: "manual", headers: { cookie: "mf_admin=eyJ1aWQiOjF9.forged" } });
  check("api", "поддельная cookie не пускает", r3.status === 307, String(r3.status));
}

const browser = await chromium.launch();
for (const vp of VPS) {
  const ctx = await browser.newContext({ ...vp.opts, locale: "ru-RU", serviceWorkers: "block" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-cookies", "accepted"); localStorage.setItem("medform-cookie", "1"); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/mc\.yandex|eval\(\) is not supported|Failed to load resource.*(401|404)/i.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept());
  const shot = async (name) => { await sleep(450); return page.screenshot({ path: path.join(out, `${vp.label}-${name}.png`), fullPage: true }); };
  const noOverflow = async (name) => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    check(vp.label, `${name}: без горизонтальной прокрутки`, w <= vp.opts.viewport.width + 1, `scrollWidth ${w}`);
  };

  const number = await createOrder(vp.label);
  check(vp.label, "заказ для проверки создан", Boolean(number), number);

  // 1. вход
  await go(page, `${base}/admin`);
  check(vp.label, "/admin ведёт на вход", page.url().includes("/admin/login"), page.url());
  const before = logLines();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Получить код" }).click();
  await page.getByLabel("Код из письма").waitFor();
  const dev = page.locator("[data-dev-code]");
  const code = (await dev.count()) ? await dev.getAttribute("data-dev-code") : await waitFor(() => codeFromLog(before), 5000);
  check(vp.label, "код получен (плашка или лог)", /^\d{6}$/.test(code ?? ""), code ? "есть" : "нет");
  await shot("01-login-code");
  await page.getByLabel("Код из письма").fill("000000");
  await page.getByRole("button", { name: "Войти" }).click();
  check(vp.label, "неверный код отклонён", await waitFor(() => page.getByText("Неверный код").isVisible()));
  await page.getByLabel("Код из письма").fill(code ?? "");
  await page.getByRole("button", { name: "Войти" }).click();
  await page.waitForURL(/\/admin\/orders/, { timeout: 15000 });
  const cookie = (await ctx.cookies()).find((c) => c.name === "mf_admin");
  check(vp.label, "вход: cookie httpOnly", cookie?.httpOnly === true);

  // 2. заказы: поиск, карточка, смена статуса
  await page.getByLabel("Поиск").fill(number);
  await page.getByRole("button", { name: "Найти" }).click();
  await page.waitForURL(/q=/);
  const row = page.locator(`[data-order="${number}"]`);
  check(vp.label, "поиск по номеру находит заказ", await waitFor(() => row.isVisible()));
  await noOverflow("заказы");
  await shot("02-orders");
  await row.click();
  await page.waitForURL(/\/admin\/orders\/\d+/);
  const form = page.getByTestId("status-form");
  await form.locator("select[name=status]").selectOption(vp.status[0]);
  const comment = `e2e ${vp.label}: статус ${vp.status[1]}`;
  await form.locator("textarea[name=comment]").fill(comment);
  await form.getByRole("button", { name: "Сменить статус" }).click();
  check(vp.label, `статус сменён на «${vp.status[1]}»`, await waitFor(async () => (await page.getByTestId("history").innerText()).includes(comment), 10000));
  check(vp.label, "история: статус и автор", (await page.getByTestId("history").innerText()).includes(email));
  await noOverflow("заказ");
  await shot("03-order");

  // 3. каталог: цена товара -> витрина
  await go(page, `${base}/admin/catalog`);
  await noOverflow("каталог");
  await shot("04-catalog");
  await page.locator(`[data-product="${PRODUCT}"]`).click();
  await page.waitForURL(/\/admin\/catalog\/\d+/);
  const priceInput = page.getByTestId("price");
  const oldPrice = await priceInput.inputValue();
  const newPrice = vp.label === "375" ? "3175" : "3240";
  await priceInput.fill(newPrice);
  const pform = page.getByTestId("product-form");
  await pform.getByRole("button", { name: "Сохранить" }).click();
  check(vp.label, "цена товара сохранена", await waitFor(() => pform.locator("[data-saved]").isVisible(), 10000));
  await noOverflow("товар");
  await shot("05-product");
  const shop = await ctx.newPage();
  const want = new Intl.NumberFormat("ru-RU").format(Number(newPrice));
  const priceShown = await waitFor(async () => {
    await shop.goto(`${base}/product/${PRODUCT}`, { waitUntil: "domcontentloaded" });
    return norm(await shop.locator("[data-price]").first().innerText()).includes(norm(want));
  }, 65000, 2000);
  check(vp.label, `витрина: цена ${want} ₽ на /product/${PRODUCT}`, priceShown);
  await shop.screenshot({ path: path.join(out, `${vp.label}-06-storefront-price.png`) });

  // 3б. фото товара (1440): загрузка -> WebP в /media -> галерея витрины -> удаление
  if (vp.label === "1440") {
    const png = path.join(tmpdir(), "medform-admin-upload-test.png");
    await require("sharp")({ create: { width: 600, height: 800, channels: 3, background: "#2738A2" } }).png().toFile(png);
    await go(page, `${base}/admin/catalog`);
    await page.locator(`[data-product="${PRODUCT}"]`).click();
    await page.waitForURL(/\/admin\/catalog\/\d+/);
    const up = page.getByTestId("upload-form");
    await up.locator("input[type=file]").setInputFiles(png);
    await up.getByRole("button", { name: "Загрузить" }).click();
    check(vp.label, "фото загружено", await waitFor(() => page.locator('img[src^="/media/products/"]').count(), 15000));
    const src = await page.locator('img[src^="/media/products/"]').first().getAttribute("src");
    const r = await fetch(`${base}${src}`);
    check(vp.label, "фото отдаётся как WebP", r.ok && r.headers.get("content-type") === "image/webp", `${r.status} ${r.headers.get("content-type")}`);
    const inGallery = await waitFor(async () => {
      await shop.goto(`${base}/product/${PRODUCT}`, { waitUntil: "domcontentloaded" });
      return (await shop.locator(`img[src="${src}"]`).count()) > 0;
    }, 65000, 2000);
    check(vp.label, "витрина: фото в галерее товара", inGallery);
    await page.locator("li").filter({ has: page.locator(`img[src="${src}"]`) }).getByRole("button", { name: "Удалить" }).click();
    check(vp.label, "фото удалено", await waitFor(async () => (await page.locator(`img[src="${src}"]`).count()) === 0, 10000));
  }

  // 4. тексты сайта: поле -> витрина
  await go(page, `${base}/admin/content?page=product`);
  const field = page.locator(`[data-field="${FIELD}"]`);
  const newText = `Беру ${vp.label}`;
  await field.locator("input[name=value], textarea[name=value]").fill(newText);
  check(vp.label, "предпросмотр текста", await field.getByLabel("Предпросмотр").isVisible());
  await field.getByRole("button", { name: "Сохранить" }).click();
  check(vp.label, "текст сохранён", await waitFor(() => field.getByText(/изменено/).isVisible(), 10000));
  await noOverflow("тексты");
  await shot("07-content");
  const textShown = await waitFor(async () => {
    await shop.goto(`${base}/product/${PRODUCT}`, { waitUntil: "domcontentloaded" });
    return (await shop.getByRole("button", { name: newText }).count()) > 0;
  }, 65000, 2000);
  check(vp.label, `витрина: кнопка «${newText}»`, textShown);
  await shop.screenshot({ path: path.join(out, `${vp.label}-08-storefront-text.png`) });

  // 5. остальные разделы
  for (const [p, name] of [["leads", "09-leads"], ["settings", "10-settings"], ["audit", "11-audit"], ["catalog/colors", "12-colors"]]) {
    await go(page, `${base}/admin/${p}`);
    await noOverflow(p);
    await shot(name);
  }
  const auditText = await page.goto(`${base}/admin/audit`).then(() => page.getByTestId("audit").innerText());
  check(vp.label, "журнал: смена статуса, цены и текста", ["Статус заказа", "Товар изменён", "Текст изменён"].every((s) => auditText.includes(s)));

  // 6. вернуть как было
  await go(page, `${base}/admin/content?page=product`);
  await field.getByRole("button", { name: "По умолчанию" }).click();
  check(vp.label, "текст сброшен к значению по умолчанию", await waitFor(() => field.getByText("по умолчанию", { exact: true }).isVisible(), 10000));
  await go(page, `${base}/admin/catalog`);
  await page.locator(`[data-product="${PRODUCT}"]`).click();
  await page.waitForURL(/\/admin\/catalog\/\d+/);
  await page.getByTestId("price").fill(oldPrice);
  await page.getByTestId("product-form").getByRole("button", { name: "Сохранить" }).click();
  check(vp.label, `цена возвращена (${oldPrice || "уточняется"})`, await waitFor(() => page.getByTestId("product-form").locator("[data-saved]").isVisible(), 10000));

  check(vp.label, "нет ошибок в консоли", errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed, screenshots: ${out}`);
process.exit(failed.length ? 1 : 0);
