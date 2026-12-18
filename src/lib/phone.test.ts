import { describe, expect, it } from "vitest";
import { caretAfter, formatPhone, phoneInput } from "./phone";

describe("formatPhone", () => {
  it("formats russian numbers from any start", () => {
    expect(formatPhone("89005551234")).toBe("+7 900 555-12-34");
    expect(formatPhone("9005551234")).toBe("+7 900 555-12-34");
    expect(formatPhone("+7 (900) 555 12 34")).toBe("+7 900 555-12-34");
    expect(formatPhone("+7900")).toBe("+7 900");
    expect(formatPhone("+79005")).toBe("+7 900 5");
  });
  it("drops a habitual 8 typed after the +7 prefix", () => {
    expect(formatPhone("+7 890 055-51-234")).toBe("+7 900 555-12-34");
    expect(formatPhone("+7 812 555-12-34")).toBe("+7 812 555-12-34");
  });
  it("caps length and keeps foreign numbers", () => {
    expect(formatPhone("+7 900 555-12-34 99")).toBe("+7 900 555-12-34");
    expect(formatPhone("+375291234567")).toBe("+375291234567");
    expect(formatPhone("")).toBe("");
  });
  it("puts caret after the same digit", () => {
    expect(caretAfter("+7 900 555-12-34", 4)).toBe(6);
    expect(caretAfter("+7 900 555-12-34", 11)).toBe(16);
  });
});

describe("phoneInput", () => {
  it("handles +7 typed by hand over the prefilled prefix", () => {
    let v = "+7 ";
    for (const ch of "+7 916 123 45 67") v = phoneInput(v + ch);
    expect(v).toBe("+7 916 123-45-67");
  });
  it("handles 8 and 9 typed over the prefix", () => {
    let a = "+7 ";
    for (const ch of "89161234567") a = phoneInput(a + ch);
    expect(a).toBe("+7 916 123-45-67");
    let b = "+7 ";
    for (const ch of "9161234567") b = phoneInput(b + ch);
    expect(b).toBe("+7 916 123-45-67");
    let c = "+7 ";
    for (const ch of "79161234567") c = phoneInput(c + ch);
    expect(c).toBe("+7 916 123-45-67");
  });
});
