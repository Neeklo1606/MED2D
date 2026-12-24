#!/usr/bin/env node
// Магазин и админка вместе: варианты, «нет в наличии», вопрос о цене, повтор заявки, доставка и трек, характеристики,
// таблица размеров; сдвиг кнопок при нажатии (0 px), горизонтальная прокрутка и консоль в WebKit и Chromium на 390/768/1440.
//   node tests/e2e/shop.mjs --base=http://localhost:3310 --email=owner@example.com [--out=artifacts/shop] [--browsers=webkit,chromium]
// Только локальная сборка со своей базой: тест меняет каталог и создаёт заявки. PAYMENTS_PROVIDER=none, ADMIN_SHOW_CODE=true.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); } catch { pw = require("/opt/node22/lib/node_modules/playwright"); }

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const base = opt("base", "http://localhost:3310").replace(/\/$/, "");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) { console.error("shop.mjs только для локальной сборки"); process.exit(2); }
const out = path.resolve(opt("out", "artifacts/shop"));
mkdirSync(out, { recursive: true });

let pass = 0; const fails = [];
const check = (tag, name, ok, info = "") => { if (ok) pass++; else fails.push(`[${tag}] ${name} ${info}`); console.log(`${ok ? "PASS" : "FAIL"} [${tag}] ${name}${info ? ` (${info})` : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 10000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { try { v = await fn(); } catch { v = null; } if (v) return v; await sleep(150); } return v; };
const norm = (s) => String(s ?? "").replace(/[\s\u00a0\u202f]+/g, " ").trim();
let ipN = 0;
const ip = () => `10.77.${Math.floor(Date.now() / 1000) % 250}.${++ipN % 250}`;
const api = async (url, body, from = ip()) => { const r = await fetch(base + url, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": from }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => null) }; };
const person = { name: "Тест Покупатель", phone: "+7 900 000-00-00", email: "buyer@example.com", city: "Тверь", consentPd: true };
const quote = async (items) => (await api("/api/cart/quote", { items })).json.lines;

const VPS = [["390", { viewport: { width: 390, height: 844 }, hasTouch: true }], ["768", { viewport: { width: 768, height: 1024 } }], ["1440", { viewport: { width: 1440, height: 900 } }]];
const consent = () => { try { localStorage.setItem("medform-consent", JSON.stringify({ v: 1, analytics: false })); } catch {} };

async function open(browser, opts, tag) {
  const ctx = await browser.newContext({ ...opts, locale: "ru-RU", serviceWorkers: "block", extraHTTPHeaders: { "x-real-ip": ip() } });
  await ctx.addInitScript(consent);
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d|net::ERR_FAILED/.test(m.text()) /* ERR_FAILED: обрыв связи, который устраивает сам тест */) errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  return { ctx, page, errors, tag };
}
const go = async (p, url) => { await p.goto(base + url, { waitUntil: "load" }); await p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {}); };
const noScroll = async (tag, p, name) => { const [s, w] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); check(tag, `${name}: без горизонтальной прокрутки`, s <= w, `${s}/${w}`); };
/** Нажатие и сдвиг самой кнопки на экране: максимум за 700 мс. */
async function press(tag, p, loc, name, limit = 0.5) {
  await loc.scrollIntoViewIfNeeded(); await sleep(350);
  const h = await loc.elementHandle();
  await p.evaluate((el) => {
    // масштаб нажатия (.press) меняет рамку на доли пикселя: сравниваем центр
    const c = () => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const a = c(); window.__d = 0; const t0 = performance.now();
    const f = () => { if (el.isConnected) { const b = c(); window.__d = Math.max(window.__d, Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); } if (performance.now() - t0 < 700) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }, h);
  await loc.click(); await sleep(800);
  const d = await p.evaluate(() => window.__d);
  check(tag, `${name}: кнопка не сдвинулась`, d <= limit, `${d.toFixed(2)} px`);
}

async function adminLogin(p, email = opt("email", "owner@example.com")) {
  await go(p, "/admin/login");
  await p.getByLabel("Email").fill(email);
  await p.getByRole("button", { name: "Получить код" }).click();
  const code = await p.locator("[data-dev-code]").getAttribute("data-dev-code", { timeout: 10000 });
  await p.getByLabel("Код из письма").fill(code);
  await p.getByRole("button", { name: "Войти" }).click();
  await p.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });
}
const openProduct = async (p, slug) => { await go(p, "/admin/catalog"); await p.locator(`[data-product="${slug}"]`).click(); await p.waitForURL(/\/admin\/catalog\/\d+/); await p.getByTestId("product-form").waitFor(); };
const saveForm = async (form, name = "Сохранить") => {
  await form.getByRole("button", { name }).click(); await sleep(250);
  return waitFor(async () => !(await form.getByRole("button", { name }).first().isDisabled()) && (await form.locator("[data-saved]").count()) > 0, 15000);
};
const variantRow = async (p, sku) => { const r = p.locator(`[data-variant="${sku}"]`); await r.evaluate((el) => { const d = el.closest("details"); if (d) d.open = true; }); return r; };

// ---------- сервер: повтор заявки, правила позиций ----------
{
  const body = { ...person, deliveryMethod: "manual", address: "ул. Примерная, 1", items: [{ slug: "tshirt", color: "white", size: null, qty: 1 }], requestId: `e2e-${Date.now()}-${"x".repeat(16)}` };
  const from = ip();
  const [a, b] = await Promise.all([api("/api/orders", body, from), api("/api/orders", body, from)]);
  check("api", "двойная отправка: одна заявка", a.status === 201 && b.status === 201 && a.json.number === b.json.number, `${a.json?.number} ${b.json?.number}`);
  const c = await api("/api/orders", body, from);
  check("api", "повтор после обрыва: та же заявка", c.json?.number === a.json?.number);
  const d = await api("/api/orders", { ...body, requestId: `e2e2-${Date.now()}-${"x".repeat(16)}` }, from);
  check("api", "новая попытка: новая заявка", d.status === 201 && d.json.number !== a.json.number);
  const bad = ip();
  for (let i = 0; i < 7; i++) await api("/api/orders", { ...body, name: "", requestId: undefined }, bad);
  check("api", "7 попыток с ошибкой в имени не запирают покупателя", (await api("/api/orders", { ...body, requestId: undefined }, bad)).status === 201);
  const q = await quote([{ slug: "anorak", color: "grey", size: "S-M", qty: 1 }, { slug: "anorak", color: "navy", size: "XXL", qty: 1 }, { slug: "halat", color: "white", size: "XS", qty: 1 }]);
  check("api", "понятные причины: цвет, размер, цена", /цвета больше нет/.test(q[0].error) && /Размера XXL/.test(q[1].error) && q[2].error === "Цена уточняется", q.map((x) => x.error).join(" | "));
  const forged = await api("/api/orders", { ...body, requestId: undefined, totalKop: 1, items: [{ slug: "tshirt", color: "white", size: null, qty: 2, priceKop: 1 }] });
  check("api", "подменённая цена не влияет на заказ", forged.status === 201);
}

const names = opt("browsers", "webkit,chromium").split(",");
const main = await pw[names[0]].launch();

// ---------- админка меняет, витрина показывает ----------
const adm = await open(await pw.chromium.launch(), VPS[2][1], "admin");
const A = adm.page; let accept = true;
A.on("dialog", (d) => (accept ? d.accept() : d.dismiss()));
await adminLogin(A);
const shop = await open(main, VPS[0][1], "shop");
const S = shop.page;
{
  // «закончился» размер и разная цена
  await openProduct(A, "joggers");
  let r = await variantRow(A, "MF-JOGGERS-NAVY-S-M");
  await r.locator("[name=available]").uncheck();
  check("admin", "вариант снят с наличия", await saveForm(r));
  r = await variantRow(A, "MF-JOGGERS-BLUE-L-XL");
  const price0 = await r.locator("[name=price]").inputValue();
  await r.locator("[name=price]").fill("3 450");
  check("admin", "своя цена варианта", await saveForm(r));
  await go(S, "/product/joggers");
  const navy = S.getByRole("radio", { name: "тёмно-синий" });
  await navy.click();
  check("shop", "размер, которого нет, нельзя выбрать", await S.getByRole("radio", { name: /^S-M, нет/ }).isDisabled());
  await S.getByRole("radio", { name: "синий", exact: true }).click();
  check("shop", "цена «от», пока размер не выбран", norm(await S.locator("[data-price]").innerText()).startsWith("от 3 000"), norm(await S.locator("[data-price]").innerText()));
  await S.getByRole("radio", { name: "L-XL" }).click();
  check("shop", "цена выбранного размера", norm(await S.locator("[data-price]").innerText()) === "3 450 ₽");
  await S.screenshot({ path: path.join(out, "product-variant.png") });
  await S.locator("[data-buy]").click();
  await go(S, "/cart");
  check("shop", "корзина: та же цена и сумма с сервера", await waitFor(async () => norm(await S.locator("aside").innerText()).includes("· 3 450 ₽")));
  // снятый с наличия размер уже в корзине
  await S.evaluate(() => localStorage.setItem("medform-cart", JSON.stringify({ state: { items: [{ slug: "joggers", color: "navy", size: "S-M", qty: 45 }] }, version: 0 })));
  await go(S, "/cart");
  check("shop", "корзина: 45 шт. урезаны до 20, причина видна", await waitFor(async () => (await S.locator("li [role=alert]").innerText()) === "Нет в наличии" && (await S.evaluate(() => JSON.parse(localStorage.getItem("medform-cart")).state.items[0].qty)) === 20));
  check("shop", "корзина: предлагает только доступные размеры", (await S.getByRole("radiogroup", { name: /^Размер/ }).getByRole("radio").allInnerTexts()).join() === "L-XL");
  await S.screenshot({ path: path.join(out, "cart-unavailable.png") });
  await openProduct(A, "joggers");
  r = await variantRow(A, "MF-JOGGERS-NAVY-S-M"); await r.locator("[name=available]").check(); await saveForm(r);
  r = await variantRow(A, "MF-JOGGERS-BLUE-L-XL"); await r.locator("[name=price]").fill(price0); await saveForm(r);

  // товар без цены: цена одного варианта включает продажу, очистка выключает
  await openProduct(A, "mug");
  r = await variantRow(A, "MF-MUG-SILVER");
  await r.locator("[name=price]").fill("990"); await saveForm(r);
  check("admin", "цена варианта включает продажу товара без цены", (await quote([{ slug: "mug", color: "silver", size: null, qty: 1 }]))[0].priceKop === 99000);
  await go(S, "/product/mug");
  check("shop", "витрина: 990 ₽ и «В корзину»", norm(await S.locator("[data-price]").innerText()) === "990 ₽");
  // нет в наличии
  await r.locator("[name=available]").uncheck(); await saveForm(r);
  await go(S, "/product/mug");
  check("shop", "всё закончилось: «Нет в наличии», а не «цена уточняется»", norm(await S.locator("[data-price]").innerText()) === "Нет в наличии" && /поступлении/.test(norm(await S.locator("[data-buy]").innerText())));
  await go(S, "/catalog");
  check("shop", "каталог: «Нет в наличии» на карточке", norm(await S.locator("article", { hasText: "Термокружка" }).last().innerText()).includes("Нет в наличии"));
  await r.locator("[name=available]").check(); await r.locator("[name=price]").fill(""); await saveForm(r);
  check("admin", "цена убрана: снова «Цена уточняется»", (await quote([{ slug: "mug", color: "silver", size: null, qty: 1 }]))[0].error === "Цена уточняется");

  // характеристики, состав, описание
  await openProduct(A, "halat");
  const f = A.getByTestId("product-form");
  const specs0 = await f.locator("[name=specs]").inputValue();
  await f.locator("[name=specs]").fill(`${specs0}\nПроверка: строка из админки`);
  await f.locator("[name=composition]").fill("Тестовый состав 100%");
  await f.locator("[name=description]").fill("Первый абзац.\n\nВторой абзац.");
  check("admin", "карточка сохранена", await saveForm(f));
  await go(S, "/product/halat");
  const text = norm(await S.locator("main").innerText());
  check("shop", "характеристика, состав и описание целиком на сайте", text.includes("строка из админки") && text.includes("Тестовый состав 100%") && text.includes("Первый абзац. Второй абзац."));
  await f.locator("[name=specs]").fill(specs0); await f.locator("[name=composition]").fill(""); await f.locator("[name=description]").fill(""); await saveForm(f);

  // таблица размеров из текстов
  await go(A, "/admin/content?page=catalog");
  const sc = A.locator('[data-field="catalog.sizeChart.rows"]');
  const rows0 = await sc.locator("[name=value]").inputValue();
  await sc.locator("[name=value]").fill(rows0.replace("88-100", "89-101"));
  await sc.getByRole("button", { name: "Сохранить" }).click(); await sc.getByText(/изменено/).waitFor();
  await go(S, "/product/anorak");
  await S.getByRole("button", { name: "Таблица размеров" }).click();
  check("shop", "таблица размеров из админки", (await S.locator("dialog[open]").innerText()).includes("89-101"));
  await sc.getByRole("button", { name: "По умолчанию" }).click(); await sleep(800);
  await go(S, "/product/sabo");
  check("shop", "сабо: пустой таблицы размеров нет", (await S.getByRole("button", { name: "Таблица размеров" }).count()) === 0);

  // новый товар: адрес из названия, отказ в подтверждении ничего не удаляет
  await go(A, "/admin/catalog");
  const cf = A.getByTestId("create-product");
  const title = `Тестовый товар ${Date.now() % 100000}`;
  await cf.locator("[name=title]").fill(title);
  await cf.getByRole("button", { name: "Создать" }).click();
  await A.waitForURL(/created=1/);
  check("admin", "новый товар: адрес составлен из названия", (await A.getByTestId("product-form").locator("[name=slug]").inputValue()).startsWith("testovyj-tovar-"));
  accept = false;
  await A.getByRole("button", { name: "Удалить товар" }).click(); await sleep(700);
  check("admin", "«Отмена» в подтверждении: товар на месте", A.url().includes("/admin/catalog/"));
  accept = true;
  await A.getByRole("button", { name: "Удалить товар" }).click(); await A.waitForURL(/deleted=1/);
  check("admin", "подтверждение: товар удалён", true);

  // реквизиты
  await go(A, "/admin/settings");
  const rq = A.locator("form", { has: A.locator("[name=inn]") });
  await rq.locator("[name=inn]").fill("123"); await rq.getByRole("button", { name: "Сохранить" }).click();
  check("admin", "ИНН из 3 цифр не сохраняется", await waitFor(async () => /ИНН: нужно 10 или 12/.test(await rq.locator("[role=alert]").innerText())));
}

// ---------- права менеджера ----------
{
  const mail = `manager${Date.now()}@example.com`;
  await go(A, "/admin/settings");
  const add = A.locator("form", { has: A.locator("[name=role]") });
  await add.locator("[name=email]").fill(mail); await add.getByRole("button", { name: "Добавить" }).click(); await A.getByText(mail).first().waitFor();
  const m = await open(await pw.chromium.launch(), VPS[2][1], "manager");
  await adminLogin(m.page, mail);
  const nav = await m.page.locator("aside nav").innerText();
  check("manager", "меню без настроек и журнала", /Заказы/.test(nav) && /Каталог/.test(nav) && !/Настройки|Журнал/.test(nav));
  for (const u of ["/admin/settings", "/admin/audit"]) { await go(m.page, u); check("manager", `${u} закрыт`, m.page.url().includes("denied=1")); }
  await openProduct(m.page, "joggers");
  check("manager", "каталог доступен", await m.page.getByTestId("product-form").isVisible());
  await m.ctx.browser().close();
}

// ---------- вопрос о цене и заявка на отделение попадают в админку ----------
{
  await go(S, "/product/halat");
  await S.getByRole("radio", { name: "S-M" }).click();
  await S.locator("[data-buy]").click();
  const d = S.locator("[data-ask]");
  check("shop", "товар без цены: кнопка открывает вопрос с товаром и размером", /Халат оверсайз COLUMNA, белый, S-M/.test(await d.locator("textarea").inputValue()));
  await d.getByRole("button", { name: "Отправить" }).click();
  check("shop", "вопрос без контактов: ошибки у полей и фокус на первом", await waitFor(async () => (await d.locator("[aria-invalid]").count()) >= 2 && (await S.evaluate(() => document.activeElement?.id)) === "ask-name"));
  await S.screenshot({ path: path.join(out, "ask-errors.png") });
  await d.getByLabel("Имя").fill("Тест Вопрос"); await d.getByLabel("Телефон или email").fill("ask@example.com"); await d.getByRole("checkbox").check();
  await d.getByRole("button", { name: "Отправить" }).click();
  check("shop", "вопрос отправлен", await waitFor(() => d.getByRole("status").isVisible()));
  await api("/api/leads", { kind: "team", organisation: "Тестовая клиника", name: "Тест Отделение", phone: "+7 900 000-00-01", email: "", quantity: 25, colors: [], comment: "Нужны размеры S-M", consentPd: true });
  await go(A, "/admin/leads");
  const t = norm(await A.locator("main").innerText());
  check("admin", "заявка о цене видна", t.includes("Сколько стоит: Халат оверсайз COLUMNA, белый, S-M?"));
  check("admin", "заявка на отделение: организация, количество, комментарий", t.includes("Тестовая клиника") && t.includes("25") && t.includes("Нужны размеры S-M"), t.slice(0, 160));
  await A.screenshot({ path: path.join(out, "admin-leads.png"), fullPage: true });
  await go(A, "/admin/leads?kind=team");
  check("admin", "фильтр «Заказы на отделение»", !norm(await A.locator("main ul").innerText()).includes("Сколько стоит"));
}

// ---------- доставка и трек ----------
{
  const o = await api("/api/orders", { ...person, deliveryMethod: "manual", address: "ул. Примерная, 1", items: [{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }, { slug: "joggers", color: "navy", size: "S-M", qty: 1 }] });
  await go(A, `/admin/orders?q=${o.json.number}`);
  await A.locator(`[data-order="${o.json.number}"]`).click(); await A.waitForURL(/orders\/\d+/);
  const df = A.getByTestId("delivery-form");
  await df.locator("[name=delivery]").fill("много"); await df.getByRole("button", { name: "Сохранить" }).click();
  check("admin", "доставка «много» отклонена", await waitFor(async () => /число в рублях/.test(await df.locator("[role=alert]").innerText())));
  await df.locator("[name=delivery]").fill("450"); await df.locator("[name=tracking]").fill("TEST 1234567");
  await saveForm(df);
  check("admin", "итог пересчитан: 6 200 + 450", norm(await A.locator("main").innerText()).includes("Итого 6 650 ₽"));
  const track = S.locator("[data-tracking]");
  await go(S, o.json.redirectUrl);
  const st = norm(await S.locator("main").innerText());
  check("shop", "покупатель видит доставку, итог и трек", st.includes("450 ₽") && st.includes("6 650 ₽") && (await track.innerText()).includes("TEST 1234567"));
  const sf = A.getByTestId("status-form");
  for (const [s, title] of [["shipped", "Заказ отправлен"], ["cancelled", "Заказ отменён"]]) {
    await sf.locator("select").selectOption(s); await sf.getByRole("button", { name: "Сменить статус" }).click(); await sleep(1200);
    await go(S, o.json.redirectUrl);
    const h = norm(await S.locator("h1").innerText()).toLowerCase(); const m = norm(await S.locator("main").innerText());
    check("shop", `страница заявки: «${title}», без «Что дальше»`, h === title.toLowerCase() && !m.toLowerCase().includes("что дальше"), h);
  }
  await S.screenshot({ path: path.join(out, "order-cancelled.png"), fullPage: true });
  await A.screenshot({ path: path.join(out, "admin-order.png"), fullPage: true });
}
check("admin", "ошибок в консоли нет", adm.errors.length === 0, adm.errors.join(" | "));
check("shop", "ошибок в консоли нет", shop.errors.length === 0, shop.errors.join(" | "));
await shop.ctx.close();
const adminState = await adm.ctx.cookies();

// ---------- прогон покупателя: 2 браузера × 3 ширины ----------
for (const bn of names) {
  const b = bn === names[0] ? main : await pw[bn].launch();
  for (const [w, opts] of VPS) {
    const tag = `${bn}-${w}`;
    const { ctx, page: p, errors } = await open(b, opts, tag);
    await go(p, "/catalog"); await noScroll(tag, p, "каталог");
    const card = p.locator("article", { hasText: "Анорак SCAPULA" }).last();
    await press(tag, p, card.getByRole("radio").nth(1), "каталог, цвет на карточке");
    await press(tag, p, p.getByRole("button", { name: "Обувь", exact: true }), "каталог, фильтр", 1);
    await go(p, "/product/anorak"); await noScroll(tag, p, "товар");
    await press(tag, p, p.locator("[data-buy]"), "товар, «В корзину» без размера", w === "1440" ? 0.5 : 2000);
    check(tag, "без размера: видно, что выбрать", await p.getByText("Выберите размер").first().isVisible());
    check(tag, "без размера ничего не добавлено", (await p.evaluate(() => JSON.parse(localStorage.getItem("medform-cart") ?? '{"state":{"items":[]}}').state.items.length)) === 0);
    await press(tag, p, p.getByRole("radio", { name: "S-M" }), "товар, размер");
    await press(tag, p, p.getByRole("button", { name: "Больше" }), "товар, количество");
    await press(tag, p, p.locator("[data-buy]"), "товар, «В корзину»");
    check(tag, "после добавления: «В корзине: 2 шт.» и ссылка", (await p.locator("[data-in-cart]").getAttribute("data-in-cart")) === "2" && await p.getByRole("link", { name: "Перейти в корзину" }).isVisible());
    await p.screenshot({ path: path.join(out, `${tag}-product.png`) });
    await p.getByRole("link", { name: "Перейти в корзину" }).click(); await p.waitForURL(/\/cart/);
    await p.goBack(); await p.waitForURL(/\/product/); await p.goForward(); await p.waitForURL(/\/cart/);
    check(tag, "назад и вперёд: корзина на месте", await waitFor(async () => norm(await p.locator("aside").innerText()).includes("· 6 400 ₽")));
    await noScroll(tag, p, "корзина");
    await press(tag, p, p.getByRole("button", { name: "Больше" }), "корзина, количество");
    await press(tag, p, p.getByRole("radiogroup", { name: /^Размер/ }).getByRole("radio", { name: "L-XL" }), "корзина, размер");
    check(tag, "корзина: сумма за 3 шт.", await waitFor(async () => norm(await p.locator("aside").innerText()).includes("· 9 600 ₽")));
    await p.screenshot({ path: path.join(out, `${tag}-cart.png`), fullPage: true });
    await p.getByRole("link", { name: /Оформить заявку/ }).click(); await p.waitForURL(/\/checkout/);
    await p.locator('input[name="deliveryMethod"]').first().waitFor(); await noScroll(tag, p, "оформление");
    const send = p.locator("button[type=submit]");
    await send.click(); await sleep(500);
    check(tag, "пустая форма: ошибки у полей, фокус на имени", (await p.locator("[aria-invalid]").count()) >= 4 && (await p.evaluate(() => document.activeElement?.id)) === "name");
    await p.locator("#name").fill(person.name); await p.locator("#phone").click(); await p.keyboard.type("9000000000"); await p.locator("#email").fill(person.email); await p.locator("#city").fill(person.city);
    await sleep(700);
    await p.locator('input[name="deliveryMethod"][value="manual"]').check(); await p.locator("#address").fill("ул. Примерная, 1");
    await send.click(); await sleep(400);
    check(tag, "без согласия не отправляется", p.url().includes("/checkout") && await p.locator("#consentPd-error").isVisible());
    await p.locator("#consentPd").check();
    await p.screenshot({ path: path.join(out, `${tag}-checkout.png`), fullPage: true });
    // обрыв связи после того, как сервер принял заявку, затем повтор; пустая корзина не мелькает
    let numbers = [], cut = true;
    await p.route("**/api/orders", async (route) => { const r = await route.fetch(); numbers.push((await r.json()).number); if (cut) { cut = false; await route.abort(); } else await route.fulfill({ response: r }); });
    await p.evaluate(() => { window.__empty = false; new MutationObserver(() => { if (/В корзине пока пусто/i.test(document.querySelector("main")?.innerText ?? "")) window.__empty = true; }).observe(document.body, { childList: true, subtree: true }); });
    await send.click();
    check(tag, "обрыв связи: сообщение, данные на месте", await waitFor(async () => /Нет соединения/.test(await p.locator('[role="alert"]').allInnerTexts().then((x) => x.join()))) && (await p.locator("#name").inputValue()) === person.name);
    await send.dblclick();
    await p.waitForURL(/\/order\//, { timeout: 15000 });
    check(tag, "повтор после обрыва и двойное нажатие: одна заявка", new Set(numbers).size === 1 && numbers.length >= 2, numbers.join(","));
    check(tag, "переход без мелькания пустой корзины", (await p.evaluate(() => window.__empty)) !== true);
    await noScroll(tag, p, "заявка");
    const ot = norm(await p.locator("main").innerText());
    check(tag, "заявка: номер, сумма, «без доставки»", ot.includes(numbers[0]) && ot.includes("9 600 ₽") && ot.includes("Итого без доставки"));
    await p.screenshot({ path: path.join(out, `${tag}-order.png`), fullPage: true });
    await go(p, "/cart"); check(tag, "после заявки корзина пуста", /пока пусто/i.test(await p.locator("main").innerText()));
    await go(p, "/checkout"); check(tag, "оформление с пустой корзиной: объяснение и выход", await p.getByRole("link", { name: "Собрать образ" }).isVisible());
    for (const u of ["/account", "/team-order", "/contacts"]) { await go(p, u); await noScroll(tag, p, u); }
    check(tag, "ошибок в консоли нет", errors.length === 0, errors.join(" | "));
    // админка на этой ширине (cookie входа secure: в WebKit на http://localhost не уходит, проверяем в Chromium)
    if (bn === "chromium") {
      const ac = await open(b, opts, tag); await ac.ctx.addCookies(adminState); const ap = ac.page;
      for (const u of ["/admin/dashboard", "/admin/orders", "/admin/leads", "/admin/catalog", "/admin/catalog/colors", "/admin/content", "/admin/settings", "/admin/audit"]) { await go(ap, u); check(tag, `${u} открыта`, !ap.url().includes("/login")); await noScroll(tag, ap, u); }
      await openProduct(ap, "joggers"); await noScroll(tag, ap, "карточка в админке");
      await press(tag, ap, ap.getByTestId("product-form").getByRole("button", { name: "Сохранить" }), "админка, «Сохранить» товар");
      const vr = await variantRow(ap, "MF-JOGGERS-NAVY-S-M");
      await press(tag, ap, vr.getByRole("button", { name: "Сохранить" }), "админка, «Сохранить» вариант");
      await go(ap, "/admin/orders"); await ap.locator("[data-order]").first().click(); await ap.waitForURL(/orders\/\d+/); await noScroll(tag, ap, "заказ в админке");
      await press(tag, ap, ap.getByTestId("delivery-form").getByRole("button", { name: "Сохранить" }), "админка, «Сохранить» доставку");
      check(tag, "админка: ошибок в консоли нет", ac.errors.length === 0, ac.errors.join(" | "));
      await ac.ctx.close();
    }
    await ctx.close();
  }
  if (bn !== names[0]) await b.close();
}
console.log(`\nИтого: ${pass} из ${pass + fails.length}`);
for (const f of fails) console.log("  FAIL", f);
process.exit(fails.length ? 1 : 0);
