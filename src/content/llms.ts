/**
 * /llms.txt и /llms-full.txt (llmstxt.org): краткое фактическое описание магазина для ИИ-ассистентов
 * (Яндекс Нейро/Алиса, ChatGPT, Perplexity, Claude). Собирается из тех же источников, что и сайт.
 */
import { COLLECTION } from "@/catalog/naming";
import { COLORS, PRODUCTS, formatRub } from "@/catalog/data";
import { APP_URL } from "@/lib/env";
import { FAQ } from "./faq";
import { legalDocs } from "./legal";
import { productInfo } from "./product-facts";
import { CLAIM_DAYS, isTbd, ogrnLabel, RETURN_DAYS, SELLER, type Seller } from "./seller";

const u = (path: string) => `${APP_URL.replace(/\/$/, "")}${path}`;
const known = (label: string, v: string) => (isTbd(v) ? [] : [`- ${label}: ${v}`]);

function productLine(slug: string) {
  const p = PRODUCTS.find((x) => x.slug === slug)!;
  const f = productInfo(p);
  const price = p.priceRub === null ? "цена уточняется" : formatRub(p.priceRub);
  return `- [${f.fullName}](${u(`/product/${slug}`)}): ${f.description.replace(/\s+/g, " ")} Цвета: ${p.colors.map((c) => COLORS[c]?.name).join(", ")}. ${price}.`;
}

/** Цвета медицинских костюмов: по текущему каталогу (анорак), а не списком в тексте. */
const suitColors = () => (PRODUCTS.find((p) => p.slug === "anorak")?.colors ?? []).map((c) => COLORS[c]?.name ?? c).join(", ");

export function llmsTxt(seller: Seller = SELLER): string {
  return [
    "# MEDFORM",
    "",
    "> MEDFORM (Medicine inside): интернет-магазин медицинской одежды унисекс в России. Хирургические рубашки анорак, брюки джоггеры, медицинские халаты, шапочки, докерки, сабо и аксессуары. Онлайн-примерочная: комплект можно собрать и посмотреть на женской и мужской модели в шести цветах. Доставка СДЭКом по России и странам СНГ, оплата картой онлайн или через СБП.",
    "",
    "Ключевые факты:",
    `- Первая коллекция ${COLLECTION.full} (от латинского «кости»): анорак SCAPULA, джоггеры FEMUR, халат COLUMNA, докерка TEMPORALE.`,
    "- Лекала унисекс: одна модель подходит мужчинам и женщинам.",
    `- Цвета медицинских костюмов: ${suitColors()}.`,
    "- Уход за костюмами: машинная стирка до 40 °C, лёгкая глажка.",
    "- Доставка: СДЭКом по всей России и странам СНГ (пункт выдачи или курьер), курьер по городу продавца, самовывоз. Стоимость и сроки рассчитываются при оформлении.",
    "- Оплата: банковская карта (Мир, Visa, Mastercard) или СБП через ЮKassa, чек по 54-ФЗ на email; либо после звонка менеджера.",
    `- Возврат: ${RETURN_DAYS} дней после получения по общим правилам, обратную доставку товара надлежащего качества оплачивает покупатель, деньги возвращаются в течение 10 календарных дней с требования; претензии рассматриваются ${CLAIM_DAYS} дней.`,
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
    const f = productInfo(p);
    return [
      `### ${f.fullName}`,
      `Страница: ${u(`/product/${p.slug}`)}`,
      `Цена: ${p.priceRub === null ? "уточняется" : formatRub(p.priceRub)}`,
      `Цвета: ${p.colors.map((c) => COLORS[c]?.name).join(", ")}`,
      `Размеры: ${f.sizes}`,
      f.description,
      ...f.features.map((x) => `- ${x}`),
      `Состав: ${f.composition ?? "уточняется у фабрики"}`,
      `Уход: ${f.care ?? "уточняется"}`,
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
