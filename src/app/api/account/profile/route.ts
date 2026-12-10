import { profileSchema } from "@/lib/account";
import { fieldErrors } from "@/lib/checkout";
import { getCustomer } from "@/server/account/auth";
import { updateProfile } from "@/server/account/data";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const c = await getCustomer();
  if (!c) return Response.json({ errors: { form: "Войдите в кабинет" } }, { status: 401 });
  const parsed = profileSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ errors: fieldErrors(parsed.error) }, { status: 422 });
  await updateProfile(c.id, parsed.data);
  return Response.json({ ok: true });
}
