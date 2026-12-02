/** Цена в копейках -> «1 234 ₽». Отдельно от схем заказа (zod), чтобы не тянуть их в общий код страниц. */
export const rub = (kop: number) => new Intl.NumberFormat("ru-RU").format(Math.round(kop / 100)) + " ₽";
