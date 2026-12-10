/**
 * Сведения о продавце и условия магазина: один источник для подвала, страницы «Реквизиты»,
 * юр. документов, чеков и микроразметки. Неизвестное помечено TBD и заменяется данными заказчика.
 */
export const TBD = "[уточняется]";

export const isTbd = (v: string | null | undefined) => !v || v.includes(TBD);

/** Сведения о продавце. Статика ниже: запасные значения; на витрине их перекрывают настройки из админки (getSeller). */
export interface Seller {
  brand: string;
  kind: string;
  fullName: string;
  shortName: string;
  inn: string;
  ogrnip: string;
  /** КПП: только у ООО, пустая строка, если не задан */
  kpp: string;
  legalAddress: string;
  postalAddress: string;
  email: string;
  phone: string;
  hours: string;
  bank: { name: string; bik: string; account: string; corrAccount: string };
  city: string;
  pickupAddress: string;
  /** Ссылки на профили (соцсети, мессенджеры) для sameAs */
  sameAs: string[];
  /** Реквизиты ещё не подтверждены: на сайте показываем пометку «будут добавлены» */
  requisitesPending: boolean;
}

export const SELLER: Seller = {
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
  kpp: "",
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
  sameAs: [],
  requisitesPending: true,
};

/** Настройки из админки, нужные витрине (структурно совместимы с Settings из server/settings). */
export interface SellerSettingsInput {
  contacts?: Partial<{ phones: string[]; email: string; address: string; hours: string }>;
  socials?: Partial<Record<string, string>>;
  "seller.requisites"?: Partial<{
    pending: boolean; name: string; inn: string; ogrn: string; kpp: string;
    legalAddress: string; bank: string; bik: string; account: string; corrAccount: string;
  }>;
}

const filled = (v: string | null | undefined): v is string => typeof v === "string" && v.trim() !== "" && !isTbd(v);
const pick = (v: string | null | undefined, fallback: string) => (filled(v) ? v.trim() : fallback);

/**
 * Сведения о продавце: непустые поля из настроек админки поверх запасных значений base.
 * Чистая функция, без БД: её вызывает getSeller() на сервере и юнит-тесты.
 */
export function mergeSeller(base: Seller, settings: SellerSettingsInput | null | undefined): Seller {
  const c = settings?.contacts ?? {};
  const r = settings?.["seller.requisites"] ?? {};
  const name = (r.name ?? "").trim();
  const isLlc = /^(ООО|АО|ПАО|ЗАО|ОАО)\s/i.test(name) || /^Общество\s/i.test(name);
  const fullName = !name ? base.fullName : name.replace(/^ИП\s+/i, "").replace(/^Индивидуальный предприниматель\s+/i, "");
  const shortName = !name ? base.shortName : isLlc || /^ИП\s/i.test(name) ? name : `ИП ${fullName}`;
  const address = pick(c.address, "");
  const phone = (c.phones ?? []).map((x) => x.trim()).find(filled);
  const social = Object.values(settings?.socials ?? {}).map((x) => (x ?? "").trim()).filter((x) => /^https:\/\/\S+$/.test(x));
  const merged: Seller = {
    ...base,
    kind: name && isLlc ? "Юридическое лицо" : base.kind,
    fullName,
    shortName,
    inn: pick(r.inn, base.inn),
    ogrnip: pick(r.ogrn, base.ogrnip),
    kpp: pick(r.kpp, base.kpp),
    legalAddress: pick(r.legalAddress, base.legalAddress),
    postalAddress: address || base.postalAddress,
    pickupAddress: address || base.pickupAddress,
    email: pick(c.email, base.email),
    phone: phone ?? base.phone,
    hours: pick(c.hours, base.hours),
    bank: {
      name: pick(r.bank, base.bank.name),
      bik: pick(r.bik, base.bank.bik),
      account: pick(r.account, base.bank.account),
      corrAccount: pick(r.corrAccount, base.bank.corrAccount),
    },
    sameAs: [...new Set([...base.sameAs, ...social])],
    requisitesPending: base.requisitesPending,
  };
  merged.requisitesPending = (r.pending ?? true) || isTbd(merged.inn);
  return merged;
}

/** Подпись ОГРН: 13 цифр у юрлица, 15 у ИП. */
export const ogrnLabel = (s: Pick<Seller, "ogrnip">) => (s.ogrnip.replace(/\D/g, "").length === 13 ? "ОГРН" : "ОГРНИП");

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
  self: { enabled: true, priceKop: 0, address: SELLER.pickupAddress, note: "Заберите после звонка менеджера о готовности заказа" },
  city: { enabled: true, priceKop: 50_000, city: SELLER.city, note: "1-2 рабочих дня по городу продавца" },
};

/** Строки для страницы «Реквизиты» и подвала. */
export function requisiteRows(seller: Seller = SELLER): [string, string][] {
  const s = seller;
  return [
    ["Продавец", s.shortName],
    ["ИНН", s.inn],
    [ogrnLabel(s), s.ogrnip],
    ...(s.kpp ? [["КПП", s.kpp] as [string, string]] : []),
    ["Адрес регистрации", s.legalAddress],
    ["Почтовый адрес", s.postalAddress],
    ["Телефон", s.phone],
    ["Email", s.email],
    ["Режим работы", s.hours],
    ["Банк", s.bank.name],
    ["БИК", s.bank.bik],
    ["Расчётный счёт", s.bank.account],
    ["Корреспондентский счёт", s.bank.corrAccount],
  ];
}
