import { llmsFullTxt } from "@/content/llms";
import { getSeller } from "@/server/seller";

// данные продавца из админки: пересборка раз в минуту вместо заморозки на сборке
export const revalidate = 60;

export async function GET() {
  return new Response(llmsFullTxt(await getSeller()), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
