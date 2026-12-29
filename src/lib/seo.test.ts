import { describe, expect, it } from "vitest";
import { PRODUCTS } from "@/catalog/data";
import { productFaq } from "@/content/faq";
import { llmsFullTxt, llmsTxt } from "@/content/llms";
import { productInfo } from "@/content/product-facts";
import { openingHoursLd, productLd } from "./seo";

describe("openingHoursLd", () => {
  it("переводит часы из админки в формат schema.org", () => {
    expect(openingHoursLd("Пн-пт, 10:00-19:00 мск")).toBe("Mo-Fr 10:00-19:00");
    expect(openingHoursLd("пн–сб 9.00–18.00")).toBe("Mo-Sa 09:00-18:00");
  });
  it("не выдумывает часы, если строку не разобрать", () => {
    expect(openingHoursLd("по договорённости")).toBeUndefined();
  });
});

describe("productLd", () => {
  const base = { slug: "x", title: "X", description: "d", colors: ["белый"], images: ["/products/x.webp"] };
  it("без цены нет offers", () => {
    expect(productLd({ ...base, priceRub: null })).not.toHaveProperty("offers");
  });
  it("с ценой offer в рублях и абсолютные адреса картинок", () => {
    const ld = productLd({ ...base, priceRub: 3200 }) as { offers: { price: string; priceCurrency: string }; image: string[] };
    expect(ld.offers.price).toBe("3200.00");
    expect(ld.offers.priceCurrency).toBe("RUB");
    expect(ld.image[0]).toMatch(/^https?:\/\/.+\/products\/x\.webp$/);
  });
});

describe("факты о товарах для FAQ и llms.txt", () => {
  it("у каждого товара есть вопросы о составе, цене, уходе, доставке, оплате и возврате", () => {
    for (const p of PRODUCTS) {
      const info = productInfo(p);
      const faq = productFaq({ title: p.title, category: p.category, priceRub: p.priceRub, sizes: info.sizes, hasSizes: p.sizes.length > 0, composition: info.composition, care: info.care });
      const qs = faq.map((f) => f.q).join(" | ");
      for (const re of [/Из чего/, /Сколько стоит/, /ухаживать/, /доставляется/, /оплатить/, /вернуть/]) expect(qs, `${p.slug}: ${re}`).toMatch(re);
      for (const f of faq) expect(f.a, `${p.slug}: ${f.q}`).not.toMatch(/\[уточняется\]|undefined|null|—/);
    }
  });
  it("неизвестное остаётся «уточняется», а не придумывается", () => {
    const mug = PRODUCTS.find((p) => p.slug === "mug")!;
    const info = productInfo(mug);
    expect(info.care).toBeNull();
    expect(info.composition).toBe("Нержавеющая сталь, пищевой пластик");
    const anorak = productInfo(PRODUCTS.find((p) => p.slug === "anorak")!);
    expect(anorak.composition).toBeNull();
  });
  it("состав и уход из админки важнее таблицы", () => {
    const anorak = { ...PRODUCTS.find((p) => p.slug === "anorak")!, composition: "Хлопок 65%, полиэстер 35%" };
    expect(productInfo(anorak).composition).toBe("Хлопок 65%, полиэстер 35%");
  });
  it("llms.txt перечисляет все товары, без снятых цветов и длинных тире", () => {
    const txt = llmsTxt() + llmsFullTxt();
    for (const p of PRODUCTS) expect(txt).toContain(`/product/${p.slug}`);
    expect(txt).not.toMatch(/тёмно-зелёный|—/);
  });
});
