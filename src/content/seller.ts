/**
 * Сведения о продавце и условия магазина: один источник для подвала, страницы «Реквизиты»,
 * юр. документов, чеков и микроразметки. Неизвестное помечено TBD и заменяется данными заказчика.
 */
export const TBD = "[уточняется]";

export const isTbd = (v: string | null | undefined) => !v || v.includes(TBD);

export const SELLER = {
  /** Бренд на сайте */
  brand: "MEDFORM",
  /** Форма: ИП или ООО (по ТЗ ожидается ИП) */
  kind: "Индивидуальный предприниматель",
  /** ФИО предпринимателя полностью */
  fullName: TBD,
  /** Как продавец называется в документах: «ИП Иванов Иван Иванович» */
  shortName: `ИП ${TBD}`,
  inn: TBD,
  ogrnip: TBD,
  /** Адрес регистрации (юридический) */
  legalAddress: TBD,
  /** Адрес для писем и возвратов */
  postalAddress: TBD,
  email: TBD,
  phone: TBD,
  hours: "Пн-пт, 10:00-19:00 мск",
  bank: {
    name: TBD,
    bik: TBD,
    account: TBD,
    corrAccount: TBD,
  },
  /** Город продавца: для самовывоза и курьера по городу */
  city: TBD,
  /** Адрес самовывоза */
  pickupAddress: TBD,
} as const;

/** Редакция документов: меняется вместе с текстами, сохраняется в заказе (order.offer_version). */
export const LEGAL_VERSION = "2026-12-15";
export const LEGAL_DATE = "15 декабря 2026 г.";

/** Сроки по возвратам (закон «О защите прав потребителей», дистанционная торговля). */
export const RETURN_DAYS = 7;
export const CLAIM_DAYS = 10;

/**
 * Ручные способы получения. Значения по умолчанию; в админке переопределяются настройками
 * `delivery.self` и `delivery.city` (таблица setting) с теми же полями.
 */
export interface ManualDeliverySettings {
  self: { enabled: boolean; priceKop: number; address: string; note: string };
  city: { enabled: boolean; priceKop: number; city: string; note: string };
}

export const MANUAL_DELIVERY_DEFAULTS: ManualDeliverySettings = {
  self: { enabled: true, priceKop: 0, address: SELLER.pickupAddress, note: "Бесплатно, после звонка менеджера о готовности заказа" },
  city: { enabled: true, priceKop: 50_000, city: SELLER.city, note: "1-2 рабочих дня по городу продавца" },
};

/** Строки для страницы «Реквизиты» и подвала. */
export function requisiteRows(): [string, string][] {
  return [
    ["Продавец", SELLER.shortName],
    ["ИНН", SELLER.inn],
    ["ОГРНИП", SELLER.ogrnip],
    ["Адрес регистрации", SELLER.legalAddress],
    ["Почтовый адрес", SELLER.postalAddress],
    ["Телефон", SELLER.phone],
    ["Email", SELLER.email],
    ["Режим работы", SELLER.hours],
    ["Банк", SELLER.bank.name],
    ["БИК", SELLER.bank.bik],
    ["Расчётный счёт", SELLER.bank.account],
    ["Корреспондентский счёт", SELLER.bank.corrAccount],
  ];
}
