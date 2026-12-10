/**
 * /llms.txt и /llms-full.txt (llmstxt.org): краткое фактическое описание магазина для ИИ-ассистентов
 * (Яндекс Нейро/Алиса, ChatGPT, Perplexity, Claude). Собирается из тех же источников, что и сайт.
 */
import { COLORS, PRODUCTS, formatRub } from "@/catalog/data";
import { APP_URL } from "@/lib/env";
import { FAQ } from "./faq";
import { legalDocs } from "./legal";
import { PRODUCT_FACTS } from "./product-facts";
import { CLAIM_DAYS, isTbd, ogrnLabel, RETURN_DAYS, SELLER, type Seller } from "./seller";

const u = (path: string) => `${APP_URL.replace(/\/$/, "")}${path}`;
const known = (label: string, v: string) => (isTbd(v) ? [] : [`- ${label}: ${v}`]);

function productLine(slug: string) {
  const p = PRODUCTS.find((x) => x.slug === slug)!;
  const f = PRODUCT_FACTS[slug];
  const price = p.priceRub === null ? "цена уточняется" : formatRub(p.priceRub);
  return `- [${f?.fullName ?? p.title}](${u(`/product/${slug}`)}): ${f?.description ?? p.short} Цвета: ${p.colors.map((c) => COLORS[c]?.name).join(", ")}. ${price}.`;
}

export function llmsTxt(seller: Seller = SELLER): string {
  return [
    "# MEDFORM",
    "",
    "> MEDFORM (Medicine inside): интернет-магазин медицинской одежды унисекс в России. Хирургические рубашки анорак, брюки джоггеры, медицинские халаты, шапочки, докерки, сабо и аксессуары. Онлайн-примерочная: комплект можно собрать и посмотреть на женской и мужской модели в шести цветах. Доставка СДЭК по России, оплата картой и через СБП.",
    "",
    "Ключевые факты:",
    "- Лекала унисекс: одна модель подходит мужчинам и женщинам.",
    "- Цвета медицинских костюмов: тёмно-синий, синий, изумрудный, тёмно-зелёный, голубой, розовый, белый.",
    "- Уход за костюмами: машинная стирка до 40 °C, лёгкая глажка.",
    "- Доставка: СДЭК в пункт выдачи или курьером по всей России, курьер по городу продавца, самовывоз.",
    "- Оплата: банковская карта (Мир, Visa, Mastercard) или СБП через ЮKassa, чек 54-ФЗ на email; либо после звонка менеджера.",
    `- Возврат: ${RETURN_DAYS} дней после получения по общим правилам, претензии рассматриваются ${CLAIM_DAYS} дней.`,
    "- Заказы для отделений и клиник: единый цвет, размеры на команду, счёт для юридического лица.",
    "- Регистрация для заказа не нужна.",
    "",
    "## Каталог",
    `- [Каталог и примерочная](${u("/catalog")}): все товары, выбор цвета и размера на модели.`,
    ...PRODUCTS.map((p) => productLine(p.slug)),
    "",
    "## Покупателям",
    `- [Частые вопросы](${u("/faq")}): размеры, уход, доставка, оплата, возврат, заказы для клиник.`,
    `- [Условия доставки и оплаты](${u("/legal/delivery")})`,
    `- [Возврат и обмен](${u("/legal/returns")})`,
    `- [Контакты](${u("/contacts")}): вопросы о размерах, наличии и заказах. ${seller.hours}.`,
    "",
    "## Документы",
    ...legalDocs(seller).map((d) => `- [${d.title}](${u(`/legal/${d.slug}`)}): ${d.description}`),
    "",
    "## Optional",
    `- [Полная версия для ИИ](${u("/llms-full.txt")}): характеристики всех товаров и ответы на вопросы.`,
    `- [О бренде](${u("/about")})`,
    "",
  ].join("\n");
}

export function llmsFullTxt(seller: Seller = SELLER): string {
  const products = PRODUCTS.flatMap((p) => {
    const f = PRODUCT_FACTS[p.slug];
    return [
      `### ${f?.fullName ?? p.title}`,
      `Страница: ${u(`/product/${p.slug}`)}`,
      `Цена: ${p.priceRub === null ? "уточняется" : formatRub(p.priceRub)}`,
      `Цвета: ${p.colors.map((c) => COLORS[c]?.name).join(", ")}`,
      `Размеры: ${f?.sizes ?? (p.sizes.join(", ") || "one size")}`,
      ...(f ? [f.description, ...f.features.map((x) => `- ${x}`), `Состав: ${isTbd(f.composition) ? "уточняется у фабрики" : f.composition}`, `Уход: ${f.care}`] : [p.short]),
      "",
    ];
  });
  return [
    llmsTxt(seller).split("## Каталог")[0].trimEnd(),
    "",
    "## Продавец",
    `- Бренд: ${seller.brand}`,
    ...known("Продавец", seller.shortName),
    ...known("ИНН", seller.inn),
    ...known(ogrnLabel(seller), seller.ogrnip),
    ...known("Телефон", seller.phone),
    ...known("Email", seller.email),
    `- Режим работы: ${seller.hours}`,
    `- Сайт: ${u("/")}`,
    "",
    "## Товары",
    "",
    ...products,
    "## Вопросы и ответы",
    "",
    ...FAQ.flatMap((f) => [`### ${f.q}`, f.a, ""]),
  ].join("\n");
}
