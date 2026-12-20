"use server";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { audit } from "@/server/admin/audit";
import { requireAdmin } from "@/server/admin/auth";
import { parseSpecs, slugify } from "@/catalog/variants";
import { parseCsv, planCatalogImport } from "@/server/admin/csv";
import { parseRub } from "@/server/admin/labels";
import { db, schema } from "@/server/db";
import { publishLive } from "@/server/live";
import { removeUpload, saveProductImage, saveSpinFrame } from "@/server/uploads";
import type { ActionState } from "../_ui/ActionForm";

const CATS = ["top", "bottom", "coat", "head", "feet", "accessory"] as const;
const text = (max: number) => z.string().trim().max(max, `Не длиннее ${max} символов`).default("");
const slugRe = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const productInput = z.object({
  title: z.string().trim().min(2, "Введите название").max(120),
  slug: z.string().trim().toLowerCase().regex(slugRe, "Адрес: латиница, цифры и дефис").max(60),
  category: z.enum(CATS, { message: "Выберите раздел" }),
  short: text(160),
  description: text(4000),
  composition: text(300),
  care: text(600),
  country: text(80),
  manufacturerName: text(200),
  model: text(60),
  specs: text(4000),
  sort: z.coerce.number().int().min(0).max(9999).default(0),
  published: z.boolean(),
});

const formObj = (fd: FormData) => ({
  ...Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, typeof v === "string" ? v : ""])),
  published: fd.get("published") === "on",
});

