import { readFile } from "node:fs/promises";
import { resolveMediaPath } from "@/server/uploads";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", avif: "image/avif" };

/** Загруженные в админке файлы. Имена уникальны, поэтому кеш вечный. */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const segs = (await params).path;
  const file = resolveMediaPath(segs);
  const type = TYPES[segs.at(-1)?.split(".").pop()?.toLowerCase() ?? ""];
  if (!file || !type) return new Response("Not found", { status: 404 });
  try {
    const data = await readFile(file);
    return new Response(new Uint8Array(data), {
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
