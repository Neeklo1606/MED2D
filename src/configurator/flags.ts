/**
 * CONFIGURATOR_3D: 3D-манекен в примерочной (three.js, переключатель «3D / Фото»).
 * По умолчанию выключен: примерочная показывает готовые фото образов (public/looks).
 * Код 3D сохранён; включить: NEXT_PUBLIC_CONFIGURATOR_3D=true при сборке.
 */
export const CONFIGURATOR_3D: boolean = process.env.NEXT_PUBLIC_CONFIGURATOR_3D === "true";
