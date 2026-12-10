import "server-only";
import { cache } from "react";
import { mergeSeller, SELLER, type Seller } from "@/content/seller";
import { hasDb } from "./db";
import { getSettings } from "./settings";

/**
 * Сведения о продавце для витрины: настройки из админки (/admin/settings) поверх SELLER.
 * Один запрос к БД на рендер; без БД или при ошибке чтения возвращает SELLER.
 */
export const getSeller = cache(async (): Promise<Seller> => {
  if (!hasDb()) return SELLER;
  try {
    return mergeSeller(SELLER, await getSettings());
  } catch (e) {
    console.error("[seller] settings read failed, using defaults", e);
    return SELLER;
  }
});
