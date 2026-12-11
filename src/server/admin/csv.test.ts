import { describe, expect, it } from "vitest";
import { parseCsv, planCatalogImport, toCsv } from "./csv";

describe("CSV каталога", () => {
  it("экспорт и разбор туда и обратно: BOM, «;», кавычки, защита от формул", () => {
    const csv = toCsv([["Артикул", "Товар", "Цена, ₽"], ["MF-A-1", 'Верх "люкс"; новый', "3200,00"], ["=1+1", "x", ""]]);
    expect(parseCsv(csv)).toEqual([["Артикул", "Товар", "Цена, ₽"], ["MF-A-1", 'Верх "люкс"; новый', "3200,00"], ["=1+1", "x", ""]]);
    expect(parseCsv("sku,price\nA,1\n")).toEqual([["sku", "price"], ["A", "1"]]);
  });
  it("план импорта: цена, остаток, флаги, пустая цена = уточняется", () => {
    const rows = parseCsv(toCsv([
      ["Артикул", "Товар", "Цена, ₽", "Остаток", "В наличии", "Учёт остатка"],
      ["MF-A-1", "Верх", "3 200,50", "5", "да", "нет"],
      ["MF-A-2", "Верх", "", "", "нет", "да"],
    ]));
    expect(planCatalogImport(rows)).toEqual({
      updates: [
        { sku: "MF-A-1", priceKop: 320_050, stock: 5, available: true, trackStock: false },
        { sku: "MF-A-2", priceKop: null, available: false, trackStock: true },
      ],
      errors: [],
    });
  });
  it("ошибки по строкам, без артикула и без колонок", () => {
    const r = planCatalogImport([["Артикул", "Цена, ₽", "В наличии"], ["A", "abc", "да"], ["B", "100", "может"], ["A", "1", "да"], ["C", "10", "да"], ["C", "1", "да"]]);
    expect(r.updates).toEqual([{ sku: "C", priceKop: 1000, available: true }]);
    expect(r.errors).toEqual(["Строка 2: цена «abc»", "Строка 3: «может», нужно «да» или «нет»", "Строка 4: артикул A повторяется", "Строка 6: артикул C повторяется"]);
    expect(planCatalogImport([["Товар"], ["x"]]).errors[0]).toMatch(/Артикул/);
    expect(planCatalogImport([["Артикул", "Товар"], ["x", "y"]]).errors[0]).toMatch(/Нет колонок/);
  });
});
