/** Ключ localStorage с выбором по cookies (баннер CookieBanner). */
export const CONSENT_KEY = "medform-consent";

/**
 * Скрипт в <head> до первой отрисовки: при сохранённом выборе прячет баннер стилем (html[data-consent]).
 * Баннер приходит в HTML с сервера и рисуется сразу, а не после гидратации: раньше он был LCP-элементом
 * и откладывал LCP на время загрузки JS.
 */
export const CONSENT_SCRIPT = `try{if(localStorage.getItem("${CONSENT_KEY}"))document.documentElement.setAttribute("data-consent","")}catch(e){}`;
