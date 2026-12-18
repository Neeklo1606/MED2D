import { describe, expect, it } from "vitest";
import { caretAfter, formatPhone } from "./phone";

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
