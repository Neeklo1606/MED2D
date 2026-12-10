import { DELIVERY_LABELS, type DeliveryMethod } from "@/lib/checkout";
import { isTbd, type ManualDeliverySettings } from "@/content/seller";
import { cdekFromEnv, daysLabel, type CdekClient, type PickupPoint } from "@/server/delivery/cdek";

export interface DeliveryOption {
  id: DeliveryMethod;
  label: string;
  /** null: стоимость сообщит менеджер */
  priceKop: number | null;
  note: string;
  /** нужен адрес доставки */
  needsAddress: boolean;
  /** нужен выбор ПВЗ из списка */
  needsPvz?: boolean;
}

export interface QuoteInput { city: string; itemsTotalKop: number; weightG: number }

/** Интерфейс доставки. Провайдер даёт свои способы, ручные (самовывоз, курьер по городу) добавляются из настроек. */
export interface DeliveryProvider {
  name: string;
  quote(input: QuoteInput): Promise<DeliveryOption[]>;
  pickupPoints?(city: string): Promise<PickupPoint[]>;
}

const managerOption: DeliveryOption = {
  id: "manual", label: DELIVERY_LABELS.manual, priceKop: null, needsAddress: true,
  note: "Стоимость и срок сообщит менеджер",
};

const none: DeliveryProvider = { name: "none", async quote() { return [managerOption]; } };

const MOCK_POINTS: PickupPoint[] = [
  { code: "TEST1", name: "Тестовый ПВЗ на Ленина", address: "ул. Ленина, 1", workTime: "Пн-Вс 10:00-21:00", type: "PVZ" },
  { code: "TEST2", name: "Тестовый ПВЗ у вокзала", address: "Привокзальная пл., 3", workTime: "Пн-Пт 09:00-20:00", type: "PVZ" },
];

const mock: DeliveryProvider = {
  name: "mock",
  async quote({ itemsTotalKop }) {
    const free = itemsTotalKop >= 1_000_000;
    return [
      { id: "pickup", label: DELIVERY_LABELS.pickup, priceKop: free ? 0 : 35_000, note: "2-4 дня, тестовый расчёт", needsAddress: false, needsPvz: true },
      { id: "courier", label: DELIVERY_LABELS.courier, priceKop: free ? 0 : 60_000, note: "1-3 дня, тестовый расчёт", needsAddress: true },
    ];
  },
  async pickupPoints(city) { return city.trim().length >= 2 ? MOCK_POINTS : []; },
};

export function cdekProvider(client: CdekClient): DeliveryProvider {
  return {
    name: "cdek",
    async quote({ city, weightG }) {
      if (city.trim().length < 2) {
        return [
          { id: "pickup", label: DELIVERY_LABELS.pickup, priceKop: null, note: "Укажите город, чтобы рассчитать стоимость", needsAddress: false, needsPvz: true },
          { id: "courier", label: DELIVERY_LABELS.courier, priceKop: null, note: "Укажите город, чтобы рассчитать стоимость", needsAddress: true },
        ];
      }
      try {
        const code = await client.cityCode(city);
        if (!code) return [{ ...managerOption, note: "Город не найден в СДЭК: стоимость сообщит менеджер" }];
        const t = await client.tariffs(code, weightG);
        const out: DeliveryOption[] = [];
        if (t.pvz) out.push({ id: "pickup", label: DELIVERY_LABELS.pickup, priceKop: t.pvz.priceKop, note: daysLabel(t.pvz.daysMin, t.pvz.daysMax), needsAddress: false, needsPvz: true });
        if (t.door) out.push({ id: "courier", label: DELIVERY_LABELS.courier, priceKop: t.door.priceKop, note: daysLabel(t.door.daysMin, t.door.daysMax), needsAddress: true });
        return out.length ? out : [managerOption];
      } catch (e) {
        console.error("[cdek] quote failed", e);
        return [managerOption];
      }
    },
    async pickupPoints(city) {
      const code = await client.cityCode(city);
      return code ? client.points(code) : [];
    },
  };
}

let cdekCached: DeliveryProvider | null | undefined;

export function deliveryProvider(): DeliveryProvider {
  const kind = process.env.DELIVERY_PROVIDER;
  if (kind === "mock") return mock;
  if (kind === "cdek") {
    if (cdekCached === undefined) {
      const client = cdekFromEnv();
      if (!client) console.warn("[delivery] DELIVERY_PROVIDER=cdek, но CDEK_CLIENT_ID/CDEK_CLIENT_SECRET не заданы: только ручные способы");
      cdekCached = client ? cdekProvider(client) : null;
    }
    return cdekCached ?? none;
  }
  return none;
}

const normCity = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/^(г\.|город)\s*/, "");

/** Самовывоз и курьер по городу с ценами из настроек. Курьер скрыт, если город покупателя известен и не совпадает. */
export function manualOptions(s: ManualDeliverySettings, city: string): DeliveryOption[] {
  const out: DeliveryOption[] = [];
  const cityKnown = !isTbd(s.city.city);
  if (s.city.enabled && (!cityKnown || !city.trim() || normCity(city) === normCity(s.city.city))) {
    out.push({ id: "city", label: DELIVERY_LABELS.city, priceKop: s.city.priceKop, needsAddress: true, note: cityKnown ? `${s.city.city}, ${s.city.note}` : s.city.note });
  }
  if (s.self.enabled) {
    out.push({ id: "self", label: DELIVERY_LABELS.self, priceKop: s.self.priceKop, needsAddress: false, note: isTbd(s.self.address) ? s.self.note : `${s.self.address}. ${s.self.note}` });
  }
  return out;
}

export async function deliveryOptions(input: QuoteInput, settings: ManualDeliverySettings, provider = deliveryProvider()): Promise<DeliveryOption[]> {
  return [...(await provider.quote(input)), ...manualOptions(settings, input.city)];
}
