/** Сумма в копейках -> «1 234 ₽». Отдельный модуль без zod: его импортируют клиентские компоненты корзины. */
export const rub = (kop: number) => new Intl.NumberFormat("ru-RU").format(Math.round(kop / 100)) + " ₽";
