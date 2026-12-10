import { z } from "zod";

/** Схемы форм кабинета покупателя (клиент и сервер). */
export const emailSchema = z.object({ email: z.string().trim().max(120).email("Проверьте email, например name@mail.ru") });
export const loginSchema = emailSchema.extend({ code: z.string().trim().regex(/^\d{6}$/, "Код из 6 цифр") });

export const profileSchema = z.object({
  name: z.string().trim().max(80, "Слишком длинное имя").optional().default(""),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^\d+]/g, ""))
    .refine((v) => v === "" || /^\+?\d{10,15}$/.test(v), "Введите телефон, например +7 900 000-00-00")
    .optional()
    .default(""),
});

export const addressSchema = z.object({
  label: z.string().trim().max(40).optional().default(""),
  city: z.string().trim().min(2, "Укажите город").max(80),
  address: z.string().trim().min(5, "Укажите адрес или пункт выдачи").max(240),
});
