import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bySlug, COLORS, formatRub, PRODUCTS } from "@/catalog/data";
import JsonLd from "@/components/JsonLd";
import { productFaq } from "@/content/faq";
import { productInfo } from "@/content/product-facts";
import { getField } from "@/content/registry";
import { breadcrumbLd, faqLd, pageMeta, productLd } from "@/lib/seo";
import ProductView from "@/shop/ProductView";
import { productImages } from "@/shop/ProductImage";
import { productSpecs } from "@/catalog/details";
import { typo } from "@/lib/typo";

export function generateStaticParams() { return PRODUCTS.map((p) => ({ slug: p.slug })); }

/** Обрезка description по границе слова. */
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, s.lastIndexOf(" ", n - 1)).replace(/[,.:;]$/, "")}...`);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = bySlug.get((await params).slug);
  if (!p) return {};
  const price = p.priceRub === null ? "" : `, ${formatRub(p.priceRub)}`;
  const desc = `${productInfo(p).description.replace(/\s+/g, " ")} ${p.colors.length > 1 ? "Цвета" : "Цвет"}: ${p.colors.map((c) => COLORS[c]?.name).join(", ")}${price}. Доставка СДЭКом по России и СНГ.`;
  return pageMeta({ title: `${p.title}: купить в MEDFORM${price}`, description: clip(desc, 200), path: `/product/${p.slug}`, image: { ...productImages(p)[0], alt: p.title } });
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = bySlug.get((await params).slug);
  if (!p) notFound();
  const info = productInfo(p);
  const varied = new Set(p.variants?.filter((v) => v.available && v.priceRub !== null).map((v) => v.priceRub)).size > 1;
  const priceText = p.priceRub === null ? "" : `${varied ? "от " : ""}${formatRub(p.priceRub)}`;
  const colors = p.colors.map((c) => COLORS[c]?.name ?? c);
  const sizes = info.sizes;
  // одна таблица на карточку: характеристики товара + общие факты, без повторов (материал = состав, размер = размерный ряд)
  const specs = productSpecs(p);
  // у безразмерных вещей строка «Размер» из характеристик подробнее («универсальный, регулируется завязкой»)
  const sizeSpec = specs.find(([k]) => k === "Размер")?.[1];
  const sizeRow = !p.sizes.length && sizeSpec ? sizeSpec : sizes;
  const specRows = specs.filter(([k]) => !(k === "Размеры" || k === "Размер" || (k === "Материал" && info.composition)));
  const factRows: [string, string][] = [
    ...specRows,
    ["Состав", info.composition ?? "уточняется"],
    ["Уход", info.care ?? "уточняется"],
    ["Размеры", sizeRow],
    [colors.length > 1 ? "Цвета" : "Цвет", colors.join(", ")],
    ["Цена", p.soldOut ? "нет в наличии" : p.priceRub === null ? "уточняется" : priceText],
    ["Производитель", p.manufacturer || "уточняется"],
    ["Страна", p.country || "уточняется"],
    ["Бренд", "MEDFORM"],
  ];
  const faq = productFaq({ title: p.title, category: p.category, priceRub: p.priceRub, priceText, soldOut: p.soldOut, sizes, hasSizes: p.sizes.length > 0, composition: info.composition, care: info.care });
  const crumbs = [{ name: getField("product.crumbs.home"), path: "/" }, { name: getField("product.crumbs.catalog"), path: "/catalog" }, { name: p.title, path: `/product/${p.slug}` }];
  return (
    <main className="mx-auto max-w-[1200px] px-5 pb-28 pt-3 md:px-10 md:pt-6 lg:pb-16">
      <JsonLd data={[
        productLd({ slug: p.slug, title: info.fullName, description: info.description, priceRub: p.priceRub, colors, images: productImages(p).map((i) => i.url), material: info.composition ?? undefined }),
        breadcrumbLd(crumbs),
        faqLd(faq),
      ]} />
      <nav aria-label="Хлебные крошки" className="mb-3 truncate text-[13px] text-muted">
        <Link href="/" className="-my-3 py-3 underline-offset-2 hover:underline">{crumbs[0].name}</Link> / <Link href="/catalog" className="-my-3 py-3 underline-offset-2 hover:underline">{crumbs[1].name}</Link> / <span className="text-ink" aria-current="page">{p.title}</span>
      </nav>
      <ProductView p={p} />

      {/* фактический текст обычным HTML: его читают поиск и ИИ-ассистенты без выполнения JS */}
      <section aria-labelledby="facts-title" className="mt-8 grid gap-3 lg:grid-cols-2" data-product-facts>
        <div className="rounded-[var(--radius-lg)] bg-surface p-5 md:p-6">
          <h2 id="facts-title" className="font-display text-lg font-black uppercase">О товаре</h2>
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed md:text-base" data-description>{typo(info.description)}</p>
          {/* те же пункты стоят в таблице характеристик рядом: список только если характеристик нет */}
          {info.features.length > 0 && !specs.length && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm md:text-base">{info.features.map((f) => <li key={f}>{f}</li>)}</ul>}
        </div>
        <dl className="divide-y divide-line rounded-[var(--radius-lg)] bg-surface px-5 text-sm md:px-6 md:text-base">
          {factRows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] md:grid-cols-[140px_minmax(0,1fr)] gap-3 py-3"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="pfaq-title" className="mt-3 rounded-[var(--radius-lg)] bg-surface">
        <h2 id="pfaq-title" className="px-5 pt-5 font-display text-lg font-black uppercase md:px-6">Вопросы и ответы</h2>
        <div className="divide-y divide-line">
          {faq.map((f) => (
            <details key={f.q} className="group px-5 md:px-6">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold">
                {typo(f.q)}<span aria-hidden className="text-xl transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="pb-4 text-sm text-muted md:text-base">{typo(f.a)}</p>
            </details>
          ))}
        </div>
        <p className="px-5 pb-3 text-sm md:px-6"><Link href="/faq" className="inline-flex min-h-11 items-center underline underline-offset-2">Все вопросы</Link></p>
      </section>
    </main>
  );
}
