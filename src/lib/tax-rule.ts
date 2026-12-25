// Impuestos / recargos configurables (multi-regla)
//
// Cada fila de TaxRule es un impuesto independiente: porcentaje, horario,
// alcance por producto y condiciones de venta propias. Una venta puede
// acumular varios impuestos; se aplican en el orden de la lista y cada
// precio se redondea hacia arriba (Math.ceil) al entero más cercano.
// El precio base del producto nunca se modifica.
//
// status por regla:
// "schedule" -> activa segun el horario
// "forced_on" -> activa manualmente (boton "Aplicar ahora")
// "forced_off" -> desactivada manualmente (boton "Revertir")
//
// Se usa en el servidor (POST /api/sales, /api/tax/*) y como referencia en el
// cliente del POS (GET /api/tax/status devuelve active + rules).

import { prisma } from "@/lib/prisma";
import type { TaxRule } from "@prisma/client";

export interface TaxRuleData {
 id: number;
 name: string;
 percentage: number;
 applyTime: string;
 endTime: string;
 scope: string;
 scopeValue: number | null;
 durationHours: number | null;
 forcedUntil: string | null;
 taxConditions: string;
 roundAmount: boolean; // false = NO redondear (precio exacto); true = ceil al entero
 active: boolean;
 status: string;
 // Momento del último "Revertir" manual (TaxLog). El revert cubre solo la
 // ventana vigente al revertir; la siguiente ventana reactiva el horario.
 sortOrder: number;
 lastRevertAt: string | null;
}

export function toRuleData(row: TaxRule | null): TaxRuleData | null {
 if (!row) return null;
 return {
 id: row.id,
 name: row.name,
 percentage: row.percentage,
 applyTime: row.applyTime,
 endTime: row.endTime || "",
 scope: row.scope,
 scopeValue: row.scopeValue,
 durationHours: row.durationHours ?? null,
 forcedUntil: row.forcedUntil ? row.forcedUntil.toISOString() : null,
 taxConditions: row.taxConditions || "[]",
 roundAmount: (row as { roundAmount?: boolean }).roundAmount !== false,
 active: row.active,
 status: row.status,
 sortOrder: row.sortOrder ?? row.id,
 lastRevertAt: null,
 };
}

export interface TaxCondition {
 type: string;
 value: string;
}

export interface TaxState {
 configured: boolean;
 active: boolean;
 percentage: number;
 applyTime: string;
 endTime: string;
 scope: string;
 scopeValue: number | null;
 durationHours?: number | null;
 forcedUntil?: string | null;
 taxConditions?: string;
 roundAmount?: boolean;
 status: string;
 nextChange: string | null;
 // Multi-impuesto: estado de todas las reglas ordenadas por prioridad.
 rules?: TaxRuleState[];
}

export interface TaxRuleState {
 id: number;
 name: string;
 percentage: number;
 active: boolean;
 status: string;
 applyTime: string;
 endTime: string;
 scope: string;
 scopeValue: number | null;
 durationHours: number | null;
 forcedUntil: string | null;
 taxConditions: string;
 roundAmount: boolean;
 nextChange: string | null;
}

// Convierte "HH:MM" a minutos del día. Devuelve -1 si es inválido.
function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

// Inicio de la ventana de horario a la que pertenece un instante dado:
// el día del instante a la hora applyTime; si el instante es ANTERIOR a esa
// hora, la ventana empezó el día anterior (soporta cruces de medianoche).
function startOfWindow(rule: { applyTime?: string }, at: Date): Date {
 const start = timeToMinutes(rule.applyTime || "20:00");
 const atMin = at.getHours() * 60 + at.getMinutes();
 const d = new Date(at);
 if (atMin < start) d.setDate(d.getDate() - 1);
 d.setHours(Math.floor(start / 60), start % 60, 0, 0);
 return d;
}

