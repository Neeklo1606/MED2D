import { getCustomer } from "@/server/account/auth";
import { repeatLines } from "@/server/account/data";

export const dynamic = "force-dynamic";

/** Строки корзины для повтора заказа покупателя. */
export async function GET(_req: Request, { params }: { params: Promise<{ number: string }> }) {
  const c = await getCustomer();
  if (!c) return Response.json({ errors: { form: "Войдите в кабинет" } }, { status: 401 });
  const r = await repeatLines(c.email, (await params).number);
  if (!r) return Response.json({ errors: { form: "Заказ не найден" } }, { status: 404 });
  return Response.json(r);
}
