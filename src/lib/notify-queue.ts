// Cola de avisos de WhatsApp (§5.4): lo que no se pudo mandar porque el puente
// estaba caído se guarda y se reintenta cada minuto hasta 24 h. Nunca lanza.
import { prisma } from "@/lib/db";
import { bridgeSend } from "@/lib/whatsapp/bridge";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";

export const QUEUE_TTL_MS = 24 * 3600_000;
export const MAX_ATTEMPTS = 10;

/** Guarda un aviso pendiente. Devuelve true si se encoló. */
export async function enqueueNotification(event: string, phone: string, text: string): Promise<boolean> {
  try {
    await prisma.notificationQueue.create({
      data: { event, phone, text, expiresAt: new Date(Date.now() + QUEUE_TTL_MS) },
    });
    return true;
  } catch (e) {
    console.error("[notify-queue] no se pudo encolar:", e instanceof Error ? e.message : e);
    return false;
  }
}

/** Reintenta los pendientes (máx. 20 por ciclo). Devuelve cuántos salieron. */
export async function flushNotificationQueue(now = new Date()): Promise<{ sent: number; dropped: number }> {
  let sent = 0;
  let dropped = 0;
  try {
    const cfg = await getWhatsAppConfig();
    // Caducados: se borran.
    const expired = await prisma.notificationQueue.deleteMany({ where: { sentAt: null, expiresAt: { lt: now } } });
    dropped = expired.count;
    if (!cfg.enabled) return { sent, dropped };

    const pending = await prisma.notificationQueue.findMany({
      where: { sentAt: null, expiresAt: { gte: now }, attempts: { lt: MAX_ATTEMPTS } },
      orderBy: { id: "asc" },
      take: 20,
    });
    for (const item of pending) {
      const res = await bridgeSend(item.phone, item.text);
      if (res.ok) {
        await prisma.notificationQueue.update({ where: { id: item.id }, data: { sentAt: new Date(), lastError: "" } });
        sent++;
      } else {
        await prisma.notificationQueue.update({
          where: { id: item.id },
          data: { attempts: { increment: 1 }, lastError: (res.error || "sin conexión").slice(0, 200) },
        });
        // Si el puente no está conectado, no tiene sentido seguir con el lote.
        break;
      }
    }
  } catch (e) {
    console.error("[notify-queue] error:", e instanceof Error ? e.message : e);
  }
  return { sent, dropped };
}

const gQ = globalThis as unknown as { __posNotifyQueue?: { started: boolean; running: boolean } };
/** Bucle de reintento: cada 60 s. Idempotente. */
export function startNotifyQueueLoop(): void {
  const s = (gQ.__posNotifyQueue ??= { started: false, running: false });
  if (s.started) return;
  s.started = true;
  setInterval(async () => {
    if (s.running) return;
    s.running = true;
    try {
      await flushNotificationQueue();
    } finally {
      s.running = false;
    }
  }, 60_000);
  console.log("[notify-queue] bucle de reintento iniciado (cada 60 s)");
}
