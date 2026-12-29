import { describe, expect, it } from "vitest";
import { radioTab } from "./radio";

describe("radioTab", () => {
  const tabs = (sel: string | null) => ["S", "M", "L"].map((s) => radioTab(s, sel, ["S", "M", "L"]));
  it("одна остановка Tab: выбранный вариант или первый", () => {
    expect(tabs("M")).toEqual([-1, 0, -1]);
    expect(tabs(null)).toEqual([0, -1, -1]);
    expect(tabs("XXL")).toEqual([0, -1, -1]);
  });
});
