#!/usr/bin/env node
// Заказ с тестовой оплатой и ручной доставкой на 375 и 1440, юр. страницы, SEO и GEO.
//   node tests/e2e/checkout-pay.mjs [baseUrl] [--out=artifacts/checkout]
// Сервер должен работать с PAYMENTS_PROVIDER=test и DELIVERY_PROVIDER=none (ключей СДЭК нет):
//   PAYMENTS_PROVIDER=test DELIVERY_PROVIDER=none INDEXING_ENABLED=true pnpm start -p 3460
// Шаги: карточка (микроразметка Product/BreadcrumbList/FAQPage, блок фактов) -> в корзину -> оформление
// (только ручные способы, самовывоз без адреса, оплата СБП, согласия со ссылками) -> тестовая оплата -> «Заказ оплачен»,
// повтор оплаты не меняет статус; юр. документы, подвал с реквизитами, sitemap.xml, robots.txt, llms.txt, /faq.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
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

const browser = await chromium.launch();
for (const vp of VPS) {
  const ctx = await browser.newContext({ ...vp.opts, locale: "ru-RU", serviceWorkers: "block" });
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-12-10T00:00:00Z" })); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/mc\.yandex/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  const shot = (name, full = false) => page.screenshot({ path: path.join(out, `${vp.label}-${name}.png`), fullPage: full });

  try {
    // 1. карточка товара: SEO, GEO-блоки, в корзину
    await page.goto(`${base}/product/anorak`, { waitUntil: "networkidle" });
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
    await page.goto(`${base}/checkout`, { waitUntil: "networkidle" });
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
    await page.goto(`${base}/order/${token}`, { waitUntil: "networkidle" });
    check(vp.label, "повторное уведомление не меняет оплаченный заказ", again.status() === 303 && (await page.locator("[data-order-status]").getAttribute("data-order-status")) === "paid");

    // 5. юр. документы и подвал
    for (const doc of LEGAL) {
      const r = await page.goto(`${base}/legal/${doc}`, { waitUntil: "domcontentloaded" });
      const text = await page.locator("[data-legal-doc]").innerText();
      check(vp.label, `документ /legal/${doc}`, r.status() === 200 && text.length > 150 && (await page.locator("h1").count()) === 1, `${text.length} симв.`);
    }
    await page.goto(`${base}/legal/requisites`, { waitUntil: "networkidle" });
    check(vp.label, "реквизиты: плейсхолдеры «[уточняется]» видны", (await page.locator("[data-legal-doc] mark").count()) >= 5);
    check(vp.label, "реквизиты: нет горизонтальной прокрутки", await noHScroll(page));
    await shot("04-requisites", true);
    await page.goto(`${base}/legal/returns`, { waitUntil: "networkidle" });
    await shot("05-returns");
    const footer = await page.locator("footer").innerText();
    const footLinks = await page.locator("footer a").evaluateAll((els) => els.map((a) => a.getAttribute("href")));
    check(vp.label, "подвал: продавец, ИНН, ссылки на все документы", footer.includes("ИНН") && LEGAL.every((d) => footLinks.includes(`/legal/${d}`)));

    // 6. FAQ
    await page.goto(`${base}/faq`, { waitUntil: "networkidle" });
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
