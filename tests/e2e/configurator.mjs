// Critical path: configurator (model photo from layers) -> share link -> add look -> cart -> checkout.
import { readFileSync } from "node:fs";
import { acceptCookies, assert, canvasShot, imageDiff, newContext, norm, scenario, waitScene, waitToast, watchPage } from "./lib.mjs";

const card = (page, slug) => page.locator(`article[data-card="${slug}"]:visible`);
const wearBtn = (page, slug) => card(page, slug).locator("button[aria-pressed]");
const radio = (scope, name) => scope.getByRole("radio", { name, exact: true });
const totalBlock = (page) => page.locator("div.bg-accent:visible").filter({ hasText: "Добавить весь образ в корзину" });

async function ensureWorn(page, slug) {
  const b = wearBtn(page, slug);
  if ((await b.getAttribute("aria-pressed")) !== "true") await b.click();
  await waitAttr(b, "aria-pressed", "true");
}
async function waitAttr(loc, attr, value, timeout = 5000) {
  const t0 = Date.now();
  let cur;
  while (Date.now() - t0 < timeout) {
    cur = await loc.getAttribute(attr);
    if (cur === value) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${attr} expected "${value}", got "${cur}"`);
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
  throw new Error(`URL ${page.url()} does not match ${re}`);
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

/** Первый образ с 360° (tools/spin/build.py) как query, или null, если видео поворота ещё нет. */
function spinQuery() {
  let index = {};
  try { index = JSON.parse(readFileSync(new URL("../../public/looks/spin/index.json", import.meta.url), "utf8")); } catch { /* нет файла */ }
  const key = Object.keys(index)[0];
  if (!key) return null;
  const [top, bottom, coat] = key.split(".");
  const sku = (id) => { const [slug, c] = id.split("_"); return `${slug}.${c === "green" ? "darkgreen" : c}`; };
  return [top !== "none" && `top=${sku(top)}`, bottom !== "none" && `bottom=${sku(bottom)}`, coat && "coat=halat.white"].filter(Boolean).join("&");
}

/** Outfit built by the scenario; also what the share URL must restore. Только вещи, у которых есть фото-слои. */
const OUTFIT = [
  { slug: "tshirt", color: "белый", size: "M", q: "top=tshirt.white.M" },
  { slug: "joggers", color: "тёмно-синий", size: "L", q: "bottom=joggers.navy.L" },
  { slug: "halat", color: "белый", size: "M", q: "coat=halat.white.M" },
];

async function verifyOutfit(page) {
  for (const o of OUTFIT) {
    await waitAttr(wearBtn(page, o.slug), "aria-pressed", "true");
    await waitAttr(radio(card(page, o.slug), o.color), "aria-checked", "true");
    if (o.size) await waitAttr(radio(card(page, o.slug), o.size), "aria-checked", "true");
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
  let before;

  await step("open /catalog and accept cookies", async () => {
    // примерочная: фото модели из слоёв, вещи и цвета меняют слои
    const r = await page.goto(`${base}/catalog?g=f&top=anorak.pink&bottom=joggers.pink`, { waitUntil: "domcontentloaded" });
    assert(r.status() === 200, `status ${r.status()}`);
    await acceptCookies(page);
  }, { fatal: true });

  await step("model photo renders (non-blank pixels)", async () => {
    before = await waitScene(page, browser);
    const st = await canvasShot(page, browser);
    assert(st.nonBlank > 0.03, `model looks blank: ${(st.nonBlank * 100).toFixed(2)}% non-background pixels`);
  }, { fatal: true, shot: true });

  await step("change top colour (model recoloured)", async () => {
    await pick(page, "anorak", "тёмно-синий");
    const after = await waitScene(page, browser);
    const d = await imageDiff(browser, before, after);
    assert(d > 0.5, `canvas did not change after colour switch (diff ${d.toFixed(2)})`);
    await waitUrl(page, /top=anorak\.navy/);
    before = after;
  });

  await step("wear top (t-shirt replaces anorak)", async () => {
    await wearBtn(page, "tshirt").click();
    await waitAttr(wearBtn(page, "tshirt"), "aria-pressed", "true");
    await waitAttr(wearBtn(page, "anorak"), "aria-pressed", "false");
    const rows = await totalRows(page);
    assert(rows.some((r) => r.includes("Футболка")) && !rows.some((r) => r.includes("Медицинский верх")), `ИТОГО: ${rows.join(" | ")}`);
    const after = await waitScene(page, browser);
    assert((await imageDiff(browser, before, after)) > 0.5, "canvas did not change after wearing t-shirt");
    await pick(page, "tshirt", "M");
    await waitUrl(page, /top=tshirt\.white\.M/);
  });

  await step("wear trousers, colour + size", async () => {
    await ensureWorn(page, "joggers");
    await pick(page, "joggers", "тёмно-синий");
    await pick(page, "joggers", "L");
    await waitUrl(page, /bottom=joggers\.navy\.L/);
    before = await waitScene(page, browser);
  });

  await step("wear coat + size (coat drawn over the top)", async () => {
    await ensureWorn(page, "halat");
    await pick(page, "halat", "M");
    await waitUrl(page, /coat=halat\.white\.M/);
    const after = await waitScene(page, browser);
    assert((await imageDiff(browser, before, after)) > 0.5, "canvas did not change after wearing coat");
  }, { shot: true });

  await step("fast switching settles on one whole frame", async () => {
    // быстрые клики без ожидания: в итоге один кадр (база + вещи), совпадающий с образом, без «застрявших» слоёв
    for (const c of ["пудровый", "изумрудный", "синий", "тёмно-синий"]) await radio(card(page, "joggers"), c).first().click().catch(() => {});
    await wearBtn(page, "halat").click();
    await wearBtn(page, "halat").click();
    await waitAttr(wearBtn(page, "halat"), "aria-pressed", "true");
    const t0 = Date.now();
    let st;
    while (Date.now() - t0 < 6000) {
      st = await page.evaluate(() => {
        const c = document.querySelector("[data-look-canvas]");
        const comps = [...c.querySelectorAll("[data-comp]")];
        const want = ["bottom", "top", "coat"].map((k) => c.dataset[k]).filter(Boolean);
        return { busy: c.hasAttribute("data-busy"), n: comps.length, key: comps.at(-1)?.dataset.comp ?? "", want, clean: c.dataset.clean, op: comps.at(-1) ? getComputedStyle(comps.at(-1)).opacity : "" };
      });
      if (!st.busy && st.n === 1 && st.op === "1") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert(st.n === 1 && !st.busy && st.op === "1", `frame did not settle: ${JSON.stringify(st)}`);
    if (st.clean) assert(st.key === st.clean, `frame ${st.key} != clean photo ${st.clean}`);
    else {
      const parts = st.key.split("|");
      assert(parts.length === st.want.length + 1 && st.want.every((w, i) => parts[i + 1] === w), `frame ${st.key} != look ${st.want.join(",")}`);
    }
    await waitUrl(page, /bottom=joggers\.navy\.L/);
  });

  await step("items without photo layers are «Скоро»", async () => {
    for (const slug of ["sabo", "cap", "lanyard"]) {
      const b = card(page, slug).locator("button[data-soon]");
      assert(await b.isDisabled(), `${slug}: «Скоро» button is not disabled`);
    }
  });

  await step("ИТОГО lists the outfit and sums prices (5 200 ₽)", async () => {
    await verifyOutfit(page);
    const txt = norm(await totalBlock(page).innerText());
    assert(/Итого\s*5 200 ₽/i.test(txt), `ИТОГО header: ${txt.slice(0, 80)}`);
  });

  const genderBtn = (g) => page.locator(`button[aria-label="${g === "m" ? "Мужская модель" : "Женская модель"}"]:visible`);
  await step("switch Ж -> М keeps the outfit", async () => {
    await genderBtn("m").click();
    await waitAttr(genderBtn("m"), "aria-pressed", "true");
    await waitUrl(page, /g=m/);
    await verifyOutfit(page);
    const st = await waitScene(page, browser).then(() => canvasShot(page, browser));
    assert(st.nonBlank > 0.03, `canvas blank after gender switch (${(st.nonBlank * 100).toFixed(2)}%)`);
    await page.locator("[data-look-soon]:visible").filter({ hasText: /мужск/i }).waitFor({ timeout: 5000 });
    before = st.buf;
  }, { shot: true });

  if (gender === "f") {
    await step("switch М -> Ж keeps the outfit", async () => {
      await genderBtn("f").click();
      await waitAttr(genderBtn("f"), "aria-pressed", "true");
      await waitUrl(page, /g=f/);
      await verifyOutfit(page);
      before = await waitScene(page, browser);
    });
  }

  await step("zoom + changes the view", async () => {
    await page.locator('button[aria-label="Приблизить"]:visible').click();
    const after = await waitScene(page, browser);
    const d = await imageDiff(browser, before, after);
    assert(d > 0.5, `no visible zoom (diff ${d.toFixed(2)})`);
    before = after;
  });

  await step("zoom − changes the view", async () => {
    await page.locator('button[aria-label="Отдалить"]:visible').click();
    await page.locator('button[aria-label="Отдалить"]:visible').click();
    const after = await waitScene(page, browser);
    const d = await imageDiff(browser, before, after);
    assert(d > 0.5, `no visible zoom out (diff ${d.toFixed(2)})`);
    before = after;
  });

  await step("zoomed photo pans by drag", async () => {
    await page.locator('button[aria-label="Приблизить"]:visible').click();
    before = await waitScene(page, browser);
    const box = await page.locator("[data-look-canvas]:visible").first().boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(cx + i * 12, cy + i * 10, { steps: 2 });
    await page.mouse.up();
    const after = await waitScene(page, browser);
    const d = await imageDiff(browser, before, after);
    assert(d > 0.5, `no visible pan (diff ${d.toFixed(2)})`);
    await page.locator('button[aria-label="Отдалить"]:visible').click();
  }, { shot: true });

  await step("360°: drag turns the model, «360°» plays a turn", async () => {
    const q = spinQuery();
    if (!q) throw Object.assign(new Error("видео поворота ещё нет (public/looks/spin/index.json пуст)"), { skip: true });
    const p2 = await ctx.newPage();
    try {
      await p2.addInitScript(() => { try { sessionStorage.setItem("medform:spin-intro", "1"); } catch { /* */ } });
      await p2.goto(`${base}/catalog?g=f&${q}`, { waitUntil: "domcontentloaded" });
      const stage = p2.locator("[data-look-canvas]:visible").first();
      await p2.locator("[data-spin-play]:visible").waitFor({ timeout: 10000 });
      assert((await stage.getAttribute("data-frame")) === "0", "starts not from the front");
      await stage.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const box = await stage.boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await p2.mouse.move(cx, cy);
      await p2.mouse.down();
      for (let i = 1; i <= 10; i++) await p2.mouse.move(cx - i * 14, cy, { steps: 2 });
      await p2.mouse.up();
      await p2.waitForFunction(() => {
        const el = document.querySelector("[data-look-canvas]");
        const c = document.querySelector("[data-spin-frame]");
        return el && el.getAttribute("data-frame") !== "0" && c && getComputedStyle(c).visibility !== "hidden";
      }, null, { timeout: 15000 });
      // холст поворота нарисован: в середине кадра модель (непрозрачные пиксели)
      const ok = await p2.locator("[data-spin-frame]").evaluate((c) => {
        const d = c.getContext("2d").getImageData(c.width / 2 - 20, c.height / 2 - 20, 40, 40).data;
        let a = 0; for (let i = 3; i < d.length; i += 4) a += d[i];
        return a / (d.length / 4) > 200;
      });
      assert(ok, "360° frame not drawn");
      const btn = p2.locator("[data-spin-play]:visible");
      await btn.evaluate((el) => el.scrollIntoView({ block: "center" })); // не под закреплённой шапкой
      await btn.click();
      await p2.waitForTimeout(3200);
      assert((await stage.getAttribute("data-frame")) !== null, "no frame after play");
    } finally {
      await p2.close();
    }
  }, { shot: false });

  await step("360°: on first visit the model makes one turn by itself", async () => {
    const q = spinQuery();
    if (!q) throw Object.assign(new Error("видео поворота ещё нет"), { skip: true });
    const p2 = await ctx.newPage();
    try {
      await p2.addInitScript(() => { try { sessionStorage.removeItem("medform:spin-intro"); } catch { /* */ } });
      await p2.emulateMedia({ reducedMotion: "no-preference" }); // в остальных тестах анимации выключены
      await p2.goto(`${base}/catalog?g=f&${q}`, { waitUntil: "domcontentloaded" });
      await p2.waitForFunction(() => [...document.querySelectorAll("[data-look-canvas]")].some((el) => el.getAttribute("data-frame") !== "0"), null, { timeout: 20000 });
    } finally {
      await p2.close();
    }
  }, { shot: false });

  await step("360°: look without a turn has a dimmed «360°» that explains «скоро»", async () => {
    if (!spinQuery()) throw Object.assign(new Error("видео поворота ещё нет"), { skip: true });
    await page.waitForTimeout(500); // URL текущего образа (футболка + халат: поворота нет)
    const p2 = await ctx.newPage();
    try {
      await p2.addInitScript(() => { try { sessionStorage.setItem("medform:spin-intro", "1"); } catch { /* */ } });
      const u = new URL(page.url());
      u.searchParams.set("g", "f"); // у мужской модели вместо кнопки плашка «скоро»
      await p2.goto(u.toString(), { waitUntil: "networkidle" });
      const none = p2.locator("[data-spin-none]:visible");
      await none.waitFor({ timeout: 10000 });
      assert((await p2.locator("[data-spin-play]:visible").count()) === 0, "play button on a look without a turn");
      await none.click();
      await p2.locator("[data-look-canvas]:visible [role=status]").filter({ hasText: /скоро/i }).waitFor({ timeout: 3000 });
    } finally {
      await p2.close();
    }
  }, { shot: false });

  let shareUrl = "";
  await step("share URL encodes the outfit", async () => {
    await page.waitForTimeout(500); // replaceState debounce 300 ms
    shareUrl = page.url();
    const q = decodeURIComponent(new URL(shareUrl).search);
    const missing = [`g=${gender}`, ...OUTFIT.map((o) => o.q)].filter((p) => !q.includes(p));
    assert(!missing.length, `URL ${q} lacks ${missing.join(", ")}`);
  });

  await step("share URL round-trip (fresh tab restores outfit)", async () => {
    assert(shareUrl, "no share URL");
    const p2 = await ctx.newPage();
    const log2 = watchPage(p2, base);
    log2.allow = log.allow;
    try {
      await p2.goto(shareUrl, { waitUntil: "domcontentloaded" });
      await verifyOutfit(p2);
      const g = p2.locator(`button[aria-label="${gender === "m" ? "Мужская модель" : "Женская модель"}"]:visible`);
      await waitAttr(g, "aria-pressed", "true");
      await waitScene(p2, browser);
      const st = await canvasShot(p2, browser);
      assert(st.nonBlank > 0.03, "canvas blank on restored look");
      const errs = log2.take();
      assert(!errs.length, `console errors on restored page: ${errs.join(" || ")}`);
    } finally {
      await p2.close();
    }
  });

  await step("«Снять всё» empties the look, model stays", async () => {
    await page.locator("button:visible", { hasText: "Снять всё" }).click();
    await totalBlock(page).getByText("Наденьте вещи из списка").waitFor({ timeout: 3000 });
    for (const o of OUTFIT) await waitAttr(wearBtn(page, o.slug), "aria-pressed", "false");
    const g = page.locator(`button[aria-label="${gender === "m" ? "Мужская модель" : "Женская модель"}"]:visible`);
    await waitAttr(g, "aria-pressed", "true");
    const st = await waitScene(page, browser).then(() => canvasShot(page, browser));
    assert(st.nonBlank > 0.01, "model vanished after «Снять всё»");
  }, { shot: true });

  await step("reload after «Снять всё» keeps the empty look", async () => {
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const rows = await totalRows(page);
    assert(rows.length === 0, `after reload ИТОГО shows ${rows.length} items (${rows.join(" | ")}); URL ${decodeURIComponent(page.url())}`);
  });

  /* ---- add whole look with a missing size ---- */
  await step("«Добавить весь образ» with missing size: error on card", async () => {
    await page.goto(`${base}/catalog?g=f&top=anorak.navy.M&bottom=joggers.navy`, { waitUntil: "domcontentloaded" });
    await waitAttr(wearBtn(page, "joggers"), "aria-pressed", "true");
    await totalBlock(page).getByRole("button", { name: "Добавить весь образ в корзину" }).click();
    await waitToast(page, /Выберите\sразмер\sу\sотмеченных\sвещей/);
    const c = card(page, "joggers");
    await c.getByRole("alert").filter({ hasText: "Выберите размер" }).waitFor({ timeout: 3000 });
    await page.waitForTimeout(800); // smooth scroll
    assert(await inViewport(page, c), "flagged card was not scrolled into view");
    assert(!(await card(page, "anorak").getByRole("alert").count()), "card with a size is flagged too");
    assert((await cartItems(page)).length === 0, "items were added despite a missing size");
  }, { shot: true });

  await step("missing size: keyboard focus moves to the size group", async () => {
    const inside = await card(page, "joggers").evaluate((el) => el.contains(document.activeElement));
    const active = await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.slice(0, 30)}`);
    assert(inside, `focus stays on «${norm(active)}», spec 2.5 requires focus on the size group of the flagged card`);
  });

  await step("fix size, add whole look", async () => {
    await pick(page, "joggers", "L");
    assert(!(await card(page, "joggers").getByRole("alert").count()), "error stays after choosing size");
    await totalBlock(page).getByRole("button", { name: "Добавить весь образ в корзину" }).click();
    await waitToast(page, /Образ\sдобавлен\sв\sкорзину/);
    const items = await cartItems(page);
    const keys = items.map((i) => `${i.slug}.${i.color}.${i.size}`).sort();
    assert(JSON.stringify(keys) === JSON.stringify(["anorak.navy.M", "joggers.navy.L"]), `cart: ${keys.join(", ")}`);
  });

  await step("header cart counter shows 2", async () => {
    const btn = page.locator("a[data-cart-button]:visible");
    await page.waitForFunction(() => {
      const a = [...document.querySelectorAll("a[data-cart-button]")].find((x) => x.offsetParent !== null);
      return a && /2/.test(a.textContent + (a.getAttribute("aria-label") ?? ""));
    }, null, { timeout: 3000 });
    await btn.click();
    await page.waitForURL(/\/cart$/, { timeout: 20000 });
  }, { fatal: true });

  /* ---- cart ---- */
  const line = (title) => page.locator("main li").filter({ has: page.locator("h3", { hasText: title }) });
  await step("cart shows 2 lines with product images", async () => {
    await page.locator("main li h3").first().waitFor({ timeout: 10000 });
    assert((await page.locator("main ul > li").count()) === 2, `lines: ${await page.locator("main ul > li").count()}`);
    for (const img of await page.locator("main li img").all()) {
      await img.scrollIntoViewIfNeeded();
      await page.waitForFunction((el) => el.complete, await img.elementHandle(), { timeout: 5000 });
      const ok = await img.evaluate((el) => el.naturalWidth > 0);
      assert(ok, `image not loaded: ${await img.getAttribute("src")}`);
    }
  }, { shot: true });

  await step("cart: change colour", async () => {
    const l = line("Медицинский верх");
    await radio(l, "пудровый").click();
    await page.waitForTimeout(200);
    const it = (await cartItems(page)).find((i) => i.slug === "anorak");
    assert(it?.color === "pink", `anorak colour ${it?.color}`);
    await waitAttr(radio(line("Медицинский верх"), "пудровый"), "aria-checked", "true");
  });

  await step("cart: change size", async () => {
    await radio(line("Медицинский верх"), "L").click();
    await page.waitForTimeout(200);
    const it = (await cartItems(page)).find((i) => i.slug === "anorak");
    assert(it?.size === "L", `anorak size ${it?.size}`);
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
      // anorak 3200×2 + joggers 3000 = 9 400 ₽
      await page.waitForFunction(() => /9\s?400\s?₽/.test(document.querySelector("aside")?.textContent?.replace(/[  ]/g, " ") ?? ""), null, { timeout: 10000 });
      const link = page.locator('a[href="/checkout"]:visible');
      await waitAttr(link, "aria-disabled", "false");
    } else {
      await page.getByRole("alert").filter({ hasText: "Не удалось обновить цены" }).waitFor({ timeout: 10000 });
      await waitAttr(page.locator('a[href="/checkout"]:visible'), "aria-disabled", "true");
    }
  }, { shot: true });

  await step("cart survives reload", async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("main li h3").first().waitFor({ timeout: 10000 });
    assert((await page.locator("main ul > li").count()) === 2, "lines lost after reload");
  });

  /* ---- checkout ---- */
  await step("open checkout", async () => {
    if (db === "ok") await page.locator('a[href="/checkout"]:visible').click();
    else await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/checkout$/, { timeout: 10000 });
    await page.locator("#name").waitFor({ timeout: 10000 });
  }, { fatal: true });

  const submit = () => page.locator('button[type="submit"]:visible').click();
  await step("checkout: empty submit shows field errors and focuses first", async () => {
    for (const id of ["name", "phone", "email", "city", "address"]) await page.locator(`#${id}`).fill("");
    await submit();
    const expected = ["Введите имя", "Введите телефон, например +7 900 000-00-00", "Проверьте email, например name@mail.ru", "Укажите город", "Укажите адрес или пункт выдачи", "Нужно согласие на обработку персональных данных"];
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

  await step("checkout: valid data clears errors", async () => {
    await page.locator("#phone").fill("+7 900 000-00-00");
    await page.locator("#email").fill("qa@example.com");
    await page.locator("#address").fill("ул. Тестовая, д. 1");
    await page.locator("#consentPd").check();
    await page.locator("#address").blur();
    await page.waitForTimeout(200);
    const left = await page.locator("main p.text-red-700, main [role=alert]").allInnerTexts();
    assert(!left.length, `errors still shown: ${left.join(" | ")}`);
  });

  await step("checkout: submit", async () => {
    if (readonly) throw Object.assign(new Error("read-only target"), { skip: true });
    allowed.push(/\/api\/orders/);
    await submit();
    if (db === "ok") {
      await page.waitForURL(/\/order\//, { timeout: 15000 });
      await page.getByText(/MF-\d{5}/).first().waitFor({ timeout: 5000 });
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
  }, { always: true });

  results.warnings ??= [];
  results.warnings.push(...log.warnings.map((w) => `${vp} configurator: ${w}`));
  await ctx.close();
}

/** A single failed model download (flaky mobile network) must not take the page down. */
export async function runGlbFailure({ browser, base, vpDef, results }) {
  const vp = vpDef.label;
  const ctx = await newContext(browser, vpDef);
  await ctx.addInitScript(() => { try { localStorage.setItem("medform-consent", JSON.stringify({ analytics: false, at: "2026-11-23T00:00:00Z" })); } catch { /* ignore */ } });
  const page = await ctx.newPage();
  const s = scenario(results, { vp, group: "resilience", page });
  await page.route((u) => u.pathname.endsWith("/head_cap_f.glb"), (r) => r.abort("connectionreset"));
  await s.step("failed GLB download keeps /catalog usable", async () => {
    await page.goto(`${base}/catalog?g=f&top=anorak.navy.M&head=cap.navy`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(8000);
    assert(!(await page.getByText("Что-то пошло не так").count()), "whole page replaced by the error boundary («500 Что-то пошло не так») after one model failed to download");
    await waitAttr(wearBtn(page, "anorak"), "aria-pressed", "true");
  }, { shot: true });
  await ctx.close();
}
