import { CONFIGURATOR_3D } from "./flags";
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { bySlug } from "@/catalog/data";
import { LAYER_TO_SKU } from "@/lib/looks/map";
import { existsSync as exists } from "node:fs";
import relief from "../../public/looks/f_front/relief/relief.json";
import { ALL_LAYER_URLS, canTryOn, layerStack, MANIFEST, normalizeForPhotos } from "./looks";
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

  it("ссылка: вещи без слоёв убираются из образа", () => {
    const l = normalizeForPhotos(look({ top: w("anorak", "blue"), feet: w("sabo", "white"), head: w("cap", "navy") }));
    expect(Object.keys(l.slots)).toEqual(["top"]);
  });

  it("3D из фото: тот же набор вещей (если включён); у каждого слоя есть карта высот", () => {
    for (const p of ["anorak", "joggers", "tshirt", "halat"]) expect(canTryOn(bySlug.get(p), "three")).toBe(CONFIGURATOR_3D);
    for (const p of ["sabo", "cap", "lanyard"]) expect(canTryOn(bySlug.get(p), "three")).toBe(false);
    for (const u of ALL_LAYER_URLS) expect(exists(`public${u.replace("/looks/f_front/", "/looks/f_front/relief/")}`)).toBe(true);
    expect(exists("public/looks/f_front/relief/base-alpha.webp")).toBe(true);
    for (const f of relief.fixed_color) expect(exists(`public/looks/f_front/relief/color/${f}`)).toBe(true);
  });

  it("примерить можно вещи со слоями", () => {
    for (const s of ["anorak", "joggers", "tshirt", "halat"]) expect(canTryOn(bySlug.get(s))).toBe(true);
    for (const s of ["sabo", "cap", "dokerka", "lanyard", "shopper"]) expect(canTryOn(bySlug.get(s))).toBe(false);
  });
});
