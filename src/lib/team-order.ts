import { z } from "zod";

/** Заявка «Заказ на отделение» (клиника, отделение): общая схема формы и API. */
export const teamOrderSchema = z.object({
  kind: z.literal("team"),
  organisation: z.string().trim().min(2, "Укажите организацию или отделение").max(160),
  name: z.string().trim().min(2, "Введите имя контактного лица").max(80),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^\d+]/g, ""))
    .refine((v) => /^\+?\d{10,15}$/.test(v), "Введите телефон, например +7 900 000-00-00"),
  email: z.string().trim().max(120).email("Проверьте email, например name@clinic.ru").or(z.literal("")).optional().default(""),
  quantity: z.coerce.number({ message: "Укажите количество" }).int("Целое число").min(5, "Заказ на отделение от 5 комплектов").max(5000, "Слишком много, напишите в комментарии"),
  colors: z.array(z.string().max(32)).max(12).default([]),
  comment: z.string().trim().max(2000).optional().default(""),
  consentPd: z.literal(true, { message: "Нужно согласие на обработку персональных данных" }),
  website: z.string().max(200).optional().default(""),
});
export type TeamOrderInput = z.input<typeof teamOrderSchema>;
