// Bus interno de eventos de dominio (DISENO-MEJORAS-13 §0.2).
//
// Por qué se persiste y no solo se emite por SSE: el POS corre en equipos que
// se apagan. Un aviso ("producto llegó", "lote por vencer") no puede perderse
// porque el equipo estaba apagado; el loop de instrumentation.ts reprocesa lo
// pendiente al arrancar. Los consumidores son idempotentes: la marca de
// procesado se toma con un UPDATE condicional (solo un proceso gana el evento).
import { prisma } from '@/lib/prisma';
import { broadcast } from '@/lib/broadcast';

export type DomainEventName =
  | 'sale.created'
  | 'sale.refunded'
  | 'order.created'
  | 'order.received'
  | 'shift.closed'
  | 'stock.low'
  | 'stock.adjusted'
  | 'batch.expiring'
  | 'stock.suspect'
  | 'calendar.due';

const MAX_ATTEMPTS = 3;

export interface DomainEventRow {
  id: number;
  name: string;
}

export type DomainEventHandler = (
  payload: Record<string, unknown>,
  event: DomainEventRow
) => Promise<void> | void;

const handlers = new Map<string, DomainEventHandler[]>();
const wildcardHandlers: DomainEventHandler[] = [];

/** Registra un consumidor. '*' recibe todos los eventos. */
export function onDomainEvent(name: DomainEventName | '*', handler: DomainEventHandler) {
  if (name === '*') {
    wildcardHandlers.push(handler);
    return;
  }
  const list = handlers.get(name) ?? [];
  list.push(handler);
  handlers.set(name, list);
}

export function hasDomainConsumers(): boolean {
  return handlers.size > 0 || wildcardHandlers.length > 0;
}

/**
 * Persiste el evento, lo difunde por SSE y lo deja disponible para los
 * consumidores. Nunca lanza: un fallo del bus no debe tumbar la venta, el
 * cierre ni la recepción que lo originó ("las integraciones son opcionales y
 * degradables", principio 5 del documento).
 */
export async function emitDomainEvent(
  name: DomainEventName,
  payload: Record<string, unknown> = {}
): Promise<number | null> {
  try {
    const safePayload = JSON.stringify(payload ?? {});
    const row = await prisma.domainEvent.create({ data: { name, payload: safePayload } });
    broadcast(`domain:${name}`, { id: row.id, name, payload: payload ?? {}, createdAt: row.createdAt });
    return row.id;
  } catch (e) {
    console.error('[domain-events] no se pudo persistir', name, e instanceof Error ? e.message : e);
    return null;
  }
}

/** Lista de consumidores para un evento (propios + comodín). */
function handlersFor(name: string): DomainEventHandler[] {
  return [...(handlers.get(name) ?? []), ...wildcardHandlers];
}

/**
 * Procesa pendientes en orden de llegada. La marca optimista evita que dos
 * ejecuciones (o dos equipos con la misma BD) procesen el mismo evento.
 */
export async function processPendingDomainEvents(limit = 50): Promise<{ processed: number; failed: number }> {
  let processed = 0;
  let failed = 0;

  const pending = await prisma.domainEvent.findMany({
    where: { processedAt: null, attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { id: 'asc' },
    take: limit,
  });

  for (const ev of pending) {
    // Reclamo atómico: solo una ejecución ve count === 1.
    const claimed = await prisma.domainEvent.updateMany({
      where: { id: ev.id, processedAt: null },
      data: { processedAt: new Date() },
    });
    if (claimed.count !== 1) continue;

    try {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(ev.payload || '{}') as Record<string, unknown>;
      } catch {
        payload = {};
      }
      for (const handler of handlersFor(ev.name)) {
        await handler(payload, { id: ev.id, name: ev.name });
      }
      processed++;
    } catch (e) {
      const attempts = ev.attempts + 1;
      const lastError = e instanceof Error ? e.message : String(e);
      // Se devuelve a pendiente hasta agotar intentos; después queda como
      // procesado-con-error para que el loop no lo reintente para siempre.
      await prisma.domainEvent.update({
        where: { id: ev.id },
        data: {
          attempts,
          lastError: lastError.slice(0, 500),
          processedAt: attempts >= MAX_ATTEMPTS ? new Date() : null,
        },
      });
      failed++;
      console.error(`[domain-events] falló ${ev.name}#${ev.id} (intento ${attempts}/${MAX_ATTEMPTS}):`, lastError);
    }
  }

  return { processed, failed };
}
