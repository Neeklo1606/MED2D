import type { Metadata } from "next";
import { APP_URL } from "./env";
import { isTbd, RETURN_DAYS, SELLER, type Seller } from "@/content/seller";

export const SITE_NAME = "MEDFORM";
export const OG_IMAGE = { url: "/og/default.jpg", width: 1200, height: 630, alt: "MEDFORM: медицинская одежда унисекс" };
export const abs = (path: string) => new URL(path, APP_URL).toString();

/** Метаданные страницы: title, description, canonical, OpenGraph и Twitter с картинкой по умолчанию. */
export function pageMeta({ title, description, path, image, type = "website" }: { title: string; description: string; path: string; image?: { url: string; width?: number; height?: number; alt?: string }; type?: "website" | "article" }): Metadata {
  const img = image ?? OG_IMAGE;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type, locale: "ru_RU", siteName: SITE_NAME, title, description, url: path, images: [img] },
    twitter: { card: "summary_large_image", title, description, images: [img.url] },
  };
}

/** sameAs: профили бренда из env BRAND_SAME_AS (через запятую) плюс ссылки на соцсети из админки. */
export function sameAs(extra: readonly string[] = []): string[] {
  const env = (process.env.BRAND_SAME_AS ?? "").split(",");
  return [...new Set([...env, ...extra].map((s) => s.trim()).filter((s) => /^https:\/\//.test(s)))];
}

const known = (v: string) => (isTbd(v) ? undefined : v);

const DAYS: Record<string, string> = { пн: "Mo", вт: "Tu", ср: "We", чт: "Th", пт: "Fr", сб: "Sa", вс: "Su" };
/** «Пн-пт, 10:00-19:00 мск» (часы из админки) -> «Mo-Fr 10:00-19:00» для schema.org; не разобрали: undefined. */
export function openingHoursLd(hours: string): string | undefined {
  const m = /(пн|вт|ср|чт|пт|сб|вс)\s*[-–]\s*(пн|вт|ср|чт|пт|сб|вс)[^\d]*(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})/i.exec(hours);
  if (!m) return undefined;
  const t = (h: string, mm: string) => `${h.padStart(2, "0")}:${mm}`;
  return `${DAYS[m[1].toLowerCase()]}-${DAYS[m[2].toLowerCase()]} ${t(m[3], m[4])}-${t(m[5], m[6])}`;
}

export function organizationLd(seller: Seller = SELLER) {
  const S = seller;
  const links = sameAs(S.sameAs);
  return {
    "@context": "https://schema.org",
    "@type": ["Organization", "Store"],
    "@id": abs("/#org"),
    name: SITE_NAME,
    alternateName: "МЕДФОРМ",
    url: abs("/"),
    logo: abs("/icons/icon-512.png"),
    image: abs(OG_IMAGE.url),
    description: "Интернет-магазин медицинской одежды унисекс: хирургические рубашки анорак, брюки джоггеры, халаты, шапочки, сабо. Доставка СДЭКом по России и странам СНГ.",
    legalName: known(S.shortName),
    taxID: known(S.inn),
    email: known(S.email),
    telephone: known(S.phone),
    address: known(S.legalAddress) ? { "@type": "PostalAddress", streetAddress: S.legalAddress, addressCountry: "RU" } : { "@type": "PostalAddress", addressCountry: "RU" },
    openingHours: openingHoursLd(S.hours),
    currenciesAccepted: "RUB",
    paymentAccepted: "Банковская карта, СБП",
    areaServed: { "@type": "Country", name: "Россия" },
    sameAs: links.length ? links : undefined,
  };
}

export function websiteLd() {
  return { "@context": "https://schema.org", "@type": "WebSite", "@id": abs("/#site"), name: SITE_NAME, url: abs("/"), inLanguage: "ru-RU", publisher: { "@id": abs("/#org") } };
}

export function breadcrumbLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: abs(it.path) })),
  };
}

export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
  };
}

export function productLd(p: { slug: string; title: string; description: string; priceRub: number | null; colors: string[]; images: string[]; material?: string; sku?: string }) {
  const url = abs(`/product/${p.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    name: p.title,
    description: p.description,
    url,
    image: p.images.map(abs),
    sku: p.sku ?? `MF-${p.slug.toUpperCase()}`,
    brand: { "@type": "Brand", name: SITE_NAME },
    color: p.colors.join(", "),
    material: p.material,
    category: "Медицинская одежда",
    ...(p.priceRub !== null ? {
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "RUB",
        price: p.priceRub.toFixed(2),
        availability: "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition",
        seller: { "@id": abs("/#org") },
        hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy", applicableCountry: "RU", returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: RETURN_DAYS, returnMethod: "https://schema.org/ReturnByMail" },
        // shippingDetails не указываем: стоимость доставки считается при оформлении (СДЭК), без shippingRate разметка неполная
      },
    } : {}),
  };
}

/** JSON для <script type="application/ld+json">: экранирует «<», чтобы текст не закрыл тег. */
export const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
