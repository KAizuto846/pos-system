// Bucle de automatizaciones de pedidos (DISENO-MEJORAS-13 §4.6).
//
// Corre dentro del servidor (web/Electron) y revisa cada 10 minutos qué
// automatización toca ejecutar:
//   - schedule: día de la semana + hora (o diario si no hay día)
//   - low_stock: diario a la hora configurada (08:00 por defecto)
//   - visit: el día que toca visita del proveedor (frecuencia + excepciones)
//
// CATCH-UP: no se pierde ningún día. Si el equipo estaba apagado a la hora del
// disparo, al arrancar se ejecuta la ocurrencia vencida (si catchUpOnBoot no
// está desactivado). La ventana de ventas del pedido se extiende hasta el día
// siguiente al último pedido para incluir TODO lo vendido mientras tanto.
// La idempotencia diaria la garantiza runKey = automationId:YYYY-MM-DD.

import { prisma } from "@/lib/db";
import { runAutomation, parseAutomation, type AutomationRow } from "@/lib/order-automation-server";
import {
  localDayKey,
  lastScheduledOccurrence,
  shiftDayKey,
  type ScheduleSpec,
} from "@/lib/order-automation";
import {
  baseOccurrences,
  applyOverrides,
  dateKeyOf,
  type SupplierFrequencyInput,
  type VisitOverrideInput,
} from "@/lib/supplier-visits";

const INTERVAL_MS = 10 * 60_000;
const FIRST_CHECK_MS = 20_000;

let started = false;
let tickInFlight = false;

export function startAutomationLoop() {
  if (started) return;
  started = true;

  // Primer chequeo con calma: deja terminar init-db / primera compilación.
  setTimeout(() => {
    void tick("boot");
  }, FIRST_CHECK_MS).unref?.();

  setInterval(() => {
    void tick("interval");
  }, INTERVAL_MS).unref?.();

  console.log("[automations] loop iniciado (cada 10 min, con catch-up al arrancar)");
}

/** Hora local del día (deadline) para disparadores diarios (low_stock). */
function dailyOccurrence(time: string | undefined, now: Date): Date {
  const m = (time || "08:00").match(/^(\d{1,2}):(\d{2})/);
  const hh = Number(m?.[1] ?? 8);
  const mm = Number(m?.[2] ?? 0);
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  if (at.getTime() > now.getTime()) at.setDate(at.getDate() - 1);
  return at;
}

async function latestVisitDate(supplierIds: number[], now: Date): Promise<string | null> {
  const todayKey = dateKeyOf(now);
  const fromKey = shiftDayKey(todayKey, -35);
  const suppliers = await prisma.supplier.findMany({
    where: { id: { in: supplierIds }, active: true },
    select: {
      id: true, name: true, frequencyType: true, frequencyDays: true,
      frequencyDates: true, frequencyNote: true, frequencyAnchorDate: true,
    },
  });
  if (suppliers.length === 0) return null;
  const overrides = await prisma.supplierVisitOverride.findMany({
    where: {
      supplierId: { in: supplierIds },
      OR: [
        { originalDate: { gte: new Date(`${fromKey}T00:00:00`), lte: new Date(`${todayKey}T23:59:59`) } },
        { newDate: { gte: new Date(`${fromKey}T00:00:00`), lte: new Date(`${todayKey}T23:59:59`) } },
      ],
    },
  });
  const overrideInputs: VisitOverrideInput[] = overrides.map((o) => ({
    id: o.id,
    supplierId: o.supplierId,
    originalDate: dateKeyOf(o.originalDate),
    newDate: o.newDate ? dateKeyOf(o.newDate) : null,
    kind: o.kind,
    note: o.note,
  }));

  let latest: string | null = null;
  for (const s of suppliers) {
    const sup: SupplierFrequencyInput = {
      id: s.id,
      name: s.name,
      frequencyType: s.frequencyType,
      frequencyDays: s.frequencyDays,
      frequencyDates: s.frequencyDates,
      frequencyNote: s.frequencyNote,
      frequencyAnchorDate: s.frequencyAnchorDate ? dateKeyOf(s.frequencyAnchorDate) : null,
    };
    const base = baseOccurrences(sup, fromKey, todayKey);
    if (base.length === 0 && overrideInputs.every((o) => o.supplierId !== s.id)) continue;
    const occ = applyOverrides(sup, base, overrideInputs, fromKey, todayKey);
    for (const o of occ) {
      if (o.kind === "cancelled" || o.kind === "moved-out") continue;
      if (o.date > todayKey) continue;
      if (!latest || o.date > latest) latest = o.date;
    }
  }
  return latest;
}