// El impuesto aplica dentro de la ventana [applyTime, endTime) (en minutos).
// Si endTime está vacío, aplica desde applyTime en adelante. Soporta ventanas
// que cruzan la medianoche (ej. 20:00 → 06:00).
// Duración ("aplicar durante N horas"): si status === "forced_on" y hay
// forcedUntil vencida, la regla vuelve a "schedule" (expiración automática).
// Evaluación pura del horario (sin estado manual): ¿now está dentro de
// [applyTime, endTime)? Si endTime está vacío, aplica desde applyTime en
// adelante. Soporta ventanas que cruzan la medianoche (ej. 20:00 → 06:00).
function isScheduleActive(
 rule: { applyTime?: string; endTime?: string },
 now = new Date()
): boolean {
 const start = timeToMinutes(rule.applyTime || "20:00");
 const endRaw = rule.endTime || "";
 const end = endRaw ? timeToMinutes(endRaw) : -1;
 const nowMin = now.getHours() * 60 + now.getMinutes();

 if (end < 0) {
 // Sin hora de fin: aplica desde start en adelante
 return nowMin >= start;
 }
 if (end > start) {
 // Ventana normal dentro del día: start <= now < end
 return nowMin >= start && nowMin < end;
 }
 // Cruza medianoche: [start, 1440) ∪ [0, end)
 return nowMin >= start || nowMin < end;
}

export function isTaxActive(
 rule: { status?: string; active?: boolean; applyTime?: string; endTime?: string; forcedUntil?: Date | string | null },
 now = new Date()
): boolean {
 if (!rule?.active) return false;
 if (rule.status === "forced_on") {
 // Expiración por duración: si venció NO se devuelve falso directamente —
 // antes eso dejaba la regla trabada en "forced_on" vencido y el horario
 // programado (ej. 20:00) nunca volvía a aplicar. Ahora cae al horario.
 if (rule.forcedUntil) {
 const until = new Date(rule.forcedUntil);
 if (!Number.isNaN(until.getTime()) && now.getTime() >= until.getTime()) {
 return isScheduleActive(rule, now);
 }
 }
 return true;
 }
 if (rule.status === "forced_off") {
 // "Revertir" apaga el impuesto SOLO para la ventana vigente al momento
 // del revert. Cuando empieza la siguiente ventana (p.ej. mañana a la
 // hora acordada), el horario vuelve a mandar — así el horario automático
 // no queda cancelado para siempre por un revert puntual.
 const revertAt = (rule as { lastRevertAt?: string | null }).lastRevertAt;
 if (revertAt) {
 const r = new Date(revertAt);
 if (!Number.isNaN(r.getTime())) {
 const sameWindow =
 startOfWindow(rule, r).getTime() === startOfWindow(rule, now).getTime();
 return sameWindow ? false : isScheduleActive(rule, now);
 }
 }
 return false;
 }

 return isScheduleActive(rule, now);
}

export function applyTaxToPrice(
 rule: { active: boolean; percentage: number; roundAmount?: boolean },
 base: number
): number {
 if (!rule?.active || !rule.percentage || base <= 0) return base;
 const raw = base * (1 + rule.percentage / 100);
 // Redondeo configurable por regla (v0.9.24): por defecto ceil al entero
 // (comportamiento histórico). roundAmount === false => precio exacto a 2 decimales.
 return rule.roundAmount === false ? Math.round(raw * 100) / 100 : Math.ceil(raw);
}

export interface TaxMatchInput {
  supplierId: number | null;
  departmentId: number | null;
  price: number;
}

export function taxMatchesScope(rule: { scope: string; scopeValue: number | null }, product: TaxMatchInput): boolean {
  switch (rule.scope) {
    case "SUPPLIER":
      return product.supplierId != null && product.supplierId === rule.scopeValue;
    case "DEPARTMENT":
      return product.departmentId != null && product.departmentId === rule.scopeValue;
    case "MIN_PRICE":
      return product.price >= (rule.scopeValue ?? 0);
    case "ALL":
    default:
      return true;
  }
}

let ruleCache: { at: number; data: TaxRuleData[] } | null = null;

/** Invalida la caché de reglas (pruebas y cambios administrativos). */
export function clearTaxRulesCache() {
  ruleCache = null;
}