async function slugTaken(slug: string, exceptId?: number) {
  const rows = await db.select({ id: schema.product.id }).from(schema.product)
    .where(exceptId ? and(eq(schema.product.slug, slug), ne(schema.product.id, exceptId)) : eq(schema.product.slug, slug));
  return rows.length > 0;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Товар продаётся, если цена есть хотя бы у одного варианта; иначе на сайте «цена уточняется». */
const syncPricePending = (tx: Tx | typeof db, id: number) =>
  tx.update(schema.product)
    .set({ pricePending: sql`not exists (select 1 from variant where product_id = ${id} and price_kop is not null)` })
    .where(eq(schema.product.id, id));

async function after(productId?: number) {
  await publishLive();
  revalidatePath("/admin/catalog");
  if (productId) revalidatePath(`/admin/catalog/${productId}`);
}

export async function createProduct(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const parsed = productInput.pick({ title: true, slug: true, category: true }).safeParse({ ...formObj(fd), slug: String(fd.get("slug") ?? "").trim() || slugify(String(fd.get("title") ?? "")) });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { title, slug, category } = parsed.data;
  if (await slugTaken(slug)) return { error: "Такой адрес уже есть" };
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${schema.product.sort}), 0)` }).from(schema.product);
  // новый товар скрыт, пока нет вариантов и цены
  const [p] = await db.insert(schema.product).values({ title, slug, type: category, slot: category, sort: Number(max) + 1, published: false, pricePending: true }).returning();
  await audit(admin.email, "product.create", slug, { title });
  await after();
  redirect(`/admin/catalog/${p.id}?created=1`);
}

export async function saveProduct(id: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const parsed = productInput.safeParse(formObj(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const price = parseRub(fd.get("price"));
  if (price === "bad") return { error: "Цена: число в рублях" };
  const v = parsed.data;
  if (await slugTaken(v.slug, id)) return { error: "Такой адрес уже есть" };
  const [before] = await db.select().from(schema.product).where(eq(schema.product.id, id));
  if (!before) return { error: "Товар не найден" };
  const keepPrices = fd.get("applyPrice") === "no";
  await db.transaction(async (tx) => {
    await tx.update(schema.product).set({
      title: v.title, slug: v.slug, type: v.category, slot: v.category, short: v.short, description: v.description,
      composition: v.composition, care: v.care, country: v.country || null, manufacturerName: v.manufacturerName || null,
      model: v.model || null, specs: parseSpecs(v.specs), sort: v.sort, published: v.published, pricePending: keepPrices ? before.pricePending : price === null,
    }).where(eq(schema.product.id, id));
    // цена товара = цена всех его вариантов (отдельную цену варианта можно поправить ниже)
    if (!keepPrices) await tx.update(schema.variant).set({ priceKop: price }).where(eq(schema.variant.productId, id));
  });
  const changed = Object.fromEntries(Object.entries(v).filter(([k, val]) => k !== "specs" && (before as Record<string, unknown>)[k === "category" ? "type" : k] !== val));
  await audit(admin.email, "product.update", v.slug, { ...changed, priceKop: price });
  await after(id);
  return { ok: "Сохранено" };
}

export async function deleteProduct(id: number, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("catalog");
  const photos = await db.select().from(schema.media).where(eq(schema.media.productId, id));
  const [p] = await db.delete(schema.product).where(eq(schema.product.id, id)).returning();
  if (!p) return { error: "Товар не найден" };
  await Promise.all(photos.map((m) => removeUpload(m.url)));
  await audit(admin.email, "product.delete", p.slug, { title: p.title });
  await after();
  redirect("/admin/catalog?deleted=1");
}

export async function addVariants(productId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const colors = fd.getAll("color").map(String).filter(Boolean);
  const sizes = [...new Set(String(fd.get("sizes") ?? "").split(/[,;\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (!colors.length) return { error: "Отметьте хотя бы один цвет" };
  if (sizes.some((s) => s.length > 10)) return { error: "Размер до 10 символов" };
  const [p] = await db.select().from(schema.product).where(eq(schema.product.id, productId));
  if (!p) return { error: "Товар не найден" };
  const [priced] = await db.select({ price: schema.variant.priceKop }).from(schema.variant)
    .where(and(eq(schema.variant.productId, productId), sql`${schema.variant.priceKop} is not null`)).limit(1);
  const rows = colors.flatMap((c) => (sizes.length ? sizes : [""]).map((s) => ({
    productId, colorSlug: c, size: s, priceKop: priced?.price ?? null,
    sku: `MF-${p.slug}-${c}${s ? `-${s}` : ""}`.toUpperCase().slice(0, 60),
  })));
  const added = await db.insert(schema.variant).values(rows).onConflictDoNothing().returning({ id: schema.variant.id });
  await audit(admin.email, "variant.create", p.slug, { colors, sizes, added: added.length });
  await after(productId);
  return { ok: added.length ? `Добавлено вариантов: ${added.length}` : "Такие варианты уже есть" };
}

export async function saveVariant(id: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const sku = String(fd.get("sku") ?? "").trim();
  if (!sku || sku.length > 60) return { error: "Артикул обязателен" };
  const price = parseRub(fd.get("price"));
  if (price === "bad") return { error: "Цена: число" };
  const stock = Number(fd.get("stock") ?? 0);
  if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) return { error: "Остаток: целое число" };
  const clash = await db.select({ id: schema.variant.id }).from(schema.variant).where(and(eq(schema.variant.sku, sku), ne(schema.variant.id, id)));
  if (clash.length) return { error: "Артикул уже занят" };
  const [v] = await db.update(schema.variant).set({
    sku, priceKop: price, stock, available: fd.get("available") === "on", trackStock: fd.get("trackStock") === "on",
  }).where(eq(schema.variant.id, id)).returning();
  if (!v) return { error: "Вариант не найден" };
  await syncPricePending(db, v.productId);
  await audit(admin.email, "variant.update", sku, { priceKop: price, stock, available: v.available, trackStock: v.trackStock });
  await after(v.productId);
  return { ok: "Сохранено" };
}

export async function deleteVariant(id: number, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("catalog");
  const [v] = await db.delete(schema.variant).where(eq(schema.variant.id, id)).returning();
  if (!v) return { error: "Вариант не найден" };
  await syncPricePending(db, v.productId);
  await audit(admin.email, "variant.delete", v.sku);
  await after(v.productId);
  return { ok: "Удалено" };
}

export async function uploadPhotos(productId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const files = fd.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0);
  if (!files.length) return { error: "Выберите файлы" };
  if (files.length > 10) return { error: "Не больше 10 файлов за раз" };
  const color = String(fd.get("color") ?? "") || null;
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${schema.media.sort}), 0)` }).from(schema.media).where(eq(schema.media.productId, productId));
  let sort = Number(max);
  const saved: string[] = [];
  try {
    for (const f of files) {
      const img = await saveProductImage(f, productId);
      await db.insert(schema.media).values({ productId, kind: "photo", colorSlug: color, url: img.url, w: img.w, h: img.h, sort: ++sort, alt: "" });
      saved.push(img.url);
    }
  } catch (e) {
    console.error("[admin] upload failed", e);
    return { error: e instanceof Error ? e.message : "Не удалось обработать файл" };
  } finally {
    if (saved.length) await audit(admin.email, "media.upload", `product:${productId}`, { files: saved, color });
  }
  await after(productId);
  return { ok: `Загружено: ${saved.length}` };
}

