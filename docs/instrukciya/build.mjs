#!/usr/bin/env node
// Снимки админки на вымышленных данных и PDF инструкции из docs/INSTRUKCIYA.md.
//   node docs/instrukciya/build.mjs --base=http://localhost:3310 --email=owner@example.com   снимки + PDF
//   node docs/instrukciya/build.mjs --pdf                                                    только PDF
// Снимки только с локальной сборки на пустой тестовой базе: скрипт сам создаёт вымышленные заказы.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); } catch { pw = require("/opt/node22/lib/node_modules/playwright"); }
const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const base = opt("base", "http://localhost:3310");
const browser = await pw.chromium.launch();

if (!args.includes("--pdf")) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) { console.error("Снимки только с локальной сборки"); process.exit(2); }
  const post = async (url, body, n) => { const r = await fetch(base + url, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": `10.9.0.${n}` }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${url} ${r.status} ${await r.text()}`); return r.json(); };
  const item = (slug, color, size, qty) => ({ slug, color, size, qty });
  const people = [
    ["Анна Примерова", "+7 900 000-00-01", "anna@example.com", "Тверь", [item("anorak", "navy", "S-M", 2), item("joggers", "navy", "S-M", 2)]],
    ["Иван Образцов", "+7 900 000-00-02", "ivan@example.com", "Казань", [item("tshirt", "white", null, 3)]],
    ["Мария Тестова", "+7 900 000-00-03", "maria@example.com", "Пермь", [item("sabo", "white", "38", 1), item("anorak", "pink", "L-XL", 1)]],
  ];
  const orders = [];
  for (const [i, [name, phone, email, city, items]] of people.entries()) orders.push(await post("/api/orders", { name, phone, email, city, deliveryMethod: "manual", address: "ул. Примерная, 1", items, consentPd: true }, i + 1));
  await post("/api/leads", { kind: "question", name: "Ольга Вымышленная", contact: "olga@example.com", message: "Сколько стоит: Халат медицинский, белый, S-M?", consentPd: true }, 11);
  await post("/api/leads", { kind: "team", organisation: "Клиника «Пример»", name: "Пётр Условный", phone: "+7 900 000-00-04", email: "", quantity: 25, colors: [], comment: "Нужны размеры S-M и L-XL", consentPd: true }, 12);

  const ctx = await browser.newContext({ viewport: { width: 1180, height: 760 }, deviceScaleFactor: 1.5, locale: "ru-RU", timezoneId: "Europe/Moscow" });
  const p = await ctx.newPage();
  const go = async (u) => { await p.goto(base + u, { waitUntil: "load" }); await p.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {}); };
  const shot = (name, clip) => p.screenshot({ path: path.join(dir, `${name}.png`), clip: { x: 0, y: 0, width: 1180, ...clip } });
  await go("/admin/login");
  await p.getByLabel("Email").fill(opt("email", "owner@example.com"));
  await p.getByRole("button", { name: "Получить код" }).click();
  await p.getByLabel("Код из письма").fill(await p.locator("[data-dev-code]").getAttribute("data-dev-code"));
  await p.getByRole("button", { name: "Войти" }).click();
  await p.waitForURL((u) => !u.pathname.includes("/login"));
  await go(`/admin/orders?q=${orders[0].number}`); await p.locator("[data-order]").first().click(); await p.waitForURL(/orders\/\d+/);
  const df = p.getByTestId("delivery-form");
  await df.locator("[name=delivery]").fill("450"); await df.locator("[name=tracking]").fill("ПРИМЕР 12345"); await df.getByRole("button", { name: "Сохранить" }).click(); await df.locator("[data-saved]").waitFor();
  const sf = p.getByTestId("status-form"); await sf.locator("select").selectOption("confirmed"); await sf.getByRole("button").click(); await p.waitForTimeout(1200);
  await p.evaluate(() => scrollTo(0, 0)); await shot("order", { height: 720 });
  await go("/admin/orders"); await shot("orders", { height: 520 });
  await go("/admin/leads"); await shot("leads", { height: 560 });
  await go("/admin/content?page=catalog"); await shot("texts", { height: 560 });
  await go("/admin/catalog"); await p.locator('[data-product="joggers"]').click(); await p.waitForURL(/catalog\/\d+/);
  const li = p.locator("[data-variant]").first(); await li.evaluate((el) => { const d = el.closest("details"); if (d) d.open = true; });
  await li.evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 130)); await p.waitForTimeout(400); await shot("variants", { height: 520 });
  await ctx.close();
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>").replace(/(https:\/\/[^\s,]+[^\s,.])/g, '<a href="$1">$1</a>');
let html = "", list = "", table = false;
const close = () => { if (list) { html += `</${list}>`; list = ""; } if (table) { html += "</table>"; table = false; } };
for (const l of readFileSync(path.join(dir, "../INSTRUKCIYA.md"), "utf8").split("\n")) {
  let m;
  if ((m = l.match(/^(#{1,2}) (.+)/))) { close(); html += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
  else if ((m = l.match(/^!\[(.*)\]\((.+)\)/))) { close(); html += `<figure><img src="${pathToFileURL(path.join(dir, "..", m[2]))}"><figcaption>${inline(m[1])}</figcaption></figure>`; }
  else if ((m = l.match(/^- (.+)/))) { if (list !== "ul") { close(); html += "<ul>"; list = "ul"; } html += `<li>${inline(m[1])}</li>`; }
  else if ((m = l.match(/^(\d+)\. (.+)/))) { if (list !== "ol") { close(); html += `<ol start="${m[1]}">`; list = "ol"; } html += `<li>${inline(m[2])}</li>`; }
  else if (/^\|[-| ]+\|$/.test(l)) continue;
  else if (l.startsWith("|")) { const tag = table ? "td" : "th"; if (!table) { close(); html += "<table>"; table = true; } html += `<tr>${l.slice(1, -1).split("|").map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join("")}</tr>`; }
  else if (l.trim()) { close(); html += `<p>${inline(l)}</p>`; }
}
close();
const css = `@page{size:A4;margin:13mm 15mm 14mm}*{box-sizing:border-box}body{font:9.6pt/1.42 -apple-system,"Helvetica Neue",Arial,sans-serif;color:#111;margin:0}
h1{font-size:19pt;line-height:1.15;margin:0 0 6pt}h2{font-size:12.5pt;margin:12pt 0 4pt;color:#0646b0;break-after:avoid}p{margin:3pt 0}ul,ol{margin:3pt 0;padding-left:15pt}li{margin:1.6pt 0}
figure{margin:6pt 0;break-inside:avoid}img{display:block;width:74%;border:.6pt solid #cfd3da;border-radius:5pt}figcaption{font-size:8pt;color:#666;margin-top:2pt}
table{border-collapse:collapse;width:100%;break-inside:avoid;margin:4pt 0}th,td{text-align:left;border-bottom:.6pt solid #d9dce2;padding:3pt 6pt 3pt 0;vertical-align:top}code{font:8.8pt ui-monospace,Menlo,monospace;background:#f1f3f6;padding:0 3pt;border-radius:3pt}a{color:#0646b0;text-decoration:none}`;
const page = await browser.newPage();
const { writeFileSync, rmSync } = await import("node:fs");
const tmp = path.join(dir, ".print.html");
writeFileSync(tmp, `<!doctype html><html lang="ru"><meta charset="utf-8"><title>MEDFORM: что готово и как пользоваться</title><style>${css}</style><body>${html}</body></html>`);
await page.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
await page.pdf({ path: path.join(dir, "../INSTRUKCIYA.pdf"), preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="font-size:7pt;color:#888;width:100%;text-align:right;padding-right:15mm"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
rmSync(tmp);
await browser.close();
console.log("docs/INSTRUKCIYA.pdf");