export async function getTaxRules(): Promise<TaxRuleData[]> {
 const now = Date.now();
 if (ruleCache && now - ruleCache.at < 2000) return ruleCache.data;
 const rows = await prisma.taxRule.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
 const data = rows.map((row) => toRuleData(row)).filter((r): r is TaxRuleData => r != null);
 if (data.length) {
 const lastReverts = await prisma.taxLog.findMany({
 where: { ruleId: { in: data.map((r) => r.id) }, action: "revert" },
 orderBy: { at: "desc" },
 select: { ruleId: true, at: true },
 });
 const byRule = new Map<number, string>();
 for (const log of lastReverts) {
 if (log.ruleId != null && !byRule.has(log.ruleId)) byRule.set(log.ruleId, log.at.toISOString());
 }
 for (const rule of data) rule.lastRevertAt = byRule.get(rule.id) ?? null;
 }
 ruleCache = { at: now, data };
 return data;
}

export async function getTaxRule(): Promise<TaxRuleData | null> {
 const rules = await getTaxRules();
 return rules[0] ?? null;
}

export function invalidateTaxRuleCache() {
  ruleCache = null;
}

export function parseTaxConditions(raw: unknown): TaxCondition[] {
 try {
 const parsed = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
 if (!Array.isArray(parsed)) return [];
 return parsed
 .filter((c: unknown) => c && typeof c === "object" && typeof (c as { type?: unknown }).type === "string")
 .map((c) => ({ type: String((c as TaxCondition).type), value: String((c as TaxCondition).value ?? "") }))
 .slice(0, 10);
 } catch {
 return [];
 }
}

export function computeTaxStates(rules: TaxRuleData[], now = new Date()): TaxState {
 const states = rules.map((rule) => computeTaxState(rule, now));
 const activeRules = states.filter((state) => state.active && state.percentage > 0);
 const ruleStates: TaxRuleState[] = rules.map((rule, i) => ({
 id: rule.id,
 name: rule.name,
 percentage: rule.percentage,
 active: states[i].active,
 status: rule.status,
 applyTime: rule.applyTime,
 endTime: rule.endTime,
 scope: rule.scope,
 scopeValue: rule.scopeValue,
 durationHours: rule.durationHours,
 forcedUntil: states[i].forcedUntil ?? null,
 taxConditions: rule.taxConditions,
 roundAmount: rule.roundAmount,
 nextChange: states[i].nextChange,
 }));
 const nextChanges = ruleStates.map((r) => r.nextChange).filter((v): v is string => Boolean(v)).sort();
 const first = states[0];
 return {
 configured: rules.length > 0,
 active: activeRules.length > 0,
 // Compatibilidad con clientes viejos: expone la primera regla activa.
 percentage: activeRules[0]?.percentage ?? first?.percentage ?? 0,
 applyTime: activeRules[0]?.applyTime ?? first?.applyTime ?? "20:00",
 endTime: activeRules[0]?.endTime ?? first?.endTime ?? "",
 scope: activeRules[0]?.scope ?? first?.scope ?? "ALL",
 scopeValue: activeRules[0]?.scopeValue ?? first?.scopeValue ?? null,
 durationHours: activeRules[0]?.durationHours ?? first?.durationHours ?? null,
 forcedUntil: activeRules[0]?.forcedUntil ?? first?.forcedUntil ?? null,
 taxConditions: activeRules[0]?.taxConditions ?? first?.taxConditions ?? "[]",
 status: activeRules[0]?.status ?? first?.status ?? "schedule",
 nextChange: nextChanges[0] ?? null,
 rules: ruleStates,
 };
}

