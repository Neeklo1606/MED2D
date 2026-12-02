/**
 * CONFIGURATOR_3D: переключатель «Фото / 3D» в примерочной (3D-манекен на three.js).
 * По умолчанию включён; по умолчанию показывается фото-модель, three.js и GLB грузятся
 * только когда пользователь выбрал 3D (или открыл ссылку с ?v=3d).
 * Убрать 3D совсем: NEXT_PUBLIC_CONFIGURATOR_3D=false при сборке.
 */
export const CONFIGURATOR_3D: boolean = process.env.NEXT_PUBLIC_CONFIGURATOR_3D !== "false";
