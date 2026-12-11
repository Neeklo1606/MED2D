export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // сброс пререндеренных при сборке страниц (см. api/health): запрос к себе, когда сервер уже слушает порт
  const port = process.env.PORT ?? "3000";
  setTimeout(() => { fetch(`http://127.0.0.1:${port}/api/health`).catch(() => {}); }, 2000).unref?.();
  if (!process.env.DATABASE_URL) return;
  const { bootstrap } = await import("./server/db/bootstrap");
  try {
    await bootstrap();
  } catch (e) {
    console.error("[db] bootstrap failed", e);
  }
  // очередь уведомлений: Telegram и письма с повторами
  const { startOutboxWorker } = await import("./server/notify");
  startOutboxWorker();
}