export interface DueDecision {
  due: boolean;
  reason: string;
}

/**
 * Decide si una automatización debe correr ahora. Exportada para pruebas y
 * para el botón «Probar» / diagnóstico.
 */
export async function isAutomationDue(
  row: AutomationRow,
  now: Date,
  opts?: { forceCatchUp?: boolean }
): Promise<DueDecision> {
  if (!row.active) return { due: false, reason: "pausada" };
  const { cfg, schedule, supplierIds } = parseAutomation(row);
  const todayKey = localDayKey(now);
  const catchUp = opts?.forceCatchUp ?? (cfg.catchUpOnBoot !== false);
  const lastRunAt: Date | null = (row as unknown as { lastRunAt?: Date | null }).lastRunAt ?? null;
  const lastRunKey: string | null = (row as unknown as { lastRunKey?: string | null }).lastRunKey ?? null;
  const createdAt: Date | null = (row as unknown as { createdAt?: Date | null }).createdAt ?? null;
  if (lastRunKey && lastRunKey.endsWith(`:${todayKey}`)) {
    return { due: false, reason: "ya corrió hoy" };
  }

  if (row.trigger === "schedule" || row.trigger === "low_stock") {
    const spec: ScheduleSpec =
      row.trigger === "schedule"
        ? schedule
        : { time: schedule.time || (cfg as { time?: string }).time || "08:00" };
    const occurrence = row.trigger === "schedule"
      ? lastScheduledOccurrence(spec, now)
      : dailyOccurrence(spec.time, now);
    if (!occurrence) return { due: false, reason: "horario inválido" };
    // No "recuperar" una ocurrencia anterior a la creación de la automatización.
    if (createdAt && occurrence.getTime() < createdAt.getTime()) {
      return { due: false, reason: "próximo disparo aún no llega" };
    }
    const occKey = localDayKey(occurrence);
    if (!catchUp && occKey !== todayKey) {
      return { due: false, reason: "disparo de otro día (catch-up desactivado)" };
    }
    if (lastRunAt && lastRunAt.getTime() >= occurrence.getTime()) {
      return { due: false, reason: "ya ejecutada para este disparo" };
    }
    return { due: true, reason: `${row.trigger} ${occKey} ${spec.time || "08:00"}` };
  }

  if (row.trigger === "visit") {
    const lastVisit = await latestVisitDate(supplierIds, now);
    if (!lastVisit) return { due: false, reason: "sin visita reciente" };
    if (createdAt && localDayKey(createdAt) > lastVisit) {
      return { due: false, reason: "la visita es anterior a la automatización" };
    }
    if (!catchUp && lastVisit !== todayKey) {
      return { due: false, reason: "visita de otro día (catch-up desactivado)" };
    }
    if (lastRunAt && localDayKey(lastRunAt) >= lastVisit) {
      return { due: false, reason: "ya ejecutada tras la última visita" };
    }
    return { due: true, reason: `visita ${lastVisit}` };
  }

  return { due: false, reason: `disparador desconocido: ${row.trigger}` };
}

/** Una pasada del bucle. Exportada para poder invocarla en pruebas/diagnóstico. */
export async function tick(source: "boot" | "interval" | "manual" = "interval"): Promise<void> {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    const rows = await prisma.orderAutomation.findMany({
      where: { active: true },
      orderBy: { id: "asc" },
    });
    for (const raw of rows) {
      const row = raw as unknown as AutomationRow & { lastRunAt?: Date | null; lastRunKey?: string | null };
      try {
        const decision = await isAutomationDue(row, new Date());
        if (!decision.due) continue;
        const result = await runAutomation(row, { triggerRef: `${row.trigger}:${source}` });
        console.log(`[automations] #${row.id} «${row.name}» → ${result.status}: ${result.message} (${decision.reason})`);
      } catch (e) {
        console.error(`[automations] #${row.id} error:`, e instanceof Error ? e.message : e);
      }
    }
  } catch (e) {
    console.error("[automations] tick error:", e instanceof Error ? e.message : e);
  } finally {
    tickInFlight = false;
  }
}

/** Ejecuta el catch-up al arrancar (llamado por instrumentation). */
export async function catchUpAutomationsOnBoot(): Promise<void> {
  await tick("boot");
}
