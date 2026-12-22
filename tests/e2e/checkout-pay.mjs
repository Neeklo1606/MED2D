#!/usr/bin/env node
// Заказ с тестовой оплатой и ручной доставкой на 375 и 1440, юр. страницы, SEO и GEO.
//   node tests/e2e/checkout-pay.mjs [baseUrl] [--out=artifacts/checkout] [--browser=chromium|webkit]
// Сервер должен работать с PAYMENTS_PROVIDER=test и DELIVERY_PROVIDER=none (ключей СДЭК нет):
//   PAYMENTS_PROVIDER=test DELIVERY_PROVIDER=none INDEXING_ENABLED=true pnpm start -p 3460
// Шаги: карточка (микроразметка Product/BreadcrumbList/FAQPage, блок фактов) -> в корзину -> оформление
// (только ручные способы, самовывоз без адреса, оплата СБП, согласия со ссылками) -> тестовая оплата -> «Заказ оплачен»,
// повтор оплаты не меняет статус; юр. документы, подвал с реквизитами, sitemap.xml, robots.txt, llms.txt, /faq.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pw = require("playwright");
const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith("--")) ?? "http://localhost:3460").replace(/\/$/, "");
const out = path.resolve(args.find((a) => a.startsWith("--out="))?.slice(6) ?? "artifacts/checkout");
mkdirSync(out, { recursive: true });

const VPS = [
  { label: "375", opts: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } },
  { label: "1440", opts: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
];
const LEGAL = ["offer", "privacy", "consent", "delivery", "returns", "cookies", "requisites"];

