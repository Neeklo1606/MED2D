import type { MetadataRoute } from "next";
import { PRODUCTS } from "@/catalog/data";
import { LEGAL_DOCS } from "@/content/legal";
import { abs } from "@/lib/seo";
import { productImages } from "@/shop/ProductImage";

export const dynamic = "force-dynamic";

/** Слаги, снятые с публикации в админке (product.published = false). Без БД берём весь каталог. */
async function hiddenSlugs(): Promise<Set<string>> {
  if (!process.env.DATABASE_URL) return new Set();
  try {
    const { db, schema } = await import("@/server/db");
    const { eq } = await import("drizzle-orm");
    const rows = await db.select({ slug: schema.product.slug }).from(schema.product).where(eq(schema.product.published, false));
    return new Set(rows.map((r) => r.slug));
  } catch {
    return new Set();
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const hidden = await hiddenSlugs();
  const page = (path: string, priority: number, changeFrequency: "daily" | "weekly" | "monthly" | "yearly" = "weekly") => ({ url: abs(path), lastModified: now, changeFrequency, priority });
  return [
    page("/", 1, "daily"),
    page("/catalog", 0.9, "daily"),
    ...PRODUCTS.filter((p) => !hidden.has(p.slug)).map((p) => ({ ...page(`/product/${p.slug}`, 0.8), images: productImages(p).map((i) => abs(i.url)) })),
    page("/faq", 0.6, "monthly"),
    page("/buyers", 0.5, "monthly"),
    page("/about", 0.5, "monthly"),
    page("/contacts", 0.5, "monthly"),
    page("/team-order", 0.5, "monthly"),
    ...LEGAL_DOCS.map((d) => page(`/legal/${d.slug}`, 0.3, "yearly")),
  ];
}
