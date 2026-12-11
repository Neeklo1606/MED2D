import "server-only";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { MANUAL_DELIVERY_DEFAULTS } from "@/content/seller";
import { db, hasDb, schema } from "./db";

/**
 * Настройки магазина (таблица setting, ключ -> jsonb). Редактируются в админке /admin/settings.
 * Реквизиты (seller.requisites) читают юридические страницы и подвал (этап 7).
 */
const str = (max = 300) => z.string().trim().max(max).default("");

export const settingSchemas = {
  contacts: z.object({
    phones: z.array(z.string().trim().max(40)).max(5).default([]),
    email: str(120),
    address: str(300),
    hours: str(120),
  }),
  socials: z.object({
    telegram: str(200),
    whatsapp: str(200),
    vk: str(200),
    max: str(200),
    instagram: str(200),
  }),
  "seller.requisites": z.object({
    pending: z.boolean().default(true),
    name: str(200),
    inn: str(12),
    ogrn: str(15),
    kpp: str(9),
    legalAddress: str(300),
    bank: str(200),
    bik: str(9),
    account: str(20),
    corrAccount: str(20),
  }),
  "notify.emails": z.array(z.string().trim().email("Неверный email").max(120)).max(10).default([]),
  "telegram.chatId": z.string().trim().max(40).default(""),
  "telegram.sendContacts": z.boolean().default(false),
  /** Самовывоз и курьер по городу (оформление заказа читает их через manualDeliverySettings). */
  "delivery.self": z.object({
    enabled: z.boolean().default(MANUAL_DELIVERY_DEFAULTS.self.enabled),
    priceKop: z.number().int().min(0).max(10_000_000).default(MANUAL_DELIVERY_DEFAULTS.self.priceKop),
    address: str(300),
    note: z.string().trim().max(200).default(MANUAL_DELIVERY_DEFAULTS.self.note),
  }),
  "delivery.city": z.object({
    enabled: z.boolean().default(MANUAL_DELIVERY_DEFAULTS.city.enabled),
    priceKop: z.number().int().min(0).max(10_000_000).default(MANUAL_DELIVERY_DEFAULTS.city.priceKop),
    city: str(80),
    note: z.string().trim().max(200).default(MANUAL_DELIVERY_DEFAULTS.city.note),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type Settings = { [K in SettingKey]: z.output<(typeof settingSchemas)[K]> };

const EMPTY: Record<SettingKey, unknown> = {
  contacts: {}, socials: {}, "seller.requisites": {}, "notify.emails": [], "telegram.chatId": "", "telegram.sendContacts": false,
  "delivery.self": {}, "delivery.city": {},
};

function parse<K extends SettingKey>(key: K, raw: unknown): Settings[K] {
  const r = settingSchemas[key].safeParse(raw ?? EMPTY[key]);
  return (r.success ? r.data : settingSchemas[key].parse(EMPTY[key])) as Settings[K];
}

export async function getSettings(): Promise<Settings> {
  const keys = Object.keys(settingSchemas) as SettingKey[];
  const rows = hasDb() ? await db.select().from(schema.setting).where(inArray(schema.setting.key, keys)) : [];
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(keys.map((k) => [k, parse(k, map.get(k))])) as Settings;
}

export async function saveSetting<K extends SettingKey>(key: K, value: Settings[K]) {
  await db.insert(schema.setting).values({ key, value }).onConflictDoUpdate({ target: schema.setting.key, set: { value } });
}
