import { describe, expect, it } from "vitest";
import { CLOTH_CHART, estimateMeasures, recommend, shoeSize } from "./sizes";

describe("размерная сетка и подбор", () => {
  it("сетка без разрывов и по возрастанию", () => {
    for (const k of ["chest", "waist", "hips"] as const)
      for (let i = 1; i < CLOTH_CHART.length; i++) expect(CLOTH_CHART[i][k][0]).toBe(CLOTH_CHART[i - 1][k][1]);
  });

  it("по меркам: середина диапазона — этот размер, у верхней границы — следующий", () => {
    expect(recommend({ gender: "f", height: 168, weight: 60, chest: 96, hips: 100 }).size).toBe("M");
    expect(recommend({ gender: "f", height: 168, weight: 60, chest: 91.5 }).size).toBe("M");
    expect(recommend({ gender: "f", height: 168, weight: 60, chest: 89 }).size).toBe("S");
    // берём крупнейшую мерку: узкая грудь, широкие бёдра
    expect(recommend({ gender: "f", height: 168, weight: 60, chest: 84, hips: 106 }).size).toBe("L");
    expect(recommend({ gender: "m", height: 180, weight: 80, chest: 130 }).size).toBe("XL");
    expect(recommend({ gender: "m", height: 180, weight: 80, chest: 70 }).size).toBe("XS");
  });

  it("по росту и весу: правдоподобная оценка", () => {
    const f = (h: number, w: number) => recommend({ gender: "f", height: h, weight: w }).size;
    const m = (h: number, w: number) => recommend({ gender: "m", height: h, weight: w }).size;
    expect(["XS", "S"]).toContain(f(160, 48));
    expect(["S", "M"]).toContain(f(168, 60));
    expect(["L", "XL"]).toContain(f(165, 82));
    expect(["M", "L"]).toContain(m(180, 78));
    expect(m(185, 100)).toBe("XL");
    expect(recommend({ gender: "f", height: 168, weight: 60 }).by).toBe("estimate");
    const e = estimateMeasures("f", 168, 60);
    expect(e.chest).toBeGreaterThan(85);
    expect(e.chest).toBeLessThan(100);
  });

  it("сабо: по длине стопы и по привычному размеру", () => {
    expect(shoeSize(24)).toBe("38");
    expect(shoeSize(25.6)).toBe("40");
    expect(shoeSize(39)).toBe("39");
    expect(shoeSize(15)).toBeNull();
    expect(shoeSize(undefined)).toBeNull();
  });
});
