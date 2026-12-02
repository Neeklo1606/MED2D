import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { bySlug } from "@/catalog/data";
import { LAYER_TO_SKU } from "@/lib/looks/map";
import { ALL_LAYER_URLS, canTryOn, layerStack, MANIFEST, normalizeForPhotos, only3d } from "./looks";
import { fromQuery, type Look } from "./look";

const P = "/looks/f_front/";
const look = (slots: Look["slots"], gender: Look["gender"] = "f"): Look => ({ gender, slots });
const w = (slug: string, color: string) => ({ slug, color, size: null });

describe("фото-примерочная из слоёв", () => {
  it("анорак + джоггеры", () => {
    const s = layerStack(look({ top: w("anorak", "navy"), bottom: w("joggers", "pink") }));
    expect(s).toEqual({ bottom: `${P}bottom_joggers_pink.webp`, top: `${P}top_anorak_navy.webp`, coat: null, missing: [], genderFallback: false, hidden: [] });
  });

  it("с халатом верх обрезанный; тёмно-зелёный = green", () => {
    const s = layerStack(look({ top: w("anorak", "darkgreen"), coat: w("halat", "white") }));
    expect(s.top).toBe(`${P}top_anorak_green__coat.webp`);
    expect(s.coat).toBe(`${P}coat_halat_white.webp`);
    expect(s.bottom).toBeNull();
  });

  it("цвет без слоя: вещь не рисуется, плашка", () => {
    const s = layerStack(look({ top: w("tshirt", "black"), bottom: w("joggers", "lightblue") }));
    expect(s.top).toBeNull();
    expect(s.bottom).toBeNull();
    expect(s.missing).toEqual(["joggers", "tshirt"]);
  });

  it("84 комбинации: у каждой есть все файлы", () => {
    const tops = [...["navy", "pink", "blue", "emerald", "darkgreen", "lightblue"].map((c) => w("anorak", c)), w("tshirt", "white")];
    const bottoms = [null, ...["navy", "pink", "blue", "emerald", "darkgreen"].map((c) => w("joggers", c))];
    let n = 0;
    for (const top of tops) for (const bottom of bottoms) for (const coat of [false, true]) {
      const s = layerStack(look({ top, ...(bottom ? { bottom } : {}), ...(coat ? { coat: w("halat", "white") } : {}) }));
      expect(s.missing).toEqual([]);
      for (const u of [s.top, s.bottom, s.coat]) if (u) expect(existsSync(`public${u}`)).toBe(true);
      n++;
    }
    expect(n).toBe(84);
  });

  it("manifest: все файлы на месте, таблица SKU покрывает все слои", () => {
    for (const u of ALL_LAYER_URLS) expect(existsSync(`public${u}`)).toBe(true);
    for (const l of MANIFEST.layers) if (l.slot !== "base") expect(LAYER_TO_SKU[l.id]).toBeDefined();
    for (const s of Object.values(LAYER_TO_SKU)) expect(bySlug.get(s.slug)?.colors).toContain(s.color);
  });

  it("короткая ссылка ?top=anorak_navy&bottom=joggers_green&coat=1", () => {
    const l = fromQuery("?top=anorak_navy&bottom=joggers_green&coat=1");
    expect(l.slots.top).toEqual(w("anorak", "navy"));
    expect(l.slots.bottom).toEqual(w("joggers", "darkgreen"));
    expect(l.slots.coat).toEqual(w("halat", "white"));
  });

  it("ссылка: при включённом 3D вещи без слоёв остаются в образе, на фото — в списке «видно в 3D»", () => {
    const l = normalizeForPhotos(look({ top: w("anorak", "blue"), feet: w("sabo", "white"), head: w("cap", "navy") }));
    expect(Object.keys(l.slots).sort()).toEqual(["feet", "head", "top"]);
    expect(layerStack(l).hidden.sort()).toEqual(["cap", "sabo"]);
  });

  it("в 3D примеряется всё, в фото — только вещи со слоями", () => {
    for (const p of ["sabo", "cap", "dokerka", "lanyard", "shopper", "anorak"]) expect(canTryOn(bySlug.get(p), "three")).toBe(true);
    expect(only3d(bySlug.get("sabo"))).toBe(true);
    expect(only3d(bySlug.get("anorak"))).toBe(false);
  });

  it("примерить можно вещи со слоями", () => {
    for (const s of ["anorak", "joggers", "tshirt", "halat"]) expect(canTryOn(bySlug.get(s))).toBe(true);
    for (const s of ["sabo", "cap", "dokerka", "lanyard", "shopper"]) expect(canTryOn(bySlug.get(s))).toBe(false);
  });
});
