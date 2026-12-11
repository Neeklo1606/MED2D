import { headers } from "next/headers";
import { z } from "zod";
import { fieldErrors } from "@/lib/checkout";
import { teamOrderSchema } from "@/lib/team-order";
import { db, schema } from "@/server/db";
import { notify } from "@/server/notify";
import { clientIp, rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

const questionSchema = z.object({
  kind: z.enum(["question", "size"]),
  name: z.string().trim().min(2, "Введите имя").max(80),
  contact: z.string().trim().min(5, "Укажите телефон или email").max(120),
  message: z.string().trim().min(3, "Напишите вопрос").max(2000),
  consentPd: z.literal(true, { message: "Нужно согласие на обработку персональных данных" }),
  website: z.string().max(200).optional().default(""),
});

const leadSchema = z.discriminatedUnion("kind", [questionSchema, teamOrderSchema]);

function leadData(p: z.infer<typeof leadSchema>): Record<string, string> {
  if (p.kind === "team") {
    return {
      organisation: p.organisation, name: p.name, phone: p.phone, email: p.email, quantity: String(p.quantity),
      colors: p.colors.join(", "), comment: p.comment,
    };
  }
  return { name: p.name, contact: p.contact, message: p.message };
}

export async function POST(req: Request) {
  if (!rateLimit(`lead:${clientIp(await headers())}`, 5, 10 * 60_000)) {
    return Response.json({ errors: { form: "Слишком много сообщений подряд. Попробуйте через 10 минут." } }, { status: 429 });
  }
  const body = await req.json().catch(() => null);
  if (body && typeof body === "object" && !("kind" in body)) (body as Record<string, unknown>).kind = "question";
  const parsed = leadSchema.safeParse(body);
  if (!parsed.success) return Response.json({ errors: fieldErrors(parsed.error) }, { status: 422 });
  // honeypot: поле видят только боты; ответ без подробностей
  if (parsed.data.website) return Response.json({ errors: { form: "Не удалось отправить. Позвоните нам или напишите на почту." } }, { status: 422 });
  const { kind } = parsed.data;
  const data = leadData(parsed.data);
  try {
    const id = await db.transaction(async (tx) => {
      const [l] = await tx.insert(schema.lead).values({ kind, data, consentPdAt: new Date() }).returning({ id: schema.lead.id });
      await notify("lead.created", { lead: { leadId: l.id, kind, data } }, tx);
      return l.id;
    });
    return Response.json({ ok: true, id }, { status: 201 });
  } catch (e) {
    console.error("[leads] save failed", e);
    return Response.json({ errors: { form: "Не удалось отправить. Попробуйте ещё раз через минуту." } }, { status: 500 });
  }
}
