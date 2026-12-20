import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "../../public/looks/manifest.json";
import { accLayers, itemAt, ACC, canTryOn, frameKey, lookTarget, normalizeForPhotos, pickFrame, spinItemAt, spinOf, spinTint, TINT, type LookFrame } from "./looks";
import { bySlug } from "@/catalog/data";
import { fromQuery, toQuery, wear, type Look } from "./look";

const F = (gender: "f" | "m", view: "front" | "back", suitColor: LookFrame["suitColor"], coat: boolean): LookFrame => {
  const key = frameKey({ gender, view, suitColor, coat });
  return { key, gender, view, suitColor, coat, src: `/looks/${key}.webp`, srcMobile: `/looks/${key}-m.webp`, lqip: "" };
};
const suit = (color: string, extra: Look["slots"] = {}): Look => ({
  gender: "f",
  slots: { top: { slug: "anorak", color, size: null }, bottom: { slug: "joggers", color, size: null }, ...extra },
});

describe("looks", () => {
  it("ключ кадра по схеме имени файла; белый костюм = white, снятый тёмно-зелёный кадра не имеет", () => {
    const t = lookTarget(suit("white", { coat: { slug: "halat", color: "white", size: null } }), "back");
    expect(t).toEqual({ gender: "f", view: "back", suitColor: "white", coat: true, tee: null, pants: null });
    expect(frameKey({ ...t, suitColor: "white" })).toBe("f_back_white_coat");
    expect(lookTarget(suit("darkgreen"), "back").suitColor).toBeNull();
  });

  it("точный кадр", () => {
    const frames = [F("f", "front", "pink", false), F("f", "front", "navy", false)];
    expect(pickFrame(frames, lookTarget(suit("navy"), "front"))).toEqual({ frame: frames[1], exact: true });
  });

  it("нет кадра: цвет важнее халата, пол и вид сохраняются", () => {
    const frames = [F("f", "front", "pink", true), F("f", "front", "navy", false), F("f", "back", "navy", true), F("m", "front", "navy", true)];
    const r = pickFrame(frames, lookTarget(suit("navy", { coat: { slug: "halat", color: "white", size: null } }), "front"));
    expect(r).toEqual({ frame: frames[1], exact: false });
  });

  it("нет кадров пола: тот же вид другого пола, не пусто", () => {
    const frames = [F("f", "back", "pink", false), F("f", "front", "blue", false)];
    const r = pickFrame(frames, lookTarget({ ...suit("blue"), gender: "m" }, "front"));
    expect(r.frame?.key).toBe("f_front_blue_nocoat");
    expect(r.exact).toBe(false);
  });

  it("без костюма: кадр есть, но приблизительный", () => {
    const r = pickFrame([F("f", "front", "pink", false)], lookTarget({ gender: "f", slots: {} }, "front"));
    expect(r.frame?.key).toBe("f_front_pink_nocoat");
    expect(r.exact).toBe(false);
  });

  it("верх и брюки разных цветов: свой кадр, точный; в 360 оба цвета красятся на лету", () => {
    const m = manifest as LookFrame[];
    const SUIT = ["navy", "blue", "emerald", "white", "lightblue", "pink"];
    for (const g of ["f", "m"] as const) for (const v of ["front", "back"] as const) for (const coat of [false, true])
      for (const top of SUIT) for (const pants of SUIT) {
        const look: Look = { gender: g, slots: { top: { slug: "anorak", color: top, size: null }, bottom: { slug: "joggers", color: pants, size: null }, ...(coat ? { coat: { slug: "halat", color: "white", size: null } } : {}) } };
        const r = pickFrame(m, lookTarget(look, v));
        const want = `${g}_${v}_${top}_${coat ? "coat" : "nocoat"}${top === pants ? "" : `_pants-${pants}`}`;
        expect(r.frame?.key, want).toBe(want);
        expect(r.exact, want).toBe(true);
      }
    const mixed = spinOf({ gender: "f", slots: { top: { slug: "anorak", color: "pink", size: null }, bottom: { slug: "joggers", color: "white", size: null } } });
    expect(mixed.key).toBe("f_nocoat.pink.white");
    expect(mixed.frames).toBe(72);
    expect(mixed.tint).toEqual({ sheet: "f_nocoat", colors: { top: "#E5B2BB", pants: "#F4F4F2" } });
  });

  it("ссылка: вещи без фото убираются, цвета верха и брюк сохраняются", () => {
    const l = normalizeForPhotos({ gender: "f", slots: { top: { slug: "anorak", color: "blue", size: "M" }, bottom: { slug: "joggers", color: "pink", size: null }, feet: { slug: "sabo", color: "white", size: null }, cup: { slug: "mug", color: "silver", size: null } } });
    expect(Object.keys(l.slots).sort()).toEqual(["bottom", "cup", "feet", "top"]);
    expect(l.slots.bottom?.color).toBe("pink");
  });

  it("примерить можно только вещи с фото", () => {
    expect(canTryOn(bySlug.get("anorak"))).toBe(true);
    expect(canTryOn(bySlug.get("halat"))).toBe(true);
    for (const slug of ["sabo", "cap", "dokerka", "lanyard", "shopper", "mug"]) expect(canTryOn(bySlug.get(slug))).toBe(true);
    expect(canTryOn(bySlug.get("tshirt"))).toBe(true);
  });

  it("слои аксессуаров есть для всех 8 баз и всех цветов каталога", () => {
    for (const slug of ["cap", "dokerka", "lanyard", "shopper", "sabo"]) expect(ACC.colors[slug]).toEqual([...bySlug.get(slug)!.colors].sort());
    for (const g of ["f", "m"]) for (const v of ["front", "back"]) for (const c of ["coat", "nocoat"]) {
      expect(Object.keys(ACC.frames[`${g}_${v}_${c}`]).sort()).toEqual(["barefoot", "cap", "dokerka", "lanyard", "mug", "sabo", "shopper"]);
    }
  });

  it("слои аксессуаров: порядок и файлы", () => {
    const l = suit("navy", { head: { slug: "cap", color: "pink", size: null }, neck: { slug: "lanyard", color: "black", size: null }, hand: { slug: "shopper", color: "silver", size: null }, feet: { slug: "sabo", color: "black", size: "38" } });
    const a = accLayers(l, { gender: "f", view: "back", coat: true });
    expect(a.map((x) => x.slug)).toEqual(["sabo", "shopper", "lanyard", "cap"]);
    expect(a[3].src).toBe("/looks/acc/f_back_coat_cap_pink.webp");
    expect(accLayers(suit("navy", { cup: { slug: "mug", color: "silver", size: null } }), { gender: "m", view: "front", coat: false }).map((x) => x.slug)).toEqual(["barefoot", "mug"]);
    // и сзади кружка видна у той же руки
    expect(accLayers(suit("navy", { cup: { slug: "mug", color: "silver", size: null } }), { gender: "m", view: "back", coat: false }).map((x) => x.slug)).toEqual(["barefoot", "mug"]);
  });

  it("нажатие на модель находит вещь; ступни ведут к сабо и без обуви", () => {
    const f = { gender: "f", view: "front", coat: false } as const;
    const l = suit("navy", { head: { slug: "cap", color: "navy", size: null } });
    expect(itemAt(l, f, 0.5, 0.05)).toBe("cap");
    expect(itemAt(l, f, 0.45, 0.3)).toBe("anorak");
    expect(itemAt(l, f, 0.45, 0.7)).toBe("joggers");
    expect(itemAt(l, f, 0.5, 0.95)).toBe("sabo");
    expect(itemAt(suit("navy", { feet: { slug: "sabo", color: "pink", size: null } }), f, 0.5, 0.95)).toBe("sabo");
    expect(itemAt(l, f, 0.05, 0.5)).toBe(null);
    expect(itemAt(suit("navy", { coat: { slug: "halat", color: "white", size: null } }), { ...f, coat: true }, 0.38, 0.4)).toBe("halat");
  });

  it("обувь не выбрана: белые сабо с фото закрыты слоем «без обуви», с обувью слоя нет", () => {
    for (const gender of ["f", "m"] as const) for (const view of ["front", "back"] as const) for (const coat of [false, true]) {
      const [bare] = accLayers(suit("navy"), { gender, view, coat });
      expect(bare.slug).toBe("barefoot");
      expect(existsSync(`public${bare.src}`), bare.src).toBe(true);
      const shod = accLayers(suit("navy", { feet: { slug: "sabo", color: "pink", size: null } }), { gender, view, coat });
      expect(shod.map((x) => x.slug)).toEqual(["sabo"]);
    }
  });

  it("обзор 360: не меньше 24 кадров на каждое сочетание пола, халата и цвета", () => {
    for (const g of ["f", "m"] as const) for (const coat of [false, true]) for (const c of ["navy", "blue", "emerald", "lightblue", "pink", "white"]) {
      const l = suit(c, coat ? { coat: { slug: "halat", color: "white", size: null } } : {});
      const s = spinOf({ ...l, gender: g });
      expect(s.key).toBe(`${g}_${coat ? "coat" : "nocoat"}_${c}`);
      expect(s.frames).toBeGreaterThanOrEqual(24);
    }
    expect(spinOf({ gender: "m", slots: {} }).key).toBe("m_nocoat_pink");
  });

  it("обзор 360 с шапочкой и докеркой в цвет костюма, Ж и М", () => {
    for (const g of ["f", "m"] as const) for (const slug of ["cap", "dokerka"]) for (const c of ["navy", "blue", "emerald", "lightblue", "pink", "white"]) {
      const s = spinOf({ ...suit(c, { head: { slug, color: c, size: null } }), gender: g });
      expect(s.key).toBe(`${g}_nocoat_${c}_${slug}`);
      expect(s.frames).toBeGreaterThanOrEqual(72);
      expect(s.covers).toEqual([slug]);
    }
    // белый убор к тёмно-синему, синему (и изумрудному для шапочки): снят отдельно
    for (const g of ["f", "m"] as const) for (const [c, slug] of [["navy", "cap"], ["blue", "cap"], ["emerald", "cap"], ["navy", "dokerka"], ["blue", "dokerka"]] as const) {
      const s = spinOf({ ...suit(c, { head: { slug, color: "white", size: null } }), gender: g });
      expect(s.key).toBe(`${g}_nocoat_${c}_${slug}-white`);
      expect(s.frames).toBeGreaterThanOrEqual(72);
      expect(s.covers).toEqual([slug]);
    }
    // прочие сочетания не в цвет: убор красится на лету
    const pinkCap = spinOf(suit("navy", { head: { slug: "cap", color: "pink", size: null } }));
    expect(pinkCap.key).toBe("f_nocoat_cap.navy.navy.pink");
    expect(pinkCap.covers).toEqual(["cap"]);
  });

  it("халат с шапочкой или докеркой есть в 360 на обеих моделях, убор в любом цвете", () => {
    const w = (slug: string, color: string) => ({ slug, color, size: null });
    for (const gender of ["f", "m"] as const) for (const slug of ["cap", "dokerka"]) for (const color of ["navy", "blue", "emerald", "white", "lightblue", "pink"]) {
      const s = spinOf({ gender, slots: { top: w("anorak", "navy"), bottom: w("joggers", "white"), coat: w("halat", "white"), head: w(slug, color) } });
      expect(s.key).toBe(`${gender}_coat_${slug}.navy.white.${color}`);
      expect(s.frames).toBe(72);
      expect(s.covers).toEqual(expect.arrayContaining([slug]));
    }
  });

  it("360 есть для любого образа; что не видно на обзоре, не попадает в covers", () => {
    const SUIT = ["navy", "blue", "emerald", "white", "lightblue", "pink"];
    const w = (slug: string, color: string) => ({ slug, color, size: null });
    for (const g of ["f", "m"] as const) for (const coat of [false, true]) for (const [topSlug, tops] of [["anorak", SUIT], ["tshirt", ["white", "grey", "blue"]]] as const)
      for (const top of tops) for (const pants of SUIT) for (const head of [null, "cap", "dokerka"]) {
        const look: Look = { gender: g, slots: { top: w(topSlug, top), bottom: w("joggers", pants), ...(coat ? { coat: w("halat", "white") } : {}), ...(head ? { head: w(head, "pink") } : {}) } };
        const s = spinOf(look), id = `${g} ${coat} ${topSlug} ${top} ${pants} ${head}`;
        expect(s.frames, id).toBeGreaterThanOrEqual(24);
        if (s.tint) {
          const t = spinTint(s.tint);
          // у каждой части ткани есть цвет, файлы набора лежат в public
          expect(t.parts.map((p) => p.hex).every((h) => /^#[0-9A-F]{6}$/.test(h)), id).toBe(true);
          expect(t.parts.length, id).toBe(s.covers.includes(head ?? "") ? 3 : 2);
        } else expect(existsSync(`public/looks/spin/${s.key}/00.webp`), s.key).toBe(true);
        // убор либо есть на обзоре, либо обзор честно без него
        expect(s.key.includes(head ?? "нет"), id).toBe(s.covers.includes(head ?? "нет"));
      }
    // белые сабо уже на кадрах, цветные красятся слоем
    expect(spinOf(suit("navy", { feet: w("sabo", "white") })).covers).toEqual(["sabo"]);
    expect(spinOf(suit("navy", { feet: w("sabo", "black") })).covers).toEqual(["sabo"]);
  });

  it("любой аксессуар виден на обзоре 360: слой есть для каждого набора и цвета", () => {
    const w = (slug: string, color: string) => ({ slug, color, size: null });
    const items = [["hand", "shopper", "silver"], ["hand", "mug", "silver"], ...["black", "blue", "grey"].map((c) => ["neck", "lanyard", c]), ...["white", "black", "grey", "navy", "pink"].map((c) => ["feet", "sabo", c])];
    for (const [slot, slug, color] of items) for (const head of [null, "cap", "dokerka"]) for (const gender of ["f", "m"] as const) for (const coat of [false, true]) for (const top of ["anorak", "tshirt"]) {
      const s = spinOf({ gender, slots: { top: w(top, "blue"), bottom: w("joggers", "navy"), ...(coat ? { coat: w("halat", "white") } : {}), ...(head ? { head: w(head, "navy") } : {}), [slot]: w(slug, color) } });
      expect(s.covers.sort(), s.key).toEqual([slug, ...(head ? [head] : [])].sort());
      if (slug === "sabo" && color === "white") continue; // белые сабо сняты на модели
      const [a] = spinTint(s.tint!, s.acc).acc;
      expect(existsSync(`public${a.src}`), a.src).toBe(true);
      const map = JSON.parse(readFileSync(`public${a.map}`, "utf8")) as (number[] | 0)[];
      expect(map.length).toBe(72);
      // спереди и сзади вещь видна (шнурок сзади — на шее)
      expect([map[0], map[36]].every((c) => c && c[2] > 8 && c[3] > 8), a.map).toBe(true);
    }
  });

  it("нажатие на 360: вещь под пальцем, обувь, убор и одежда на любом ракурсе", () => {
    const l = suit("navy", { head: { slug: "cap", color: "navy", size: null }, coat: { slug: "halat", color: "white", size: null } });
    expect(spinItemAt(l, "shopper", 0.3, 0.6, 0.7)).toBe("shopper");
    expect(spinItemAt(l, null, 0.3, 0.5, 0.95)).toBe("sabo");
    expect(spinItemAt(l, null, 0.5, 0.5, 0.1)).toBe("cap");
    expect(spinItemAt(l, null, 0, 0.5, 0.35)).toBe("anorak");
    expect(spinItemAt(l, null, 0.5, 0.5, 0.35)).toBe("halat");
    expect(spinItemAt(l, null, 0.5, 0.5, 0.75)).toBe("joggers");
  });

  it("наборы для окраски полные: 72 кадра слоёв и 72 подложки", () => {
    for (const sheet of Object.keys(TINT)) for (let i = 0; i < 72; i++) for (const p of ["", "b"])
      expect(existsSync(`public/looks/spin-tint/${sheet}/${p}${String(i).padStart(2, "0")}.webp`), `${sheet} ${p}${i}`).toBe(true);
  });

  it("футболка под халатом: спереди свой кадр, сзади футболки не видно, кадр халата с теми же брюками", () => {
    const m = manifest as LookFrame[];
    for (const gender of ["f", "m"] as const) for (const c of ["white", "grey", "blue"]) for (const p of ["navy", "blue", "emerald", "white", "lightblue", "pink"]) {
      const look: Look = { gender, slots: { top: { slug: "tshirt", color: c, size: null }, bottom: { slug: "joggers", color: p, size: null }, coat: { slug: "halat", color: "white", size: null } } };
      const front = pickFrame(m, lookTarget(look, "front")), back = pickFrame(m, lookTarget(look, "back"));
      expect([front.frame?.key, front.exact]).toEqual([`${gender}_front_${p}_coat_tee-${c}`, true]);
      expect([back.frame?.key, back.exact]).toEqual([`${gender}_back_${p}_coat`, true]);
    }
  });

  it("manifest.json по схеме и полный: 2 пола × 2 вида × 6 цветов × халат", () => {
    const m = manifest as LookFrame[];
    for (const f of m) {
      expect(f.key).toBe(frameKey(f));
      expect(f.src).toBe(`/looks/${f.key}.webp`);
      expect(f.srcMobile).toBe(`/looks/${f.key}-m.webp`);
      if (!f.pants) expect(f.lqip?.startsWith("data:image/webp;base64,")).toBe(true);
    }
    const keys = new Set(m.map((f) => f.key));
    for (const g of ["f", "m"]) for (const v of ["front", "back"]) for (const c of ["navy", "blue", "emerald", "white", "lightblue", "pink"]) for (const o of ["coat", "nocoat"])
      expect(keys.has(`${g}_${v}_${c}_${o}`), `${g}_${v}_${c}_${o}`).toBe(true);
    expect(m.filter((f) => !f.tee && !f.pants).length).toBe(48);
    expect(m.filter((f) => f.pants).length).toBe(240);
  });

  it("футболка: кадр с футболкой нужного цвета, брюки своего цвета, нет кадра: ближайший с плашкой", () => {
    const tee = (color: string, pants?: string, view: "front" | "back" = "front", gender: "f" | "m" = "f"): Look => ({
      gender, slots: { top: { slug: "tshirt", color, size: null }, ...(pants ? { bottom: { slug: "joggers", color: pants, size: null } } : {}) },
    });
    const m = manifest as LookFrame[];
    const t = lookTarget(tee("grey", "navy"), "front");
    expect(t).toEqual({ gender: "f", view: "front", suitColor: "navy", coat: false, tee: "grey" });
    expect(pickFrame(m, t)).toEqual({ frame: m.find((f) => f.key === "f_front_navy_nocoat_tee-grey"), exact: true });
    // без брюк: кадр с футболкой, точный
    const noPants = pickFrame(m, lookTarget(tee("blue"), "front"));
    expect(noPants.frame?.tee).toBe("blue");
    expect(noPants.exact).toBe(true);
    // 360 с футболкой: каждая футболка с брюками каждого цвета, Ж и М
    for (const g of ["f", "m"] as const) {
      for (const c of ["white", "grey", "blue"]) for (const p of ["navy", "blue", "emerald", "white", "lightblue", "pink"]) {
        const s = spinOf({ ...tee(c, p), gender: g });
        expect(s.key).toBe(`${g}_tee-${c}_${p}`);
        expect(s.frames, `${g} ${c}/${p}`).toBeGreaterThanOrEqual(72);
      }
      expect(spinOf({ ...tee("white"), gender: g }).key).toBe(`${g}_tee-white_pink`);
    }
    // для каждого цвета брюк и футболки есть кадр спереди у Ж
    for (const c of ["white", "grey", "blue"]) for (const p of ["navy", "blue", "emerald", "white", "lightblue", "pink"])
      expect(m.some((f) => f.key === `f_front_${p}_nocoat_tee-${c}`), `${c}/${p}`).toBe(true);
  });

  it("кружка и шопер в разных руках: надеваются вместе, старая ссылка с кружкой в hand работает", () => {
    let l = suit("navy");
    for (const slug of ["shopper", "mug"]) l = wear(l, { slug, color: "silver", size: null });
    for (const view of ["front", "back"] as const) expect(accLayers(l, { gender: "f", view, coat: false }).map((x) => x.slug)).toEqual(["barefoot", "shopper", "mug"]);
    expect(spinOf(l).acc.map((a) => a.slug)).toEqual(["shopper", "mug"]);
    expect(fromQuery(toQuery(l)).slots).toMatchObject({ hand: { slug: "shopper" }, cup: { slug: "mug" } });
    expect(fromQuery("hand=mug.silver").slots.cup?.slug).toBe("mug");
  });
});