/** Обзор 360 для цвета: 8–72 кадра по кругу (порядок по имени файла). Заменяет прежний набор этого цвета. */
export async function uploadSpin(productId: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const files = fd.getAll("files").filter((f): f is File => typeof f !== "string" && f.size > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const color = String(fd.get("color") ?? "");
  if (!/^[a-z0-9-]{2,30}$/.test(color)) return { error: "Выберите цвет" };
  if (files.length < 8 || files.length > 72) return { error: "Нужно от 8 до 72 кадров по кругу" };
  const dir = `spin-${productId}-${color}-${Date.now().toString(36)}`;
  const rows: (typeof schema.media.$inferInsert)[] = [];
  try {
    for (const [i, f] of files.entries()) {
      const img = await saveSpinFrame(f, dir, i);
      rows.push({ productId, kind: "spin", colorSlug: color, url: img.url, w: img.w, h: img.h, sort: i, alt: "" });
    }
  } catch (e) {
    console.error("[admin] spin upload failed", e);
    for (const r of rows) await removeUpload(r.url);
    return { error: e instanceof Error ? e.message : "Не удалось обработать файл" };
  }
  const old = await db.transaction(async (tx) => {
    const prev = await tx.delete(schema.media).where(and(eq(schema.media.productId, productId), eq(schema.media.kind, "spin"), eq(schema.media.colorSlug, color))).returning();
    await tx.insert(schema.media).values(rows);
    return prev;
  });
  for (const m of old) await removeUpload(m.url);
  await audit(admin.email, "media.spin", `product:${productId}`, { color, frames: rows.length });
  await after(productId);
  return { ok: `Обзор 360 загружен: ${rows.length} кадров` };
}

export async function deleteSpin(productId: number, color: string, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("catalog");
  const old = await db.delete(schema.media).where(and(eq(schema.media.productId, productId), eq(schema.media.kind, "spin"), eq(schema.media.colorSlug, color))).returning();
  for (const m of old) await removeUpload(m.url);
  await audit(admin.email, "media.spin.delete", `product:${productId}`, { color, frames: old.length });
  await after(productId);
  return { ok: "Обзор 360 удалён" };
}

export async function savePhoto(id: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const alt = String(fd.get("alt") ?? "").trim().slice(0, 200);
  const color = String(fd.get("color") ?? "") || null;
  const move = String(fd.get("move") ?? "");
  const [m] = await db.select().from(schema.media).where(eq(schema.media.id, id));
  if (!m || !m.productId) return { error: "Фото не найдено" };
  await db.update(schema.media).set({ alt, colorSlug: color }).where(eq(schema.media.id, id));
  if (move === "up" || move === "down") {
    const list = await db.select().from(schema.media).where(and(eq(schema.media.productId, m.productId), eq(schema.media.kind, "photo"))).orderBy(asc(schema.media.sort), asc(schema.media.id));
    const i = list.findIndex((x) => x.id === id);
    const j = move === "up" ? i - 1 : i + 1;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      await Promise.all(list.map((x, n) => db.update(schema.media).set({ sort: n + 1 }).where(eq(schema.media.id, x.id))));
    }
  }
  await audit(admin.email, "media.update", m.url, { alt, color, move: move || undefined });
  await after(m.productId);
  return { ok: "Сохранено" };
}

export async function deletePhoto(id: number, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("catalog");
  const [m] = await db.delete(schema.media).where(eq(schema.media.id, id)).returning();
  if (!m) return { error: "Фото не найдено" };
  await removeUpload(m.url);
  await audit(admin.email, "media.delete", m.url);
  await after(m.productId ?? undefined);
  return { ok: "Удалено" };
}

const colorInput = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,30}$/, "Код цвета: латиница, 2-30 символов"),
  name: z.string().trim().min(2, "Введите название").max(40),
  hex: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Цвет в формате #RRGGBB"),
});

export async function saveColor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const parsed = colorInput.safeParse({ slug: fd.get("slug"), name: fd.get("name"), hex: fd.get("hex") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const c = { ...parsed.data, hex: parsed.data.hex.toUpperCase() };
  await db.insert(schema.color).values(c).onConflictDoUpdate({ target: schema.color.slug, set: { name: c.name, hex: c.hex } });
  await audit(admin.email, "color.save", c.slug, c);
  await after();
  revalidatePath("/admin/catalog/colors");
  return { ok: "Сохранено" };
}

export async function deleteColor(slug: string, _prev: ActionState): Promise<ActionState> {
  void _prev;
  const admin = await requireAdmin("catalog");
  const used = await db.select({ id: schema.variant.id }).from(schema.variant).where(eq(schema.variant.colorSlug, slug)).limit(1);
  if (used.length) return { error: "Цвет используется в вариантах товаров" };
  await db.delete(schema.color).where(eq(schema.color.slug, slug));
  await audit(admin.email, "color.delete", slug);
  await after();
  revalidatePath("/admin/catalog/colors");
  return { ok: "Удалено" };
}

/** Импорт цен и остатков из CSV (формат «Скачать CSV»): обновляет варианты по артикулу, товары и фото не трогает. */
export async function importCatalogCsv(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin("catalog");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Выберите файл CSV" };
  if (file.size > 2_000_000) return { error: "Файл больше 2 МБ" };
  const { updates, errors } = planCatalogImport(parseCsv(await file.text()));
  if (errors.length) return { error: `Ничего не изменено. ${errors.slice(0, 5).join("; ")}${errors.length > 5 ? ` и ещё ${errors.length - 5}` : ""}` };
  if (!updates.length) return { error: "В файле нет строк с артикулами" };
  const missing: string[] = [];
  const touched = new Set<number>();
  await db.transaction(async (tx) => {
    for (const u of updates) {
      const { sku, ...patch } = u;
      const [v] = await tx.update(schema.variant).set(patch).where(eq(schema.variant.sku, sku)).returning({ productId: schema.variant.productId });
      if (v) touched.add(v.productId); else missing.push(sku);
    }
    // товар продаётся, если у какого-то варианта есть цена; иначе «цена уточняется»
    for (const id of touched) await syncPricePending(tx, id);
  });
  await audit(admin.email, "catalog.import", file.name.slice(0, 120), { rows: updates.length, missing: missing.slice(0, 20) });
  await after();
  return { ok: `Обновлено вариантов: ${updates.length - missing.length}${missing.length ? `. Не найдены артикулы: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}` : ""}` };
}