const results = [];
const check = (vp, name, ok, info = "") => { results.push({ vp, name, ok: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"} [${vp}] ${name}${info ? ` (${info})` : ""}`); };
const ldTypes = (page) => page.$$eval('script[type="application/ld+json"]', (els) => els.flatMap((e) => { const j = JSON.parse(e.textContent); return (Array.isArray(j) ? j : [j]).flatMap((x) => [x["@type"]].flat()); }));
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const browser = await pw[args.find((a) => a.startsWith("--browser="))?.slice(10) ?? "chromium"].launch();
for (const vp of VPS) {
  const ctx = await browser.newContext({ ...vp.opts, locale: "ru-RU", serviceWorkers: "block" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-12-10T00:00:00Z" })); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  // WebKit пишет оборванную при переходе предзагрузку страниц Next (?_rsc=) как «access control checks»: это не ошибка сайта
  const noise = /_rsc=[\s\S]*access control checks/;
  page.on("console", (m) => { if (m.type() === "error" && !/mc\.yandex/.test(m.text()) && !noise.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => { if (!noise.test(String(e))) errors.push(String(e)); });
  const shot = (name, full = false) => page.screenshot({ path: path.join(out, `${vp.label}-${name}.png`), fullPage: full });

  // load + тишина в сети не дольше 5 с: предзагрузка ссылок может идти долго
  const nav = async (url) => { const r = await page.goto(url, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); return r; };
  const setCart = (items) => page.evaluate((it) => { localStorage.setItem("medform-cart", JSON.stringify({ state: { items: it }, version: 0 })); sessionStorage.removeItem("medform-checkout-draft"); }, items);
  const cartItems = () => page.evaluate(() => JSON.parse(localStorage.getItem("medform-cart") ?? "{}").state?.items ?? []);

  try {
    // 0. ошибки: пустая корзина, нет размера, нет цены, неверные поля
    await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded" });
    await setCart([]);
    await nav(`${base}/checkout`);
    check(vp.label, "пустая корзина: оформление показывает пустое состояние", (await page.getByText("В корзине пока пусто").count()) === 1 && (await page.locator("#name").count()) === 0);
    await nav(`${base}/product/anorak`);
    await page.getByRole("button", { name: "В корзину" }).first().click();
    check(vp.label, "без размера: подсказка «Выберите размер», корзина пуста", (await page.locator("#size-group [role=alert]").innerText()).includes("Выберите размер") && (await cartItems()).length === 0);
    await nav(`${base}/product/mug`);
    check(vp.label, "термокружка: цена «уточняется»", (await page.locator("[data-price]").first().innerText()).includes("уточняется"));
    check(vp.label, "товар без цены: кнопки «В корзину» нет", (await page.getByRole("button", { name: "В корзину" }).count()) === 0);
    await page.locator("[data-buy]").first().click();
    check(vp.label, "товар без цены: открывается вопрос о цене", await page.locator("[data-ask][open], dialog[open]").first().isVisible());
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    check(vp.label, "товар без цены не попадает в корзину", (await cartItems()).length === 0);
    // старая корзина с вещью без цены: в корзине ошибка, оформление не отправляет
    await setCart([{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }, { slug: "cap", color: "navy", size: null, qty: 1 }]);
    await nav(`${base}/cart`);
    await page.getByText("Цена уточняется").first().waitFor({ timeout: 10000 });
    check(vp.label, "корзина: позиция без цены отмечена, оформление недоступно", (await page.locator('a[href="/checkout"][aria-disabled="true"]').count()) === 1);
    await nav(`${base}/checkout`);
    await page.locator("[data-cart-errors]").waitFor({ timeout: 10000 });
    check(vp.label, "оформление: список позиций с ошибкой и ссылка в корзину", (await page.locator("[data-cart-errors]").innerText()).includes("Шапочка") && (await page.locator('[data-cart-errors] a[href="/cart"]').count()) === 1);
    await setCart([{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }]);
    await nav(`${base}/checkout`);
    await page.locator('input[name="deliveryMethod"]').first().waitFor({ timeout: 10000 });
    await page.locator("#name").fill("Тест Ошибок");
    await page.locator("#phone").fill("12");
    await page.locator("#email").fill("qa@");
    await page.locator("#city").fill("Казань");
    await page.locator('input[name="deliveryMethod"][value="manual"]').check();
    await page.locator('button[type="submit"]:visible').click();
    await page.waitForTimeout(300);
    const errText = await page.locator("form").innerText();
    check(vp.label, "неверные телефон, email, пустой адрес и нет согласия: ошибки у полей", ["Введите телефон", "Проверьте email", "Укажите адрес", "Нужно согласие"].every((t) => errText.includes(t)));
    check(vp.label, "фокус на первом поле с ошибкой, данные не стёрты", (await page.evaluate(() => document.activeElement?.id)) === "phone" && (await page.inputValue("#name")) === "Тест Ошибок" && page.url().endsWith("/checkout"));
    await shot("00-checkout-errors", true);
    await setCart([]);

    // 1. карточка товара: SEO, GEO-блоки, в корзину
    await nav(`${base}/product/anorak`);
    const types = await ldTypes(page);
    check(vp.label, "карточка: JSON-LD Product, Offer, BreadcrumbList, FAQPage, Organization, WebSite", ["Product", "BreadcrumbList", "FAQPage", "Organization", "WebSite"].every((t) => types.includes(t)), types.join(","));
    const og = await page.$$eval('meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"]', (els) => els.map((e) => e.getAttribute("property") ?? e.getAttribute("name") ?? e.getAttribute("rel")));
    check(vp.label, "карточка: og:title, og:image, twitter:card, canonical", ["og:title", "og:image", "twitter:card", "canonical"].every((k) => og.includes(k)));
    check(vp.label, "карточка: крошки и блок «О товаре» в HTML", (await page.getByRole("navigation", { name: "Хлебные крошки" }).count()) > 0 && (await page.locator("[data-product-facts]").innerText()).includes("Уход"));
    await page.locator("#size-group").getByRole("radio", { name: "S-M", exact: true }).click();
    await page.getByRole("button", { name: "В корзину" }).first().click();
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem("medform-cart") ?? "{}").state?.items ?? []).length > 0, null, { timeout: 5000 });
    check(vp.label, "товар добавлен в корзину", true);

    // 2. оформление
    await nav(`${base}/checkout`);
    await page.locator('input[name="deliveryMethod"]').first().waitFor({ timeout: 10000 });
    const methods = await page.locator('input[name="deliveryMethod"]').evaluateAll((els) => els.map((e) => e.value));
    check(vp.label, "без ключей СДЭК только ручные способы", JSON.stringify(methods) === JSON.stringify(["manual", "city", "self"]), methods.join(","));
    check(vp.label, "способы оплаты: карта и СБП", (await page.locator('input[name="paymentMethod"]').count()) === 2);
    const consent = page.locator("label").filter({ has: page.locator("#consentPd") });
    const hrefs = await consent.locator("a").evaluateAll((els) => els.map((a) => a.getAttribute("href")));
    check(vp.label, "согласие ссылается на согласие, политику и оферту", ["/legal/consent", "/legal/privacy", "/legal/offer"].every((h) => hrefs.includes(h)), hrefs.join(","));
    check(vp.label, "чекбокс согласия не отмечен", !(await page.locator("#consentPd").isChecked()));
    await page.locator("#name").fill("Тест Оплаты");
    await page.locator("#phone").fill("+7 900 000-00-00");
    await page.locator("#email").fill("qa@example.com");
    await page.locator("#city").fill("Казань");
    await page.locator('input[name="deliveryMethod"][value="self"]').check();
    check(vp.label, "самовывоз: поле адреса скрыто", (await page.locator("#address").count()) === 0);
    await page.locator('input[name="paymentMethod"][value="sbp"]').check();
    await page.locator("#consentPd").check();
    check(vp.label, "оформление: нет горизонтальной прокрутки", await noHScroll(page));
    await shot("01-checkout", true);
    await page.locator('button[type="submit"]:visible').click();

    // 3. тестовая оплата
    await page.waitForURL(/\/pay\/test\//, { timeout: 15000 });
    const amount = await page.locator("[data-pay-amount]").innerText();
    check(vp.label, "страница тестовой оплаты с суммой", /3\s?200/.test(amount), amount);
    await shot("02-pay");
    await page.getByRole("button", { name: "Оплатить", exact: true }).click();
    await page.waitForURL(/\/order\/[^?]+\?payment=return/, { timeout: 15000 });
    const status = await page.locator("[data-order-status]").getAttribute("data-order-status");
    check(vp.label, "заказ оплачен", status === "paid" && (await page.getByRole("heading", { name: "Заказ оплачен" }).count()) === 1, status);
    check(vp.label, "в заказе самовывоз", (await page.locator("main").innerText()).includes("Самовывоз"));
    await shot("03-order-paid", true);

    // 4. повтор «уведомления» не меняет заказ (идемпотентность)
    const token = page.url().split("/order/")[1].split("?")[0];
    const again = await page.request.post(`${base}/api/payments/test`, { form: { token, action: "cancel" }, maxRedirects: 0 });
    await nav(`${base}/order/${token}`);
    check(vp.label, "повторное уведомление не меняет оплаченный заказ", again.status() === 303 && (await page.locator("[data-order-status]").getAttribute("data-order-status")) === "paid");

    // 4б. отмена оплаты -> повтор -> оплата (1440): заказ сохраняется, повтор не дублирует историю
    if (vp.label === "1440") {
      await nav(`${base}/product/joggers`);
      await page.locator("#size-group").getByRole("radio", { name: "L-XL", exact: true }).click();
      await page.getByRole("button", { name: "В корзину" }).first().click();
      await nav(`${base}/checkout`);
      await page.locator('input[name="deliveryMethod"]').first().waitFor({ timeout: 10000 });
      for (const [id, v] of [["name", "Тест Отмены"], ["phone", "+7 900 000-00-01"], ["email", "qa-cancel@example.com"], ["city", "Казань"]]) await page.locator(`#${id}`).fill(v);
      await page.locator('input[name="deliveryMethod"][value="manual"]').check();
      await page.locator("#address").fill("ул. Баумана, 5");
      check(vp.label, "доставка с менеджером: пояснение, что доставка оплачивается отдельно", (await page.locator("[data-delivery-later]").count()) === 1);
      await page.locator('input[name="paymentMethod"][value="card"]').check();
      await page.locator("#consentPd").check();
      await page.locator('button[type="submit"]:visible').click();
      await page.waitForURL(/\/pay\/test\//, { timeout: 15000 });
      await page.getByRole("button", { name: "Отменить оплату" }).click();
      await page.waitForURL(/\/order\/[^?]+\?payment=return/, { timeout: 15000 });
      check(vp.label, "отмена оплаты: заказ ждёт оплаты, есть кнопка повтора", (await page.locator("[data-order-status]").getAttribute("data-order-status")) === "awaiting_payment" && (await page.getByText("Оплата не прошла").count()) === 1);
      await shot("03b-pay-cancelled");
      await page.getByRole("button", { name: /Оплатить заказ/ }).click();
      await page.waitForURL(/\/pay\/test\//, { timeout: 15000 });
      await page.getByRole("button", { name: "Оплатить", exact: true }).click();
      await page.waitForURL(/\/order\/[^?]+\?payment=return/, { timeout: 15000 });
      check(vp.label, "повторная оплата прошла", (await page.locator("[data-order-status]").getAttribute("data-order-status")) === "paid");
      check(vp.label, "оплаченный заказ: доставка «сообщит менеджер»", (await page.locator("main").innerText()).includes("сообщит менеджер"));
    }

    // 5. юр. документы и подвал
    for (const doc of LEGAL) {
      const r = await page.goto(`${base}/legal/${doc}`, { waitUntil: "domcontentloaded" });
      const text = await page.locator("[data-legal-doc]").innerText();
      check(vp.label, `документ /legal/${doc}`, r.status() === 200 && text.length > 150 && (await page.locator("h1").count()) === 1, `${text.length} симв.`);
    }
    await page.goto(`${base}/legal/requisites`, { waitUntil: "load" });
    check(vp.label, "реквизиты: плейсхолдеры «[уточняется]» видны", (await page.locator("[data-legal-doc] mark").count()) >= 5);
    check(vp.label, "реквизиты: нет горизонтальной прокрутки", await noHScroll(page));
    await shot("04-requisites", true);
    await page.goto(`${base}/legal/returns`, { waitUntil: "load" });
    await shot("05-returns");
    const footer = await page.locator("footer").innerText();
    const footLinks = await page.locator("footer a").evaluateAll((els) => els.map((a) => a.getAttribute("href")));
    check(vp.label, "подвал: продавец, ИНН, ссылки на все документы", footer.includes("ИНН") && LEGAL.every((d) => footLinks.includes(`/legal/${d}`)));

    // 6. FAQ
    await nav(`${base}/faq`);
    check(vp.label, "/faq: FAQPage JSON-LD и вопрос про клиники", (await ldTypes(page)).includes("FAQPage") && (await page.locator("main").innerText()).includes("клиник"));
    await shot("06-faq");

    // 7. cookie-баннер ссылается на политику (новый контекст без согласия)
    const c2 = await browser.newContext({ ...vp.opts, locale: "ru-RU", serviceWorkers: "block" });
    const p2 = await c2.newPage();
    await p2.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    const banner = p2.getByRole("dialog", { name: "Настройки cookies" });
    await banner.waitFor({ timeout: 10000 });
    const bl = await banner.locator("a").evaluateAll((els) => els.map((a) => a.getAttribute("href")));
    check(vp.label, "cookie-баннер: ссылки на cookies и политику ПДн", bl.includes("/legal/privacy") && bl.includes("/legal/cookies"));
    await c2.close();

    check(vp.label, "нет ошибок в консоли", errors.length === 0, errors.slice(0, 3).join(" | "));
  } catch (e) {
    check(vp.label, "сценарий прерван", false, String(e.message ?? e).slice(0, 300));
    await shot("error").catch(() => {});
  }
  await ctx.close();
}

// каталог целиком: каждый товар в каждом цвете и размере (сервер считает цену сам, цене клиента не верит)
{
  const ip = () => `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const post = (p, body) => fetch(`${base}${p}`, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip() }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
  const SLUGS = ["tshirt", "anorak", "joggers", "sabo", "halat", "cap", "dokerka", "lanyard", "shopper", "mug"];
  // цвета по таблице заказчика (как в сидах); число цветов сверяем с карточкой на сайте
  const COLORS = { tshirt: ["white", "grey", "blue"], anorak: ["navy", "blue", "emerald", "lightblue", "pink", "white"], joggers: ["navy", "blue", "emerald", "lightblue", "pink", "white"], sabo: ["white", "grey", "black", "navy", "pink"], halat: ["white"], cap: ["navy", "blue", "emerald", "lightblue", "pink", "white"], dokerka: ["navy", "blue", "emerald", "lightblue", "pink", "white"], lanyard: ["black", "grey", "blue"], shopper: ["silver"], mug: ["silver"] };
  const variants = [];
  for (const slug of SLUGS) {
    const r = await fetch(`${base}/product/${slug}`);
    const html = await r.text();
    const colorRadios = (html.match(/role="radiogroup" aria-label="Цвет"[^]*?<\/div>/)?.[0].match(/role="radio"/g) ?? []).length;
    check("http", `/product/${slug}: страница открывается, цветов ${COLORS[slug].length}`, r.status === 200 && colorRadios === COLORS[slug].length, `радио цветов: ${colorRadios}`);
  }
  for (const slug of SLUGS) for (const color of COLORS[slug]) {
    const q = await post("/api/cart/quote", { items: [{ slug, color, size: null, qty: 1 }] });
    const line = q.json?.lines?.[0];
    const sizes = line?.sizes?.length ? line.sizes : [null];
    for (const size of sizes) variants.push({ slug, color, size });
  }
  const lines = [];
  for (let i = 0; i < variants.length; i += 50) lines.push(...((await post("/api/cart/quote", { items: variants.slice(i, i + 50).map((v) => ({ ...v, qty: 1 })) })).json?.lines ?? []));
  const priced = lines.filter((l) => !l.error);
  const pending = lines.filter((l) => l.error === "Цена уточняется");
  check("http", `каталог: ${variants.length} вариантов, у всех есть цена или «Цена уточняется»`, lines.length === variants.length && priced.length + pending.length === lines.length, `с ценой ${priced.length}, без цены ${pending.length}, другие ошибки: ${lines.filter((l) => l.error && l.error !== "Цена уточняется").map((l) => `${l.slug}/${l.color}/${l.size}: ${l.error}`).slice(0, 3).join("; ")}`);
  check("http", "без цены только шапочка, докерка, халат, шнурок, шопер, термокружка", [...new Set(pending.map((l) => l.slug))].sort().join() === ["cap", "dokerka", "halat", "lanyard", "mug", "shopper"].sort().join());
  // заказать все варианты с ценой (по 50 строк в заказе), клиентская цена игнорируется
  let orderedLines = 0, okOrders = 0, totalOk = true;
  for (let i = 0; i < priced.length; i += 50) {
    const chunk = priced.slice(i, i + 50).map((l) => ({ slug: l.slug, color: l.color, size: l.size, qty: 1, priceKop: 1 }));
    const r = await post("/api/orders", { name: "Тест Каталога", phone: "+7 900 000-00-02", email: "qa-catalog@example.com", city: "Казань", deliveryMethod: "self", consentPd: true, items: chunk, totalKop: 100 });
    if (r.status === 201) {
      okOrders++; orderedLines += chunk.length;
      const page = await (await fetch(`${base}/order/${r.json.token}`)).text();
      const want = priced.slice(i, i + 50).reduce((s, l) => s + l.priceKop, 0);
      totalOk &&= page.replace(/[\s\u00a0\u202f]/g, "").includes(`${new Intl.NumberFormat("ru-RU").format(want / 100).replace(/[\s\u00a0\u202f]/g, "")}₽`);
    } else check("http", "заказ вариантов каталога", false, JSON.stringify(r.json).slice(0, 200));
  }
  check("http", `все ${priced.length} вариантов с ценой заказаны (${okOrders} заказа)`, orderedLines === priced.length);
  check("http", "сумма заказа посчитана сервером, цена из запроса не принята", totalOk);
  const one = await post("/api/orders", { name: "Тест", phone: "+7 900 000-00-02", email: "qa@example.com", city: "Казань", deliveryMethod: "self", consentPd: true, items: [{ slug: "mug", color: "silver", size: null, qty: 1 }] });
  check("http", "термокружка без цены: заказ отклонён с понятной ошибкой", one.status === 422 && one.json?.errors?.items === "Термокружка: Цена уточняется", JSON.stringify(one.json));
  const hp = await post("/api/orders", { name: "Бот", phone: "+7 900 000-00-02", email: "qa@example.com", city: "Казань", deliveryMethod: "self", consentPd: true, website: "http://spam", items: [{ slug: "anorak", color: "navy", size: "S-M", qty: 1 }] });
  check("http", "honeypot: заказ отклонён без подробностей", hp.status === 422 && !!hp.json?.errors?.form && !hp.json?.errors?.website);
}

// sitemap, robots, llms.txt (без браузера)
const get = async (p) => { const r = await fetch(`${base}${p}`); return { status: r.status, text: await r.text(), type: r.headers.get("content-type") ?? "" }; };
const sm = await get("/sitemap.xml");
check("http", "sitemap.xml: каталог, товары, документы, faq", sm.status === 200 && ["/catalog", "/product/anorak", "/product/joggers", "/legal/offer", "/legal/returns", "/faq"].every((p) => sm.text.includes(`${p}</loc>`)));
const rb = await get("/robots.txt");
const indexing = !/Disallow: \/\s*$/m.test(rb.text);
check("http", `robots.txt (${indexing ? "индексация включена" : "закрыто"})`, rb.status === 200 && (indexing ? rb.text.includes("GPTBot") && rb.text.includes("YandexBot") && rb.text.includes("Sitemap:") : rb.text.includes("Disallow: /")));
const ll = await get("/llms.txt");
check("http", "llms.txt: бренд, каталог, доставка, оплата, контакты", ll.status === 200 && ll.type.startsWith("text/plain") && ["# MEDFORM", "## Каталог", "СДЭК", "СБП", "/contacts"].every((s) => ll.text.includes(s)));
const lf = await get("/llms-full.txt");
check("http", "llms-full.txt: товары и вопросы", lf.status === 200 && lf.text.includes("## Товары") && lf.text.includes("## Вопросы и ответы"));
const og = await fetch(`${base}/og/default.jpg`);
check("http", "OG-картинка по умолчанию", og.status === 200 && (og.headers.get("content-type") ?? "").includes("image"));

await browser.close();
const failed = results.filter((r) => !r.ok);
writeFileSync(path.join(out, "results.json"), JSON.stringify({ base, at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed, artifacts: ${path.relative(process.cwd(), out)}`);
process.exit(failed.length ? 1 : 0);
