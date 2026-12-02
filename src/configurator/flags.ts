/**
 * CONFIGURATOR_3D: переключатель «Фото / 3D» (рельеф из фото-слоёв, ReliefRenderer).
 * По умолчанию выключен: в примерочной только фото модели.
 * Включить: NEXT_PUBLIC_CONFIGURATOR_3D=true при сборке.
 */
export const CONFIGURATOR_3D: boolean = process.env.NEXT_PUBLIC_CONFIGURATOR_3D === "true";
