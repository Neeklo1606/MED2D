"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { bySlug, PRODUCTS, type Gender, type Slot } from "@/catalog/data";
import { clearLook, emptyLook, takeOff, wear, type Look } from "./look";
import { CONFIGURATOR_3D } from "./flags";
import { canTryOn, normalizeForPhotos, type Mode } from "./looks";

interface Pick { color: string; size: string | null }

interface LookState {
  look: Look;
  picks: Record<string, Pick>;
  invalid: Slot[];
  setLook: (l: Look) => void;
  setGender: (g: Gender) => void;
  toggle: (slug: string) => void;
  setColor: (slug: string, color: string) => void;
  setSize: (slug: string, size: string) => void;
  remove: (slot: Slot) => void;
  clear: () => void;
  setInvalid: (s: Slot[]) => void;
  /** Куда навести камеру: меняется счётчик, чтобы повторный фокус тоже срабатывал. */
  focus: { slot: Slot | "full"; n: number };
  focusOn: (slot: Slot | "full") => void;
  /** Фото или 3D. */
  mode: Mode;
  setMode: (m: Mode) => void;
  /** Примерить вещь, которой нет в фото: переключить в 3D и надеть. */
  tryIn3d: (slug: string) => void;
}

const initialPicks = Object.fromEntries(PRODUCTS.map((p) => [p.slug, { color: p.colors[0], size: null }]));

export const DEFAULT_LOOK: Look = {
  gender: "f",
  slots: {
    // образ по умолчанию: тёмно-синий верх, пудровые брюки (сабо есть только в 3D, поэтому не надеты)
    top: { slug: "anorak", color: "navy", size: null },
    bottom: { slug: "joggers", color: "pink", size: null },
  },
};

export const useLook = create<LookState>()((set, get) => ({
  look: emptyLook(),
  picks: initialPicks,
  invalid: [],
  focus: { slot: "full", n: 0 },
  focusOn: (slot) => set({ focus: { slot, n: get().focus.n + 1 } }),
  mode: "photo",
  setMode: (mode) => set({ mode: CONFIGURATOR_3D ? mode : "photo" }),
  tryIn3d: (slug) => {
    const p = bySlug.get(slug);
    if (!p || !CONFIGURATOR_3D || !canTryOn(p, "three")) return;
    const { look, picks, invalid } = get();
    set({ mode: "three", look: wear(look, { slug, ...picks[slug] }), invalid: invalid.filter((s) => s !== p.slot) });
  },
  setLook: (raw) => {
    const look = normalizeForPhotos(raw);
    const picks = { ...get().picks };
    for (const w of Object.values(look.slots)) if (w) picks[w.slug] = { color: w.color, size: w.size };
    set({ look, picks });
  },
  setGender: (gender) => set({ look: { ...get().look, gender } }),
  toggle: (slug) => {
    const p = bySlug.get(slug);
    if (!p) return;
    const { look, picks } = get();
    // камера не двигается сама: ракурс и приближение меняет только пользователь
    if (look.slots[p.slot]?.slug === slug) set({ look: takeOff(look, p.slot) });
    else if (!canTryOn(p, get().mode)) return;
    else set({ look: wear(look, { slug, ...picks[slug] }), invalid: get().invalid.filter((s) => s !== p.slot) });
  },
  setColor: (slug, color) => {
    const p = bySlug.get(slug);
    if (!p) return;
    const { look, picks } = get();
    const next = { ...picks[slug], color };
    const worn = look.slots[p.slot]?.slug === slug;
    // Выбор цвета у вещи, которую можно примерить, сразу надевает её: изменение видно на модели.
    const show = worn || canTryOn(p, get().mode);
    set({ picks: { ...picks, [slug]: next }, look: show ? wear(look, { slug, ...next }) : look });
  },
  setSize: (slug, size) => {
    const p = bySlug.get(slug);
    if (!p) return;
    const { look, picks, invalid } = get();
    const next = { ...picks[slug], size };
    const worn = look.slots[p.slot]?.slug === slug;
    set({
      picks: { ...picks, [slug]: next },
      look: worn ? wear(look, { slug, ...next }) : look,
      invalid: invalid.filter((s) => s !== p.slot),
    });
  },
  remove: (slot) => set({ look: takeOff(get().look, slot) }),
  clear: () => set({ look: clearLook(get().look), invalid: [] }),
  setInvalid: (invalid) => set({ invalid }),
}));

export interface CartItem { slug: string; color: string; size: string | null; qty: number }

interface CartState {
  items: CartItem[];
  add: (items: Omit<CartItem, "qty">[]) => void;
  setQty: (i: number, qty: number) => void;
  setSize: (i: number, size: string) => void;
  setColor: (i: number, color: string) => void;
  removeAt: (i: number) => void;
  clear: () => void;
}

/** Меняет цвет или размер строки; если такая строка уже есть, количества складываются. */
export function patchLine(items: CartItem[], i: number, patch: Partial<Pick>): CartItem[] {
  const out = [...items];
  const cur = out[i];
  if (!cur) return items;
  const next = { ...cur, ...patch };
  const dup = out.findIndex((x, j) => j !== i && x.slug === next.slug && x.color === next.color && x.size === next.size);
  if (dup >= 0) { out[dup] = { ...out[dup], qty: Math.min(20, out[dup].qty + cur.qty) }; out.splice(i, 1); }
  else out[i] = next;
  return out;
}

const safeStorage = createJSONStorage(() => {
  try { return window.localStorage; } catch { return undefined as unknown as Storage; }
});

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      add: (add) => {
        const items = [...get().items];
        for (const a of add) {
          const i = items.findIndex((x) => x.slug === a.slug && x.color === a.color && x.size === a.size);
          if (i >= 0) items[i] = { ...items[i], qty: items[i].qty + 1 };
          else items.push({ ...a, qty: 1 });
        }
        set({ items });
      },
      setQty: (i, qty) => set({ items: get().items.map((x, j) => (j === i ? { ...x, qty: Math.min(20, Math.max(1, qty)) } : x)) }),
      setSize: (i, size) => set({ items: patchLine(get().items, i, { size }) }),
      setColor: (i, color) => set({ items: patchLine(get().items, i, { color }) }),
      removeAt: (i) => set({ items: get().items.filter((_, j) => j !== i) }),
      clear: () => set({ items: [] }),
    }),
    { name: "medform-cart", storage: safeStorage, skipHydration: true },
  ),
);

interface ToastState { text: string | null; show: (t: string) => void }
let timer: ReturnType<typeof setTimeout> | undefined;
export const useToast = create<ToastState>()((set) => ({
  text: null,
  show: (text) => {
    clearTimeout(timer);
    set({ text });
    timer = setTimeout(() => set({ text: null }), 2600);
  },
}));
