import { addressSchema } from "@/lib/account";
import { fieldErrors } from "@/lib/checkout";
import { getCustomer } from "@/server/account/auth";
import { addAddress, deleteAddress } from "@/server/account/data";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const c = await getCustomer();
  if (!c) return Response.json({ errors: { form: "Войдите в кабинет" } }, { status: 401 });
  const parsed = addressSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ errors: fieldErrors(parsed.error) }, { status: 422 });
  if (!(await addAddress(c.id, parsed.data))) return Response.json({ errors: { form: "Можно сохранить до 10 адресов" } }, { status: 422 });
  return Response.json({ ok: true }, { status: 201 });
}

export async function DELETE(req: Request) {
  const c = await getCustomer();
  if (!c) return Response.json({ errors: { form: "Войдите в кабинет" } }, { status: 401 });
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return Response.json({ errors: { form: "Неверный адрес" } }, { status: 400 });
  await deleteAddress(c.id, id);
  return Response.json({ ok: true });
}
