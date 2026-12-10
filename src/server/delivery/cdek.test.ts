import { describe, expect, it } from "vitest";
import { cdekFromEnv, createCdekClient, daysLabel, parsePoints, parseTariffs } from "./cdek";
import { cdekProvider, manualOptions } from "../providers/delivery";
import { MANUAL_DELIVERY_DEFAULTS } from "@/content/seller";

const TARIFFS = {
  tariff_codes: [
    { tariff_code: 136, tariff_name: "Посылка склад-склад", delivery_mode: 4, delivery_sum: 345.5, period_min: 2, period_max: 3 },
    { tariff_code: 234, tariff_name: "Экономичная посылка склад-склад", delivery_mode: 4, delivery_sum: 290, period_min: 4, period_max: 6, calendar_min: 5, calendar_max: 8 },
    { tariff_code: 137, tariff_name: "Посылка склад-дверь", delivery_mode: 3, delivery_sum: 520, period_min: 2, period_max: 3 },
    { tariff_code: 62, tariff_name: "Магистральный экспресс склад-склад", delivery_mode: 4, delivery_sum: 100, period_min: 3, period_max: 5 },
    { tariff_code: 368, tariff_name: "Посылка склад-постамат", delivery_mode: 7, delivery_sum: 200, period_min: 2, period_max: 3 },
  ],
};

function mockFetch(routes: Record<string, unknown>, log: string[] = []) {
  return (async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    log.push(`${init?.method ?? "GET"} ${u.pathname}${u.search}`);
    const hit = Object.entries(routes).find(([k]) => u.pathname.endsWith(k));
    if (!hit) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(hit[1]), { status: 200 });
  }) as unknown as typeof fetch;
}

describe("CDEK", () => {
  it("parses tariffs: cheapest parcel tariff per mode, prices to kopecks", () => {
    const t = parseTariffs(TARIFFS);
    expect(t.pvz).toEqual({ tariffCode: 234, name: "Экономичная посылка склад-склад", priceKop: 29_000, daysMin: 5, daysMax: 8 });
    expect(t.door).toEqual({ tariffCode: 137, name: "Посылка склад-дверь", priceKop: 52_000, daysMin: 2, daysMax: 3 });
  });

  it("falls back to non-parcel tariffs and tolerates garbage", () => {
    expect(parseTariffs({ tariff_codes: [{ tariff_code: 62, tariff_name: "x", delivery_mode: 4, delivery_sum: 100.25, period_min: 1, period_max: 2 }] }).pvz?.priceKop).toBe(10_025);
    expect(parseTariffs({ errors: [{ code: "x" }] })).toEqual({ pvz: null, door: null });
    expect(parseTariffs(null)).toEqual({ pvz: null, door: null });
    expect(parseTariffs({ tariff_codes: [{ tariff_code: 1, delivery_mode: 4, delivery_sum: "abc" }] }).pvz).toBeNull();
  });

  it("parses pickup points", () => {
    const pts = parsePoints([{ code: "MSK123", name: "На Тверской", work_time: "Пн-Вс 10-21", type: "PVZ", location: { address: "Тверская ул., 1", city: "Москва" } }, { bad: true }]);
    expect(pts).toEqual([{ code: "MSK123", name: "На Тверской", address: "Тверская ул., 1", workTime: "Пн-Вс 10-21", type: "PVZ" }]);
  });

  it("client: OAuth token is cached, city resolved, tariff list requested", async () => {
    const log: string[] = [];
    const client = createCdekClient({
      clientId: "id", clientSecret: "secret", fromCityCode: 44, base: "https://api.edu.cdek.ru",
      fetch: mockFetch({ "/oauth/token": { access_token: "tok", expires_in: 3600 }, "/location/cities": [{ code: 137, city: "Санкт-Петербург" }], "/calculator/tarifflist": TARIFFS }, log),
    });
    const provider = cdekProvider(client);
    const opts = await provider.quote({ city: "Санкт-Петербург", itemsTotalKop: 640_000, weightG: 800 });
    expect(opts.map((o) => [o.id, o.priceKop, o.note])).toEqual([["pickup", 29_000, "5-8 дней"], ["courier", 52_000, "2-3 дня"]]);
    expect(opts[0].needsPvz).toBe(true);
    await provider.quote({ city: "санкт-петербург", itemsTotalKop: 640_000, weightG: 800 });
    expect(log.filter((l) => l.includes("oauth"))).toHaveLength(1);
    expect(log.filter((l) => l.includes("cities"))).toHaveLength(1);
    expect(log[0]).toBe("POST /v2/oauth/token");
  });

  it("provider falls back to manager option on API failure", async () => {
    const client = createCdekClient({ clientId: "id", clientSecret: "bad", fromCityCode: 44, fetch: mockFetch({}) });
    const opts = await cdekProvider(client).quote({ city: "Казань", itemsTotalKop: 1, weightG: 400 });
    expect(opts.map((o) => o.id)).toEqual(["manual"]);
  });

  it("env: no keys = no client; test mode uses edu API", () => {
    expect(cdekFromEnv({} as NodeJS.ProcessEnv)).toBeNull();
    expect(cdekFromEnv({ CDEK_CLIENT_ID: "a", CDEK_CLIENT_SECRET: "b", CDEK_TEST: "true" } as unknown as NodeJS.ProcessEnv)).not.toBeNull();
  });

  it("manual options: self pickup and city courier from settings", () => {
    const opts = manualOptions(MANUAL_DELIVERY_DEFAULTS, "Москва");
    expect(opts.map((o) => o.id)).toEqual(["city", "self"]);
    const s = { ...MANUAL_DELIVERY_DEFAULTS, city: { ...MANUAL_DELIVERY_DEFAULTS.city, city: "Москва", priceKop: 40_000 } };
    expect(manualOptions(s, "г. Москва")[0]).toMatchObject({ id: "city", priceKop: 40_000 });
    expect(manualOptions(s, "Казань").map((o) => o.id)).toEqual(["self"]);
    expect(daysLabel(1, 1)).toBe("1 день");
  });
});
