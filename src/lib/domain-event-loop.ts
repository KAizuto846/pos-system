// Loop de consumo del bus de eventos (DISENO-MEJORAS-13 §0.2).
// Mismo patrón que email-report-loop: corre cada 10 min y, si el equipo estaba
// apagado, reprocesa lo pendiente al arrancar. En dev se ejecuta igual; el
// trabajo real lo hacen los consumidores registrados con onDomainEvent().
import { processPendingDomainEvents } from '@/lib/domain-events';

const INTERVAL_MS = 60_000;

type LoopGlobal = typeof globalThis & { __domainEventLoopStarted?: boolean };

export function startDomainEventLoop() {
  const g = globalThis as LoopGlobal;
  if (g.__domainEventLoopStarted) return;
  g.__domainEventLoopStarted = true;

  const tick = async () => {
    try {
      await processPendingDomainEvents();
    } catch (e) {
      console.error('[domain-events] loop:', e instanceof Error ? e.message : e);
    }
  };

  // Primer barrido pronto (al arrancar, no a los 10 min) y luego periódico.
  const first = setTimeout(() => { void tick(); }, 5_000);
  if (typeof first.unref === 'function') first.unref();
  const timer = setInterval(() => { void tick(); }, INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();

  console.log('[domain-events] loop iniciado');
}
