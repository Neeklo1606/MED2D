import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bySlug, PRODUCTS } from "@/catalog/data";
import { fromQuery, toQuery } from "@/configurator/look";
import { accLayers, lookTarget, pickFrame, type LookFrame } from "@/configurator/looks";
import { LOOKS } from "./lookbook-data";

const FRAMES = JSON.parse(readFileSync("public/looks/manifest.json", "utf8")) as LookFrame[];

describe("лукбук на главной", () => {
  it("картинка образа собрана из того же кадра и слоёв, что покажет примерочная", () => {
    for (const l of LOOKS) {
      const { frame, exact } = pickFrame(FRAMES, lookTarget(l.look, "front"));
      expect(exact, l.id).toBe(true);
      expect(frame?.key).toBe(l.frame);
      const acc = l.items.filter((i) => ["feet", "hand", "neck", "head"].includes(i.slot)).map((i) => i.slug).sort();
      expect(accLayers(l.look, frame!).map((a) => a.slug).sort(), l.id).toEqual(acc);
      for (const f of [`public/lookbook/${l.id}.webp`, `public/lookbook/${l.id}-sm.webp`]) expect(existsSync(f), f).toBe(true);
    }
  });
  it("цвета есть в каталоге, в каждом образе сабо и поровну вещей, вместе показан весь каталог", () => {
    for (const l of LOOKS) {
      expect(l.items).toHaveLength(5);
      expect(l.items.some((i) => i.slug === "sabo")).toBe(true);
      for (const i of l.items) expect(bySlug.get(i.slug)?.colors, `${l.id} ${i.slug}`).toContain(i.color);
    }
    expect(new Set(LOOKS.flatMap((l) => l.items.map((i) => i.slug))).size).toBe(PRODUCTS.length);
  });
  it("ссылка «Примерить» открывает тот же образ", () => {
    for (const l of LOOKS) expect(fromQuery(toQuery(l.look))).toEqual(l.look);
  });
});
