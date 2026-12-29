import { describe, expect, it } from "vitest";
import { PRODUCTS } from "./data";
import { productSpecs } from "./details";
import { parseSizeRows, parseSpecs, priceFor, sizeRange, sizesFor, slugify, sortSizes, specsText, type VariantInfo } from "./variants";
import { productInfo } from "@/content/product-facts";
import { productFaq } from "@/content/faq";
import { getField } from "@/content/registry";

const v = (color: string, size: string, priceRub: number | null, available = true, max?: number): VariantInfo => ({ color, size, priceRub, available, max });
const p = { priceRub: 3000, sizes: ["S-M", "L-XL"], variants: [v("navy", "L-XL", 3500), v("navy", "S-M", 3000), v("pink", "S-M", 3000, false), v("pink", "L-XL", 3000, true, 2)] };

describe("варианты на витрине", () => {
  it("размер, которого нет в цвете, недоступен", () => {
    expect(sizesFor(p, "pink")).toEqual([{ size: "S-M", ok: false }, { size: "L-XL", ok: true }]);
    expect(sizesFor(p, "navy").every((s) => s.ok)).toBe(true);
  });
  it("без вариантов (статический каталог) доступны все размеры", () => {
    expect(sizesFor({ sizes: ["36", "37"] }, "white")).toEqual([{ size: "36", ok: true }, { size: "37", ok: true }]);
  });
  it("цена: «от», пока размер не выбран, и точная после выбора", () => {
    expect(priceFor(p, "navy", null)).toMatchObject({ rub: 3000, from: true, state: "ok" });
    expect(priceFor(p, "navy", "L-XL")).toMatchObject({ rub: 3500, from: false, state: "ok" });
  });
  it("закончилось, нет цены и предел по остатку различаются", () => {
    expect(priceFor(p, "pink", "S-M").state).toBe("soldout");
    expect(priceFor(p, "pink", "L-XL").max).toBe(2);
    expect(priceFor({ priceRub: null, soldOut: true }, "navy", null).state).toBe("soldout");
    expect(priceFor({ priceRub: null }, "navy", null).state).toBe("pending");
    expect(priceFor({ priceRub: 1, variants: [v("navy", "", null)] }, "navy", null).state).toBe("pending");
  });
  it("размеры по порядку и диапазоном", () => {
    expect(sortSizes(["L-XL", "XS", "S-M"])).toEqual(["XS", "S-M", "L-XL"]);
    expect(sortSizes(["40", "9", "38"])).toEqual(["9", "38", "40"]);
    expect(sizeRange(["36", "37", "38"])).toBe("36–38");
    expect(sizeRange(["36", "38", "39"])).toBe("36, 38, 39");
    expect(sizeRange(["S-M", "L-XL"])).toBe("S-M, L-XL");
  });
});

describe("поля админки", () => {
  it("характеристики: разбор и обратно, порядок сохраняется", () => {
    const s = parseSpecs("Рукав: короткий\nбез двоеточия\n: пусто\nСостав:  хлопок: 60%\n");
    expect(s).toEqual([["Рукав", "короткий"], ["Состав", "хлопок: 60%"]]);
    expect(parseSpecs(specsText(s))).toEqual(s);
  });
  it("характеристики из админки важнее таблицы заказчика, «Размеры» идут из вариантов", () => {
    const sabo = PRODUCTS.find((x) => x.slug === "sabo")!;
    expect(productSpecs({ ...sabo, sizes: ["36", "37", "38"] })).toContainEqual(["Размеры", "36–38"]);
    expect(productSpecs({ ...sabo, specs: [["Материал", "ЭВА"]] })).toEqual([["Материал", "ЭВА"]]);
  });
  it("размеры в «О товаре» следуют за каталогом", () => {
    const anorak = PRODUCTS.find((x) => x.slug === "anorak")!;
    expect(productInfo({ ...anorak, sizes: ["XS", "S-M"] }).sizes).toBe("XS, S-M");
  });
  it("таблица размеров из текста; стандартная читается", () => {
    expect(parseSizeRows("S | 80 | 90\n\nмусор\nM|90|100")).toEqual([["S", "80", "90"], ["M", "90", "100"]]);
    expect(parseSizeRows(getField("catalog.sizeChart.rows")).map((r) => r[0])).toEqual(["XS", "S-M", "L-XL"]);
  });
  it("адрес страницы из названия", () => {
    expect(slugify("Халат женский «Щит» №2")).toBe("halat-zhenskij-shchit-2");
    expect(slugify("!!!")).toBe("");
  });
});

describe("вопросы в карточке", () => {
  const base = { title: "Халат", category: "coat", sizes: "XS", hasSizes: true, composition: null, care: null };
  const a = (x: Partial<Parameters<typeof productFaq>[0]>) => productFaq({ ...base, priceRub: null, ...x }).find((f) => f.q === "Сколько стоит?")!.a;
  it("нет цены и нет в наличии: разный ответ, оба ведут к кнопке", () => {
    expect(a({})).toContain("Узнать цену");
    expect(a({ soldOut: true })).toContain("Узнать о поступлении");
    expect(a({ priceRub: 3000, priceText: "от 3 000 ₽" })).toContain("от 3 000 ₽ за штуку");
  });
});
