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
// тест меняет цены, тексты и настройки и возвращает их только в конце: против живого сайта только явно
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base) && !args.includes("--allow-remote")) {
  console.error(`admin.mjs меняет данные сайта; для ${base} добавьте --allow-remote`);
  process.exit(2);
}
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

const fakeIp = () => `10.88.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
async function postOrder(body) {
  const r = await fetch(`${base}/api/orders`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": fakeIp() },
    body: JSON.stringify({ phone: "+7 900 555-12-34", email: "e2e@medform.test", city: "Москва", deliveryMethod: "self", consentPd: true, name: "Тест Админка", ...body }),
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function createOrder(tag, email = "e2e@medform.test") {
  const r = await postOrder({ name: `Тест Админка ${tag}`, email, items: [{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }, { slug: PRODUCT, color: "navy", size: "S-M", qty: 2 }] });
  if (r.status !== 201) throw new Error(`order create failed ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.number;
}
const quote = (items) => fetch(`${base}/api/cart/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }) }).then((r) => r.json());
/** Вход в кабинет покупателя по коду из плашки тестового режима. */
async function accountLogin(p, mail) {
  await p.goto(`${base}/account/login`, { waitUntil: "networkidle" });
  await p.fill("#acc-email", mail);
  await p.getByRole("button", { name: "Получить код" }).click();
  const dev = p.locator("[data-dev-code]");
  await dev.waitFor({ timeout: 10000 });
  await p.fill("#acc-code", (await dev.getAttribute("data-dev-code")) ?? "");
  await p.getByRole("button", { name: "Войти" }).click();
  await p.waitForURL((u) => u.pathname === "/account", { timeout: 15000 });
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
  // лимит запросов кода входа: 4-й запрос на один email за 10 минут отклоняется
  const ask = (mail) => fetch(`${base}/api/admin/auth/request`, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": fakeIp() }, body: JSON.stringify({ email: mail }) });
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await ask("ratelimit-e2e@example.com")).status);
  check("api", "лимит запросов кода входа на email", codes.slice(0, 3).every((c) => c === 200) && codes[3] === 429, codes.join(","));
  const verify = async () => (await fetch(`${base}/api/admin/auth/verify`, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": "10.99.0.1" }, body: JSON.stringify({ email: "ratelimit-e2e@example.com", code: "000000" }) })).status;
  const v = [];
  for (let i = 0; i < 21; i++) v.push(await verify());
  check("api", "перебор кода: после лимита попыток 429", v.at(-1) === 429, v.join(","));
  const tg = await fetch(`${base}/api/telegram/webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ callback_query: { id: "1", from: { id: 1 }, data: "st:1:cancelled", message: { message_id: 1, chat: { id: 1 } } } }) });
  check("api", "webhook Telegram без секрета отклонён", tg.status === 401 || tg.status === 403 || tg.status === 404, String(tg.status));
  const yk = await fetch(`${base}/api/payments/yookassa`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "notification", event: "payment.succeeded", object: { id: "2d6f8a4b-000f-5000-9000-1b2c3d4e5f60" } }) });
  check("api", "уведомление ЮKassa без подключения или с чужого IP отклонено", yk.status === 404 || yk.status === 403, String(yk.status));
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

  const buyer = `buyer-${vp.label}-${Date.now().toString(36)}@example.com`;
  const number = await createOrder(vp.label, buyer);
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
  // 2б. статус виден покупателю в кабинете, письмо о статусе стоит в очереди уведомлений
  const outboxKey = `email:customer:${vp.status[0]}`;
  check(vp.label, "письмо покупателю о статусе в очереди (блок «Уведомления»)", await waitFor(async () => { await page.reload(); return (await page.locator(`[data-outbox="${outboxKey}"]`).count()) > 0; }, 12000, 1000));
  const created = await Promise.all(["telegram:chat:order.created", "email:manager:order.created", "email:customer:order.created"].map((k) => page.locator(`[data-outbox="${k}"]`).count()));
  check(vp.label, "уведомления о новом заказе: Telegram, менеджеру, покупателю", created.every((n) => n > 0), created.join(","));
  {
    const actx = await browser.newContext({ ...vp.opts, locale: "ru-RU", serviceWorkers: "block" });
    const ap = await actx.newPage();
    await accountLogin(ap, buyer);
    await ap.goto(`${base}/account/orders/${number}`, { waitUntil: "networkidle" });
    check(vp.label, `кабинет покупателя: статус «${vp.status[1]}»`, (await ap.locator(`[data-status="${vp.status[0]}"]`).count()) > 0);
    check(vp.label, "кабинет: способ получения «Самовывоз»", (await ap.locator("[data-delivery]").innerText()).startsWith("Самовывоз"));
    await ap.screenshot({ path: path.join(out, `${vp.label}-03b-account-status.png`), fullPage: true });
    await actx.close();
  }
  // статусы по ТЗ доступны менеджеру
  const opts = await form.locator("select[name=status] option").evaluateAll((els) => els.map((e) => e.value));
  check(vp.label, "статусы: новый, в работе, связались, подтверждён, отправлен, выполнен, отменён", ["new", "in_progress", "contacted", "confirmed", "shipped", "completed", "cancelled"].every((x) => opts.includes(x)), opts.join(","));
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

  // 4б. (1440) видимость, остаток, цены вещей без цены, настройки -> витрина
  if (vp.label === "1440") {
    const openProduct = async (slug) => {
      await go(page, `${base}/admin/catalog`);
      await page.locator(`[data-product="${slug}"]`).click();
      await page.waitForURL(/\/admin\/catalog\/\d+/);
    };
    const saveProductForm = async () => {
      const f = page.getByTestId("product-form");
      await f.getByRole("button", { name: "Сохранить" }).click();
      return waitFor(() => f.locator("[data-saved]").isVisible(), 10000);
    };
    // видимость: снять «Показывать на сайте» у термокружки
    await openProduct("mug");
    await page.getByTestId("product-form").locator('input[name="published"]').uncheck();
    check(vp.label, "термокружка скрыта", await saveProductForm());
    const hidden = await waitFor(async () => (await fetch(`${base}/product/mug`)).status === 404 && !(await (await fetch(`${base}/catalog`)).text()).includes('href="/product/mug"'), 65000, 2000);
    check(vp.label, "витрина: скрытый товар не открывается и не виден в каталоге", hidden);
    await page.getByTestId("product-form").locator('input[name="published"]').check();
    check(vp.label, "термокружка снова на сайте", await saveProductForm() && await waitFor(async () => (await fetch(`${base}/product/mug`)).status === 200, 65000, 2000));

    // остаток: учёт остатка 1 шт. у брюк тёмно-синих S-M
    await openProduct(PRODUCT);
    const sku = `MF-${PRODUCT.toUpperCase()}-NAVY-S-M`;
    const vrow = page.locator(`[data-variant="${sku}"]`);
    const saveVariantRow = async () => { await vrow.getByRole("button", { name: "Сохранить" }).click(); return waitFor(() => vrow.locator("[data-saved]").isVisible(), 10000); };
    // группа цвета может быть свёрнута, если вариантов много
    await vrow.evaluate((el) => { const d = el.closest("details"); if (d) d.open = true; });
    await vrow.locator('input[name="stock"]').fill("1");
    await vrow.locator('input[name="trackStock"]').check();
    check(vp.label, "вариант: остаток 1, учёт остатка", await saveVariantRow());
    const line = { slug: PRODUCT, color: "navy", size: "S-M" };
    const two = await postOrder({ items: [{ ...line, qty: 2 }] });
    check(vp.label, "заказ больше остатка отклонён", two.status === 422 && /В наличии 1 шт/.test(two.json?.errors?.items ?? ""), JSON.stringify(two.json));
    const oneOrder = await postOrder({ items: [{ ...line, qty: 1 }] });
    check(vp.label, "последний экземпляр заказан", oneOrder.status === 201);
    check(vp.label, "после заказа: «Нет в наличии»", (await quote([{ ...line, qty: 1 }])).lines?.[0]?.error === "Нет в наличии");
    // отмена заказа возвращает остаток
    await go(page, `${base}/admin/orders?q=${oneOrder.json?.number}`);
    await page.locator(`[data-order="${oneOrder.json?.number}"]`).click();
    await page.waitForURL(/\/admin\/orders\/\d+/);
    await page.getByTestId("status-form").locator("select[name=status]").selectOption("cancelled");
    await page.getByTestId("status-form").getByRole("button", { name: "Сменить статус" }).click();
    check(vp.label, "отмена заказа возвращает остаток", await waitFor(async () => (await quote([{ ...line, qty: 1 }])).lines?.[0]?.error === null, 10000, 500));
    await openProduct(PRODUCT);
    await vrow.locator('input[name="stock"]').fill("0");
    await vrow.locator('input[name="trackStock"]').uncheck();
    check(vp.label, "учёт остатка выключен обратно", await saveVariantRow());

    // импорт цен и остатков из CSV: выгрузка содержит артикул, загрузка меняет цену варианта
    {
      // fetch из страницы: cookie входа secure, браузер шлёт её на http://localhost, а page.request нет
      const exp = await page.evaluate(async (u) => { const r = await fetch(u); return { ok: r.ok, status: r.status, text: await r.text() }; }, `${base}/api/admin/export/catalog`);
      const csvText = exp.text;
      const skuX = `MF-${PRODUCT.toUpperCase()}-BLUE-L-XL`;
      check(vp.label, "экспорт каталога: CSV с артикулами", exp.ok && csvText.includes("Артикул") && csvText.includes(skuX), `${exp.status} ${csvText.slice(0, 120)}`);
      const lineX = { slug: PRODUCT, color: "blue", size: "L-XL", qty: 1 };
      const before = (await quote([lineX])).lines?.[0]?.priceKop;
      const importCsv = async (price) => {
        const file = path.join(tmpdir(), `medform-import-${price}.csv`);
        require("node:fs").writeFileSync(file, `\uFEFFАртикул;Цена, ₽\r\n${skuX};${price}\r\n`);
        await go(page, `${base}/admin/catalog`);
        const f = page.getByTestId("import-csv");
        await f.locator("input[type=file]").setInputFiles(file);
        await f.getByRole("button", { name: "Загрузить" }).click();
        return waitFor(async () => (await f.locator("[data-saved]").innerText().catch(() => "")).includes("Обновлено вариантов: 1"), 10000);
      };
      check(vp.label, "импорт CSV: цена варианта 3111 ₽", await importCsv("3111,00") && (await quote([lineX])).lines?.[0]?.priceKop === 311100);
      check(vp.label, "импорт CSV: цена возвращена", await importCsv(before == null ? "" : String(before / 100)) && (await quote([lineX])).lines?.[0]?.priceKop === before);
    }

    // вещи без цены: временная цена в админке -> каждый цвет и размер в корзину на витрине -> заказ -> цена обратно
    const PENDING = ["halat", "cap", "dokerka", "lanyard", "shopper", "mug"];
    for (const slug of PENDING) {
      await openProduct(slug);
      await page.getByTestId("price").fill("100");
      check(vp.label, `${slug}: временная цена 100 ₽`, await saveProductForm());
    }
    const priced = await waitFor(async () => {
      const q = await quote(PENDING.map((slug) => ({ slug, color: slug === "halat" ? "white" : slug === "lanyard" ? "black" : slug === "shopper" || slug === "mug" ? "silver" : "navy", size: slug === "halat" ? "S-M" : null, qty: 1 })));
      return q.lines?.every((l) => !l.error);
    }, 15000, 1000);
    check(vp.label, "цены видны серверу", priced);
    await shop.evaluate(() => localStorage.setItem("medform-cart", JSON.stringify({ state: { items: [] }, version: 0 })));
    let expected = 0;
    for (const slug of PENDING) {
      await shop.goto(`${base}/product/${slug}`, { waitUntil: "networkidle" });
      const shown = await waitFor(async () => { const t = norm(await shop.locator("[data-price]").first().innerText()); if (t.includes("100")) return true; await shop.reload({ waitUntil: "networkidle" }); return false; }, 65000, 2000);
      check(vp.label, `витрина: ${slug} с ценой 100 ₽`, shown);
      const colors = shop.getByRole("radiogroup", { name: "Цвет" }).getByRole("radio");
      const nColors = await colors.count();
      for (let c = 0; c < nColors; c++) {
        await colors.nth(c).click();
        const sizes = shop.locator("#size-group").getByRole("radio");
        const nSizes = await sizes.count();
        for (let z = 0; z < Math.max(1, nSizes); z++) {
          if (nSizes) await sizes.nth(z).click();
          await shop.getByRole("button", { name: /В корзину|Беру/ }).first().click();
          expected++;
        }
      }
    }
    const inCart = await shop.evaluate(() => JSON.parse(localStorage.getItem("medform-cart") ?? "{}").state?.items ?? []);
    check(vp.label, `в корзине все цвета и размеры вещей без цены (${expected})`, inCart.length === expected && new Set(inCart.map((i) => `${i.slug}/${i.color}/${i.size}`)).size === expected, `${inCart.length}`);
    await shop.goto(`${base}/checkout`, { waitUntil: "networkidle" });
    await shop.locator('input[name="deliveryMethod"]').first().waitFor({ timeout: 10000 });
    for (const [id, v] of [["name", "Тест Без Цены"], ["phone", "+7 900 000-00-03"], ["email", "qa-pending@example.com"], ["city", "Казань"]]) await shop.locator(`#${id}`).fill(v);
    await shop.locator('input[name="deliveryMethod"][value="self"]').check();
    await shop.locator("#consentPd").check();
    await shop.locator('button[type="submit"]:visible').click();
    await shop.waitForURL(/\/(order|pay\/test)\//, { timeout: 15000 });
    check(vp.label, `заказ из ${expected} позиций оформлен`, true, shop.url());
    for (const slug of PENDING) {
      await openProduct(slug);
      await page.getByTestId("price").fill("");
      check(vp.label, `${slug}: цена снова «уточняется»`, await saveProductForm());
    }

    // настройки: реквизиты и контакты -> подвал, контакты, реквизиты, микроразметка
    await go(page, `${base}/admin/settings`);
    const contacts = page.getByTestId("settings-contacts");
    await contacts.locator('textarea[name="phones"]').fill("+7 900 111-00-99");
    await contacts.locator('input[name="email"]').fill("shop-e2e@example.com");
    await contacts.locator('input[name="hours"]').fill("Пн-вс, 09:00-21:00 мск");
    await contacts.getByRole("button", { name: "Сохранить" }).click();
    check(vp.label, "контакты сохранены", await waitFor(() => contacts.locator("[data-saved]").isVisible(), 10000));
    const req = page.locator("form").filter({ has: page.locator('input[name="inn"]') });
    await req.locator('input[name="name"]').fill("ИП Проверкин Тест Тестович");
    await req.locator('input[name="inn"]').fill("123456789012");
    await req.locator('input[name="ogrn"]').fill("312345678901234");
    await req.locator('input[name="pending"]').uncheck();
    await req.getByRole("button", { name: "Сохранить" }).click();
    check(vp.label, "реквизиты сохранены", await waitFor(() => req.locator("[data-saved]").isVisible(), 10000));
    await shop.goto(`${base}/contacts`, { waitUntil: "networkidle" });
    const foot = await shop.locator("[data-footer-requisites]").innerText();
    check(vp.label, "подвал: продавец, ИНН, телефон, email из настроек", ["Проверкин", "123456789012", "+7 900 111-00-99", "shop-e2e@example.com"].every((x) => foot.includes(x)), foot.replace(/\s+/g, " ").slice(0, 120));
    check(vp.label, "подвал: часы работы из настроек", (await shop.locator("[data-footer-hours]").innerText()).includes("09:00-21:00"));
    const contactsText = await shop.locator("main").innerText();
    check(vp.label, "/contacts: телефон, email, часы из настроек", ["+7 900 111-00-99", "shop-e2e@example.com", "09:00-21:00"].every((x) => contactsText.includes(x)));
    const ld = await shop.$$eval('script[type="application/ld+json"]', (els) => els.map((e) => e.textContent).join(" "));
    check(vp.label, "микроразметка Organization: телефон и email", ld.includes("+7 900 111-00-99") && ld.includes("shop-e2e@example.com"));
    await shop.goto(`${base}/legal/requisites`, { waitUntil: "networkidle" });
    const reqText = await shop.locator("[data-legal-doc]").innerText();
    check(vp.label, "/legal/requisites: ФИО, ИНН, ОГРНИП", ["Проверкин Тест Тестович", "123456789012", "312345678901234"].every((x) => reqText.includes(x)));
    await shop.goto(`${base}/legal/offer`, { waitUntil: "networkidle" });
    check(vp.label, "/legal/offer: продавец из настроек", (await shop.locator("[data-legal-doc]").innerText()).includes("Проверкин"));
    await shop.screenshot({ path: path.join(out, `${vp.label}-13-requisites-applied.png`), fullPage: true });
    // самовывоз и курьер: выключить курьера -> в оформлении его нет
    const dlv = page.getByTestId("settings-delivery");
    await dlv.locator('input[name="cityEnabled"]').uncheck();
    await dlv.getByRole("button", { name: "Сохранить" }).click();
    check(vp.label, "доставка: курьер по городу выключен", await waitFor(() => dlv.locator("[data-saved]").isVisible(), 10000));
    const methods = (await fetch(`${base}/api/cart/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: [{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }], city: "Казань" }) }).then((r) => r.json())).delivery.map((d) => d.id);
    check(vp.label, "оформление: без курьера по городу", !methods.includes("city") && methods.includes("self"), methods.join(","));
    await dlv.locator('input[name="cityEnabled"]').check();
    await dlv.getByRole("button", { name: "Сохранить" }).click();
    await waitFor(() => dlv.locator("[data-saved]").isVisible(), 10000);
    // проверка уведомлений
    const nt = page.getByTestId("notify-test");
    await nt.getByRole("button", { name: "Отправить проверку" }).click();
    check(vp.label, "проверка уведомлений поставлена в очередь", await waitFor(async () => (await nt.locator("[data-saved]").innerText().catch(() => "")).includes("Поставлено в очередь"), 10000));
    const integ = await page.getByTestId("integrations").innerText();
    check(vp.label, "подключения: оплата, доставка, Telegram, почта, индексация", ["Оплата", "Доставка", "Telegram", "Почта", "Индексация"].every((k) => integ.includes(k)));
    await shot("14-settings-applied");
    // вернуть настройки
    await contacts.locator('textarea[name="phones"]').fill("");
    await contacts.locator('input[name="email"]').fill("");
    await contacts.locator('input[name="hours"]').fill("");
    await contacts.getByRole("button", { name: "Сохранить" }).click();
    await waitFor(() => contacts.locator("[data-saved]").isVisible(), 10000);
    for (const k of ["name", "inn", "ogrn"]) await req.locator(`input[name="${k}"]`).fill("");
    await req.locator('input[name="pending"]').check();
    await req.getByRole("button", { name: "Сохранить" }).click();
    check(vp.label, "настройки возвращены", await waitFor(() => req.locator("[data-saved]").isVisible(), 10000));
  }

  // 5. остальные разделы
  await go(page, `${base}/admin/dashboard`);
  const dash = await page.getByTestId("dashboard").innerText().catch(() => "");
  check(vp.label, "сводка: новые заказы, заявки, сумма за 7 дней", ["Новые заказы", "Новые заявки", "Сумма за 7 дней"].every((x) => dash.includes(x)));
  check(vp.label, "сводка: товары без цены (термокружка)", (await page.getByTestId("no-price").innerText().catch(() => "")).includes("Термокружка"));
  await noOverflow("сводка");
  await shot("00-dashboard");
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