export function computeTaxState(rule: TaxRuleData | null, now = new Date()): TaxState {
  if (!rule) {
    return {
      configured: false,
      active: false,
      percentage: 0,
      applyTime: "20:00",
      endTime: "",
      scope: "ALL",
      scopeValue: null,
      status: "schedule",
      nextChange: null,
    };
  }
  const active = isTaxActive(rule, now);
  let nextChange: string | null = null;
  if (rule.status === "schedule" && rule.active) {
    const start = timeToMinutes(rule.applyTime || "20:00");
    const end = rule.endTime ? timeToMinutes(rule.endTime) : -1;
    const nowMin = now.getHours() * 60 + now.getMinutes();

    // Buscar la próxima transición (inicio o fin) más cercana.
    let nextMin = -1;
    if (end < 0) {
      // Sin fin: próxima transición es el próximo inicio (si aún no empezó hoy,
      // hoy; si ya empezó, mañana)
      const nextStart = nowMin < start ? start : start + 24 * 60;
      nextMin = nextStart;
    } else if (end > start) {
      // Ventana normal: transición a fin o a inicio, lo que venga primero
      if (nowMin < start) nextMin = start;
      else if (nowMin < end) nextMin = end;
      else nextMin = start + 24 * 60;
    } else {
      // Cruza medianoche: activo si nowMin >= start o nowMin < end
      if (nowMin < end) {
        nextMin = end; // dentro del tramo [0, end): fin a las end
      } else if (nowMin >= start) {
        nextMin = start + 24 * 60; // dentro de [start, 1440): fin mañana a las end
      } else {
        nextMin = start; // entre end y start: próximo inicio hoy
      }
    }

    const target = new Date(now);
    const dayOffset = Math.floor(nextMin / (24 * 60));
    const minutesOfDay = nextMin % (24 * 60);
    target.setDate(target.getDate() + dayOffset);
    target.setHours(Math.floor(minutesOfDay / 60), minutesOfDay % 60, 0, 0);
    nextChange = target.toISOString();
  }
  // Revertido: si el horario YA quedó activo en otra ventana, el próximo
  // cambio es el fin de la ventana actual (o mañana si no hay fin). Si el
  // revert sigue cubriendo esta ventana, el próximo cambio es mañana a
  // la hora acordada (cuando el horario vuelve a mandar).
  if (rule.status === "forced_off" && rule.active) {
  if (active) {
  // Horario ya ganó: calcular el fin de la ventana vigente (si hay endTime)
  const end = rule.endTime ? timeToMinutes(rule.endTime) : -1;
  if (end >= 0) {
  const target = new Date(now);
  const start = timeToMinutes(rule.applyTime || "20:00");
  let dayOffset = 0;
  if (end > start) {
  // Ventana normal: termina hoy a las end
  dayOffset = 0;
  } else {
  // Cruza medianoche: si estamos en el tramo [0,end) termina hoy;
  // si estamos en [start,1440) termina mañana
  const nowMin = now.getHours() * 60 + now.getMinutes();
  dayOffset = nowMin >= start ? 1 : 0;
  }
  target.setDate(target.getDate() + dayOffset);
  target.setHours(Math.floor(end / 60), end % 60, 0, 0);
  if (nextChange === null || new Date(nextChange).getTime() > target.getTime()) {
  nextChange = target.toISOString();
  }
  }
  } else {
  const nextStart = startOfWindow(rule, now);
  nextStart.setDate(nextStart.getDate() + 1);
  if (nextChange === null || new Date(nextChange).getTime() > nextStart.getTime()) {
  nextChange = nextStart.toISOString();
  }
  }
  }
  // Duración activa: mostrar cuándo expira el "Aplicar ahora"
  let forcedUntil: string | null = null;
  if (rule.status === "forced_on" && rule.forcedUntil) {
  const until = new Date(rule.forcedUntil);
  if (!Number.isNaN(until.getTime()) && now.getTime() < until.getTime()) {
  forcedUntil = until.toISOString();
  if (nextChange === null || new Date(nextChange).getTime() > until.getTime()) {
  nextChange = forcedUntil;
  }
  }
  }
  return {
  configured: true,
  active,
  percentage: rule.percentage,
  applyTime: rule.applyTime,
  endTime: rule.endTime,
  scope: rule.scope,
  scopeValue: rule.scopeValue,
  durationHours: rule.durationHours,
  forcedUntil,
  taxConditions: rule.taxConditions,
  roundAmount: rule.roundAmount,
  status: rule.status,
  nextChange,
  };
  }
