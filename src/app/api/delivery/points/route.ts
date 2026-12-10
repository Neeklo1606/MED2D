import { headers } from "next/headers";
import { deliveryProvider } from "@/server/providers/delivery";
import { clientIp, rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** Пункты выдачи СДЭК по городу для списка в оформлении. */
export async function GET(req: Request) {
  if (!rateLimit(`pvz:${clientIp(await headers())}`, 60, 60_000)) return Response.json({ points: [] }, { status: 429 });
  const city = (new URL(req.url).searchParams.get("city") ?? "").trim().slice(0, 80);
  const provider = deliveryProvider();
  if (city.length < 2 || !provider.pickupPoints) return Response.json({ points: [] });
  try {
    return Response.json({ points: await provider.pickupPoints(city) }, { headers: { "cache-control": "private, max-age=600" } });
  } catch (e) {
    console.error("[delivery] points failed", e);
    return Response.json({ points: [], error: "unavailable" }, { status: 503 });
  }
}
