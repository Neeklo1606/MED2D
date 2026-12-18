import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/** Файлы из админки: UPLOADS_DIR (в Docker том /app/media), отдаются маршрутом /media/... */
export const uploadsDir = () => path.resolve(process.env.UPLOADS_DIR ?? "./uploads");
export const MEDIA_PREFIX = "/media/";
export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const ACCEPT = /^image\/(jpeg|png|webp|avif|heic|heif)$/;

/** Безопасный путь файла внутри UPLOADS_DIR по сегментам URL; null при попытке выйти наружу. */
export function resolveMediaPath(segments: string[]) {
  if (!segments.length || segments.some((s) => !/^[a-z0-9][a-z0-9._-]*$/i.test(s) || s.includes(".."))) return null;
  const root = uploadsDir();
  const full = path.resolve(root, ...segments);
  return full.startsWith(root + path.sep) ? full : null;
}

/** Фото товара: поворот по EXIF, до 1600 px по большей стороне, WebP q82. */
export async function saveProductImage(file: File, productId: number) {
  if (!ACCEPT.test(file.type)) throw new Error("Нужен JPEG, PNG, WebP или AVIF");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Файл больше 12 МБ");
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(Buffer.from(await file.arrayBuffer()))
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
  const name = `${productId}-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}.webp`;
  const dir = path.join(uploadsDir(), "products");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), data);
  return { url: `${MEDIA_PREFIX}products/${name}`, w: info.width, h: info.height };
}

/** Кадр обзора 360: квадрат 800×800 на белом (вещь целиком), WebP q78. dir — папка набора внутри products/. */
export async function saveSpinFrame(file: File, dir: string, index: number) {
  if (!ACCEPT.test(file.type)) throw new Error("Нужен JPEG, PNG, WebP или AVIF");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Файл больше 12 МБ");
  if (!/^spin-[a-z0-9-]+$/.test(dir)) throw new Error("Неверная папка набора");
  const sharp = (await import("sharp")).default;
  const data = await sharp(Buffer.from(await file.arrayBuffer()))
    .rotate()
    .resize({ width: 800, height: 800, fit: "contain", background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 78 })
    .toBuffer();
  const name = `${String(index).padStart(2, "0")}.webp`;
  const full = path.join(uploadsDir(), "products", dir);
  await mkdir(full, { recursive: true });
  await writeFile(path.join(full, name), data);
  return { url: `${MEDIA_PREFIX}products/${dir}/${name}`, w: 800, h: 800 };
}

export async function removeUpload(url: string) {
  if (!url.startsWith(MEDIA_PREFIX)) return;
  const p = resolveMediaPath(url.slice(MEDIA_PREFIX.length).split("/"));
  if (p) await unlink(p).catch(() => {});
}
