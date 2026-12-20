import { describe, expect, it } from "vitest";
import { parseRub, requisitesError } from "./labels";

describe("поля форм админки", () => {
  it("цена: пробелы, запятая, пусто, мусор", () => {
    expect(parseRub("3 200")).toBe(320000);
    expect(parseRub("3200,50")).toBe(320050);
    expect(parseRub("")).toBeNull();
    expect(parseRub("дорого")).toBe("bad");
    expect(parseRub("-1")).toBe("bad");
  });
  it("реквизиты: длина цифр", () => {
    expect(requisitesError({})).toBeNull();
    expect(requisitesError({ inn: "1234567890", bik: "044525225" })).toBeNull();
    expect(requisitesError({ inn: "123" })).toContain("ИНН");
    expect(requisitesError({ account: "4070281000000000000A" })).toContain("Расчётный счёт");
  });
});
