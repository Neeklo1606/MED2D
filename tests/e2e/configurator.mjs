// Critical path: photo fitting room -> share link -> add look -> cart -> checkout.
// The fitting room shows ready photos of looks ([data-look-photo]): a frame is gender + view + suit colour + coat.
// Only anorak, joggers and halat can be tried on; top and trousers share one colour.
import { acceptCookies, assert, newContext, norm, scenario, waitToast, watchPage } from "./lib.mjs";

const card = (page, slug) => page.locator(`article[data-card="${slug}"]:visible`);
const wearBtn = (page, slug) => card(page, slug).locator("button[aria-pressed]");
const radio = (scope, name) => scope.getByRole("radio", { name, exact: true });
const totalBlock = (page) => page.locator("div.bg-accent:visible").filter({ hasText: "Добавить весь образ в корзину" });
const stage = (page) => page.locator("[data-look-photo]:visible");
const genderBtn = (page, g) => page.locator(`button[aria-label="${g === "m" ? "Мужская модель" : "Женская модель"}"]:visible`);

async function waitAttr(loc, attr, value, timeout = 5000) {
  const t0 = Date.now();
  let cur;
  while (Date.now() - t0 < timeout) {
    cur = await loc.getAttribute(attr).catch(() => undefined);
    if (cur === value) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${attr} expected "${value}", got "${cur}"`);
}
async function ensureWorn(page, slug) {
  const b = wearBtn(page, slug);
  if ((await b.getAttribute("aria-pressed")) !== "true") await b.click();
  await waitAttr(b, "aria-pressed", "true");
}
async function pick(page, slug, radioName) {
  const r = radio(card(page, slug), radioName);
  await r.click();
  await waitAttr(r, "aria-checked", "true");
}
async function totalRows(page) {
  return (await totalBlock(page).locator("ul > li").allInnerTexts()).map(norm);
}
async function waitUrl(page, re, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (re.test(decodeURIComponent(page.url()))) return;
    await page.waitForTimeout(100);
  }
  throw new Error(`URL ${decodeURIComponent(page.url())} does not match ${re}`);
}
async function cartItems(page) {
  return page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem("medform-cart") ?? "null")?.state?.items ?? []; } catch { return []; }
  });
}
async function inViewport(page, loc) {
  const box = await loc.boundingBox();
  const vp = page.viewportSize();
  return !!box && box.x < vp.width && box.x + box.width > 0 && box.y < vp.height && box.y + box.height > 0;
}
/** The stage shows `key` and the photo for it is decoded and fully faded in. */
async function waitFrame(page, key, timeout = 10000) {
  await waitAttr(stage(page), "data-frame", key, timeout);
  await page.waitForFunction((k) => {
    const el = [...document.querySelectorAll("[data-look-photo]")].find((e) => e.offsetParent !== null);
    return !!el && [...el.querySelectorAll("img")].some((i) => i.getAttribute("src")?.includes(k) && i.complete && i.naturalWidth > 0 && Number(getComputedStyle(i).opacity) > 0.99);
  }, key, { timeout });
}
const zoomOf = async (page) => Number(await stage(page).getAttribute("data-zoom"));
async function waitZoom(page, pred, timeout = 3000) {
  const t0 = Date.now();
  let z;
  while (Date.now() - t0 < timeout) {
    z = await zoomOf(page);
    if (pred(z)) return z;
    await page.waitForTimeout(80);
  }
  throw new Error(`data-zoom ${z} did not reach the expected value`);
}

/** Outfit built by the scenario; also what the share URL must restore. Trousers follow the top colour. */
const OUTFIT = [
  { slug: "anorak", color: "тёмно-синий", size: "S-M", q: "top=anorak.navy.S-M" },
  { slug: "joggers", color: "тёмно-синий", size: "L-XL", q: "bottom=joggers.navy.L-XL" },
  { slug: "halat", color: "белый", size: "XS", q: "coat=halat.white.XS" },
];
const frameOf = (g, view = "front", coat = true) => `${g}_${view}_navy_${coat ? "coat" : "nocoat"}`;

async function verifyOutfit(page) {
  for (const o of OUTFIT) {
    await waitAttr(wearBtn(page, o.slug), "aria-pressed", "true");
    await waitAttr(radio(card(page, o.slug), o.color), "aria-checked", "true");
    await waitAttr(radio(card(page, o.slug), o.size), "aria-checked", "true");
  }
  const rows = await totalRows(page);
  assert(rows.length === OUTFIT.length, `ИТОГО has ${rows.length} rows, expected ${OUTFIT.length}: ${rows.join(" | ")}`);
}

export async function runConfigurator({ browser, base, vpKey, vpDef, results, db, readonly }) {
  const vp = vpDef.label;
  const ctx = await newContext(browser, vpDef);
  const page = await ctx.newPage();
  const log = watchPage(page, base);
  // without a database the price quote is expected to fail with 503; the UI must handle it
  const allowed = [];
  log.allow = (u) => allowed.some((re) => re.test(u));
  if (db !== "ok") allowed.push(/\/api\/cart\/quote/);
  const s = scenario(results, { vp, group: "configurator", page });
  const step = s.step;
  const gender = vpKey === "mobile" ? "m" : "f"; // exercise both genders across the two runs
  const threeD = [];
  page.on("request", (r) => { if (/\/3d\/|\.glb(\?|$)/.test(r.url())) threeD.push(r.url()); });

  await step("open /catalog and accept cookies", async () => {
    const r = await page.goto(`${base}/catalog`, { waitUntil: "domcontentloaded" });
    assert(r.status() === 200, `status ${r.status()}`);
    await acceptCookies(page);
  }, { fatal: true });

  await step("photo stage shows the default look (Ж, front, pink, exact)", async () => {
    await waitFrame(page, "f_front_pink_nocoat", 20000);
    assert((await stage(page).getAttribute("data-exact")) === "1", "default frame is not exact");
    assert((await page.locator("[data-look-soon]:visible").count()) === 0, "«скоро» banner on an exact frame");
    assert((await page.locator("canvas").count()) === 0, "a canvas is rendered: 3D should be off");
    assert(!threeD.length, `3D assets requested: ${threeD.slice(0, 3).join(", ")}`);
  }, { fatal: true, shot: true });

  await step("only anorak, joggers, halat can be tried on (others «Скоро»)", async () => {
    for (const slug of ["anorak", "joggers", "halat"]) assert((await wearBtn(page, slug).count()) === 1, `${slug}: no try-on button`);
    for (const slug of ["tshirt", "sabo", "cap", "dokerka", "lanyard", "shopper"]) {
      const b = card(page, slug).locator("button[data-soon]");
      assert((await b.count()) === 1 && (await b.isDisabled()) && norm(await b.innerText()) === "Скоро", `${slug}: no disabled «Скоро» button`);
      assert((await wearBtn(page, slug).count()) === 0, `${slug}: has a try-on button`);
    }
  });

  await step("top colour navy: trousers follow, frame changes", async () => {
    await ensureWorn(page, "anorak");
    await pick(page, "anorak", "тёмно-синий");
    await waitAttr(radio(card(page, "joggers"), "тёмно-синий"), "aria-checked", "true");
    await waitFrame(page, "f_front_navy_nocoat");
    await waitUrl(page, /bottom=joggers\.navy/);
    await waitUrl(page, /top=anorak\.navy/);
  });

  await step("trousers colour changes the top too", async () => {
    await pick(page, "joggers", "изумрудный");
    await waitAttr(radio(card(page, "anorak"), "изумрудный"), "aria-checked", "true");
    await waitFrame(page, "f_front_emerald_nocoat");
    await pick(page, "joggers", "тёмно-синий");
    await waitAttr(radio(card(page, "anorak"), "тёмно-синий"), "aria-checked", "true");
    await waitFrame(page, "f_front_navy_nocoat");
  });

  await step("choose sizes S-M / L-XL", async () => {
    const sizes = async (slug) => card(page, slug).getByRole("radiogroup", { name: /^Размер/ }).getByRole("radio").allInnerTexts();
    assert(JSON.stringify(await sizes("anorak")) === '["S-M","L-XL"]', `anorak sizes ${await sizes("anorak")}`);
    assert(JSON.stringify(await sizes("joggers")) === '["S-M","L-XL"]', `joggers sizes ${await sizes("joggers")}`);
    await pick(page, "anorak", "S-M");
    await ensureWorn(page, "joggers");
    await pick(page, "joggers", "L-XL");
    await waitUrl(page, /top=anorak\.navy\.S-M/);
    await waitUrl(page, /bottom=joggers\.navy\.L-XL/);
  });

  await step("halat on: coat frame of the same colour", async () => {
    const sizes = await card(page, "halat").getByRole("radiogroup", { name: /^Размер/ }).getByRole("radio").allInnerTexts();
    assert(JSON.stringify(sizes) === '["XS","S-M","L-XL"]', `halat sizes ${sizes}`);
    await ensureWorn(page, "halat");
    await pick(page, "halat", "XS");
    await waitFrame(page, frameOf("f"));
    assert((await stage(page).getAttribute("data-exact")) === "1", "coat frame is not exact");
    await waitUrl(page, /coat=halat\.white\.XS/);
  }, { shot: true });

  await step("ИТОГО lists the outfit and sums prices (6 200 ₽)", async () => {
    await verifyOutfit(page);
    const txt = norm(await totalBlock(page).innerText());
    assert(/Итого\s*6 200 ₽/i.test(txt), `ИТОГО header: ${txt.slice(0, 80)}`);
  });

  await step("switch Ж -> М keeps the outfit, male frame", async () => {
    await genderBtn(page, "m").click();
    await waitAttr(genderBtn(page, "m"), "aria-pressed", "true");
    await waitUrl(page, /g=m/);
    await verifyOutfit(page);
    await waitFrame(page, frameOf("m"));
  }, { shot: true });

  if (gender === "f") {
    await step("switch М -> Ж keeps the outfit, female frame", async () => {
      await genderBtn(page, "f").click();
      await waitAttr(genderBtn(page, "f"), "aria-pressed", "true");
      await waitUrl(page, /g=f/);
      await verifyOutfit(page);
      await waitFrame(page, frameOf("f"));
    });
  }

  await step("zoom + enlarges the photo", async () => {
    assert((await zoomOf(page)) === 1, `start zoom ${await zoomOf(page)}`);
    const img = stage(page).locator('[role="img"]');
    const before = await img.evaluate((e) => e.style.transform);
    await page.locator('button[aria-label="Приблизить"]:visible').click();
    await page.locator('button[aria-label="Приблизить"]:visible').click();
    await waitZoom(page, (z) => z > 1.7);
    const after = await img.evaluate((e) => e.style.transform);
    assert(before !== after, `transform unchanged: ${after}`);
  });

  await step("zoom − reduces it back to 1", async () => {
    await page.locator('button[aria-label="Отдалить"]:visible').click();
    await waitZoom(page, (z) => z > 1 && z < 1.5);
    await page.locator('button[aria-label="Отдалить"]:visible').click();
    await page.locator('button[aria-label="Отдалить"]:visible').click();
    await waitZoom(page, (z) => z === 1);
  });

  await step("back view: back frame, then front again", async () => {
    await page.getByRole("button", { name: "Вид сзади" }).locator("visible=true").click();
    await waitFrame(page, frameOf(gender, "back"));
    assert((await stage(page).getAttribute("data-exact")) === "1", "back frame is not exact");
    await page.getByRole("button", { name: "Вид спереди" }).locator("visible=true").click();
    await waitFrame(page, frameOf(gender));
  }, { shot: true });

  let shareUrl = "";
  await step("share URL encodes the outfit", async () => {
    await page.waitForTimeout(500); // replaceState debounce 300 ms
    shareUrl = page.url();
    const q = decodeURIComponent(new URL(shareUrl).search);
    const missing = [`g=${gender}`, ...OUTFIT.map((o) => o.q)].filter((p) => !q.includes(p));
    assert(!missing.length, `URL ${q} lacks ${missing.join(", ")}`);
  });

  await step("share URL round-trip (fresh tab restores outfit and frame)", async () => {
    assert(shareUrl, "no share URL");
    const p2 = await ctx.newPage();
    const log2 = watchPage(p2, base);
    log2.allow = log.allow;
    try {
      await p2.goto(shareUrl, { waitUntil: "domcontentloaded" });
      await verifyOutfit(p2);
      await waitAttr(genderBtn(p2, gender), "aria-pressed", "true");
      await waitFrame(p2, frameOf(gender));
      const errs = log2.take();
      assert(!errs.length, `console errors on restored page: ${errs.join(" || ")}`);
    } finally {
      await p2.close();
    }
  });

  await step("«Снять всё» empties the look, model photo stays", async () => {
    await page.locator("button:visible", { hasText: "Снять всё" }).click();
    await totalBlock(page).getByText("Наденьте вещи из списка").waitFor({ timeout: 3000 });
    for (const o of OUTFIT) await waitAttr(wearBtn(page, o.slug), "aria-pressed", "false");
    await waitAttr(genderBtn(page, gender), "aria-pressed", "true");
    // no suit worn: nearest frame without a coat, same gender and view
    const key = await stage(page).getAttribute("data-frame");
    assert(new RegExp(`^${gender}_front_\\w+_nocoat$`).test(key ?? ""), `frame after «Снять всё»: ${key}`);
    await waitFrame(page, key);
  }, { shot: true });

  await step("reload after «Снять всё» keeps the empty look", async () => {
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: "domcontentloaded" });
    await stage(page).waitFor({ timeout: 10000 });
    await page.waitForTimeout(1000);
    const rows = await totalRows(page);
    assert(rows.length === 0, `after reload ИТОГО shows ${rows.length} items (${rows.join(" | ")}); URL ${decodeURIComponent(page.url())}`);
  });

  /* ---- add whole look with a missing size ---- */
  await step("«Добавить весь образ» with missing size: error on card", async () => {
    await page.goto(`${base}/catalog?g=f&top=anorak.navy.S-M&bottom=joggers.navy&coat=halat.white.XS`, { waitUntil: "domcontentloaded" });
    await waitAttr(wearBtn(page, "joggers"), "aria-pressed", "true");
    await waitFrame(page, "f_front_navy_coat");
    await totalBlock(page).getByRole("button", { name: "Добавить весь образ в корзину" }).click();
    await waitToast(page, /Выберите размер у отмеченных вещей/);
    const c = card(page, "joggers");
    await c.getByRole("alert").filter({ hasText: "Выберите размер" }).waitFor({ timeout: 3000 });
    await page.waitForTimeout(800); // smooth scroll
    assert(await inViewport(page, c), "flagged card was not scrolled into view");
    for (const slug of ["anorak", "halat"]) assert(!(await card(page, slug).getByRole("alert").count()), `${slug} with a size is flagged too`);
    assert((await cartItems(page)).length === 0, "items were added despite a missing size");
  }, { shot: true });

  await step("missing size: keyboard focus moves to the size group", async () => {
    const inside = await card(page, "joggers").evaluate((el) => {
      const a = document.activeElement;
      return el.contains(a) && !!a?.closest('[role="radiogroup"][aria-label^="Размер"]');
    });
    const active = await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.slice(0, 30)}`);
    assert(inside, `focus stays on «${norm(active)}», spec 2.5 requires focus on the size group of the flagged card`);
  });

  await step("fix size, add whole look (halat has no price yet)", async () => {
    await pick(page, "joggers", "L-XL");
    assert(!(await card(page, "joggers").getByRole("alert").count()), "error stays after choosing size");
    await totalBlock(page).getByRole("button", { name: "Добавить весь образ в корзину" }).click();
    // halat price is «уточняется»: priced items go to the cart, the toast explains the rest
    await waitToast(page, /Образ добавлен в корзину|уточняется/);
    const keys = (await cartItems(page)).map((i) => `${i.slug}.${i.color}.${i.size}`).sort();
    assert(JSON.stringify(keys) === JSON.stringify(["anorak.navy.S-M", "joggers.navy.L-XL"]), `cart: ${keys.join(", ")}`);
  });

  await step("add sabo (no photo yet) from its card dialog, size 40", async () => {
    const c = card(page, "sabo");
    await c.scrollIntoViewIfNeeded();
    await c.getByRole("button", { name: "Подробное описание и фото" }).click();
    const dlg = page.getByRole("dialog", { name: "Сабо" });
    await dlg.waitFor({ timeout: 5000 });
    const sizes = await dlg.getByRole("radiogroup", { name: /^Размер/ }).getByRole("radio").allInnerTexts();
    assert(sizes.join(",") === "36,37,38,39,40,41,42,43,44,45", `sabo sizes ${sizes}`);
    assert(await dlg.getByRole("button", { name: "Примерка этой вещи скоро появится" }).isDisabled(), "sabo try-on is not disabled in the dialog");
    await radio(dlg, "серый").click();
    await radio(dlg, "40").click();
    await dlg.getByRole("button", { name: "В корзину", exact: true }).click();
    await waitToast(page, /Добавлено в корзину/);
    await dlg.getByRole("button", { name: "Закрыть" }).click().catch(() => page.keyboard.press("Escape"));
    await dlg.waitFor({ state: "hidden", timeout: 3000 });
    const keys = (await cartItems(page)).map((i) => `${i.slug}.${i.color}.${i.size}`).sort();
    assert(JSON.stringify(keys) === JSON.stringify(["anorak.navy.S-M", "joggers.navy.L-XL", "sabo.grey.40"]), `cart: ${keys.join(", ")}`);
  });

  await step("header cart counter shows 3", async () => {
    const btn = page.locator("a[data-cart-button]:visible");
    await page.waitForFunction(() => {
      const a = [...document.querySelectorAll("a[data-cart-button]")].find((x) => x.offsetParent !== null);
      return a && /3/.test(a.textContent + (a.getAttribute("aria-label") ?? ""));
    }, null, { timeout: 3000 });
    await btn.click();
    await page.waitForURL(/\/cart$/, { timeout: 20000 });
  }, { fatal: true });

  /* ---- cart ---- */
  const line = (title) => page.locator("main li").filter({ has: page.locator("h3", { hasText: title }) });
  await step("cart shows 3 lines with product images", async () => {
    await page.locator("main li h3").first().waitFor({ timeout: 10000 });
    assert((await page.locator("main ul > li").count()) === 3, `lines: ${await page.locator("main ul > li").count()}`);
    for (const img of await page.locator("main li img").all()) {
      await img.scrollIntoViewIfNeeded();
      await page.waitForFunction((el) => el.complete, await img.elementHandle(), { timeout: 5000 });
      const ok = await img.evaluate((el) => el.naturalWidth > 0);
      assert(ok, `image not loaded: ${await img.getAttribute("src")}`);
    }
  }, { shot: true });

  await step("cart: change colour", async () => {
    await radio(line("Медицинский верх"), "розовый").click();
    await page.waitForTimeout(200);
    const it = (await cartItems(page)).find((i) => i.slug === "anorak");
    assert(it?.color === "pink", `anorak colour ${it?.color}`);
    await waitAttr(radio(line("Медицинский верх"), "розовый"), "aria-checked", "true");
  });

  await step("cart: change size", async () => {
    await radio(line("Медицинский верх"), "L-XL").click();
    await page.waitForTimeout(200);
    const it = (await cartItems(page)).find((i) => i.slug === "anorak");
    assert(it?.size === "L-XL", `anorak size ${it?.size}`);
  });

  await step("cart: change quantity", async () => {
    await line("Медицинский верх").getByRole("button", { name: "Больше" }).click();
    await page.waitForTimeout(200);
    const it = (await cartItems(page)).find((i) => i.slug === "anorak");
    assert(it?.qty === 2, `anorak qty ${it?.qty}`);
    assert(norm(await line("Медицинский верх").getByRole("group").innerText()).includes("2"), "stepper does not show 2");
  });

  await step(db === "ok" ? "cart: server prices and checkout enabled" : "cart: no DB -> graceful price error", async () => {
    if (db === "ok") {
      // anorak 3200×2 + joggers 3000 + sabo 3000 = 12 400 ₽
      await page.waitForFunction(() => /12\s?400\s?₽/.test(document.querySelector("aside")?.textContent?.replace(/[  ]/g, " ") ?? ""), null, { timeout: 10000 });
      await waitAttr(page.locator('a[href="/checkout"]:visible'), "aria-disabled", "false");
    } else {
      await page.getByRole("alert").filter({ hasText: "Не удалось обновить цены" }).waitFor({ timeout: 10000 });
      await waitAttr(page.locator('a[href="/checkout"]:visible'), "aria-disabled", "true");
    }
  }, { shot: true });

  await step("cart survives reload", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("main li h3").first().waitFor({ timeout: 10000 });
    assert((await page.locator("main ul > li").count()) === 3, "lines lost after reload");
    const keys = (await cartItems(page)).map((i) => `${i.slug}.${i.color}.${i.size}.${i.qty}`).sort();
    assert(JSON.stringify(keys) === JSON.stringify(["anorak.pink.L-XL.2", "joggers.navy.L-XL.1", "sabo.grey.40.1"]), `cart: ${keys.join(", ")}`);
  });

  /* ---- checkout ---- */
  await step("open checkout", async () => {
    if (db === "ok") await page.locator('a[href="/checkout"]:visible').click();
    else await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/checkout$/, { timeout: 10000 });
    await page.locator("#name").waitFor({ timeout: 10000 });
  }, { fatal: true });

  await step("checkout: delivery options, payment after call, consent unchecked", async () => {
    await page.locator('input[name="deliveryMethod"]').first().waitFor({ timeout: 10000 });
    const methods = await page.locator('input[name="deliveryMethod"]').evaluateAll((els) => els.map((e) => e.value));
    assert(methods.includes("manual") && methods.includes("self"), `delivery methods: ${methods.join(",")}`);
    const labels = norm(await page.locator("#deliveryMethod").innerText());
    assert(/Доставка по России/.test(labels) && /Самовывоз/.test(labels), `delivery labels: ${labels.slice(0, 160)}`);
    const pay = norm(await page.locator("[data-payment]").innerText());
    if (await page.locator('input[name="paymentMethod"]').count()) assert(/Перейти к оплате/.test(await page.locator('button[type="submit"]:visible').innerText()), "online payment without «Перейти к оплате»");
    else assert(/Оплата после звонка/.test(pay), `payment block: ${pay.slice(0, 120)}`);
    assert(!(await page.locator("#consentPd").isChecked()), "consent is pre-checked");
  });

  const submit = () => page.locator('button[type="submit"]:visible').click();
  await step("checkout: empty submit shows field errors and focuses first", async () => {
    // first delivery option («Доставка по России») needs an address
    await page.locator('input[name="deliveryMethod"]').first().check();
    for (const id of ["name", "phone", "email", "city", "address"]) await page.locator(`#${id}`).fill("");
    await submit();
    // the address error («Укажите адрес или пункт выдачи») is checked on the next submit: the schema adds it only once the base fields are valid
    const expected = ["Введите имя", "Введите телефон, например +7 900 000-00-00", "Проверьте email, например name@mail.ru", "Укажите город", "Нужно согласие на обработку персональных данных"];
    for (const t of expected) await page.getByText(t, { exact: true }).first().waitFor({ timeout: 3000 });
    await page.waitForTimeout(200);
    const focused = await page.evaluate(() => document.activeElement?.id);
    assert(focused === "name", `focus on #${focused}, expected #name`);
    assert((await page.locator("#name").getAttribute("aria-invalid")) === "true", "aria-invalid not set");
  }, { shot: true });

  await step("checkout: invalid phone/email messages", async () => {
    await page.locator("#name").fill("Тест QA");
    await page.locator("#phone").fill("123");
    await page.locator("#email").fill("not-an-email");
    await page.locator("#city").fill("Москва");
    await page.locator("#city").blur();
    await page.getByText("Введите телефон, например +7 900 000-00-00", { exact: true }).waitFor({ timeout: 3000 });
    await page.getByText("Проверьте email, например name@mail.ru", { exact: true }).waitFor({ timeout: 3000 });
    assert(!(await page.getByText("Введите имя", { exact: true }).count()), "name error remains for a valid name");
  });

  await step("checkout: delivery needs an address (error and focus)", async () => {
    await page.locator("#phone").fill("+7 900 000-00-00");
    await page.locator("#email").fill("qa@example.com");
    await page.locator("#consentPd").check();
    await submit();
    await page.getByText("Укажите адрес или пункт выдачи", { exact: true }).waitFor({ timeout: 3000 });
    await page.waitForTimeout(200);
    const focused = await page.evaluate(() => document.activeElement?.id);
    assert(focused === "address", `focus on #${focused}, expected #address`);
    assert(/\/checkout$/.test(page.url()), `navigated away: ${page.url()}`);
  });

  await step("checkout: «Самовывоз» hides address, valid data clears errors", async () => {
    await page.locator('input[name="deliveryMethod"][value="self"]').check();
    await page.locator("#address").waitFor({ state: "detached", timeout: 3000 });
    if (!(await page.locator("#consentPd").isChecked())) await page.locator("#consentPd").check();
    await page.locator("#email").blur();
    await page.waitForTimeout(200);
    const left = await page.locator("main p.text-red-700, main [role=alert]").allInnerTexts();
    assert(!left.length, `errors still shown: ${left.join(" | ")}`);
  }, { shot: true });

  await step("checkout: submit", async () => {
    if (readonly) throw Object.assign(new Error("read-only target"), { skip: true });
    allowed.push(/\/api\/orders/);
    await submit();
    if (db === "ok") {
      const limited = page.locator("main [role=alert]").filter({ hasText: /Слишком много заявок/ });
      await Promise.race([page.waitForURL(/\/order\/|\/pay\//, { timeout: 15000 }), limited.waitFor({ timeout: 15000 })]);
      // repeated local runs hit the per-IP order limit (429): not an app failure, restart the server to reset it
      if (await limited.count()) throw Object.assign(new Error("orders rate-limited (429) after earlier runs"), { skip: true });
      if (/\/order\//.test(page.url())) {
        await page.getByText(/MF-\d{5}/).first().waitFor({ timeout: 5000 });
        assert((await page.locator("main").innerText()).includes("Самовывоз"), "order page does not show «Самовывоз»");
      }
      assert((await cartItems(page)).length === 0, "cart not cleared after the order");
    } else {
      const box = page.locator("main [role=alert]").filter({ hasText: /Не удалось|Нет соединения/ });
      await box.waitFor({ timeout: 10000 });
      assert(/\/checkout$/.test(page.url()), `navigated away: ${page.url()}`);
      assert((await page.locator("#name").inputValue()) === "Тест QA", "form data lost after failed submit");
      assert(!(await page.getByText("Что-то пошло не так").count()), "error boundary shown");
    }
  }, { shot: true });

  await step("no console errors during the flow", async () => {
    const errs = log.take();
    assert(!errs.length, errs.slice(0, 6).join(" || "));
    assert(!threeD.length, `3D assets requested: ${threeD.slice(0, 3).join(", ")}`);
  }, { always: true });

  results.warnings ??= [];
  results.warnings.push(...log.warnings.map((w) => `${vp} configurator: ${w}`));
  await ctx.close();
}

/** A failed look photo download (flaky mobile network) must not take the page down. */
export async function runPhotoFailure({ browser, base, vpDef, results }) {
  const vp = vpDef.label;
  const ctx = await newContext(browser, vpDef);
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-11-23T00:00:00Z" })); } catch { /* ignore */ } });
  const page = await ctx.newPage();
  const s = scenario(results, { vp, group: "resilience", page });
  await page.route((u) => u.pathname.includes("/looks/") && u.pathname.includes("f_front_navy_coat"), (r) => r.abort("connectionreset"));
  await s.step("failed look photo download keeps /catalog usable", async () => {
    await page.goto(`${base}/catalog?g=f&top=anorak.navy.S-M&coat=halat.white.XS`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    assert(!(await page.getByText("Что-то пошло не так").count()), "whole page replaced by the error boundary after one look photo failed to download");
    await waitAttr(wearBtn(page, "anorak"), "aria-pressed", "true");
    await waitAttr(stage(page), "data-frame", "f_front_navy_coat");
    // the page still reacts: another colour shows its own photo
    await pick(page, "anorak", "розовый");
    await waitFrame(page, "f_front_pink_coat");
  }, { shot: true });
  await ctx.close();
}
/** run.mjs imports the old name of the resilience check. */
export const runGlbFailure = runPhotoFailure;
