// Automatizaciones de pedidos — capa de servidor (DISENO-MEJORAS-13 §4).
// La matemática de cantidades está en ./order-automation.ts (pura, con pruebas).
//
// Reglas de oro:
//  - La ventana de ventas NUNCA pierde días: si el último pedido del proveedor
//    es más viejo que `windowDays`, se extiende hasta el día siguiente a ese
//    pedido (computeRangeContinuity).
//  - Ventas, reembolsos, piezas y cajas se calculan con getSupplierSales, el
//    MISMO código que usa el formulario manual (sin dos verdades distintas).
//  - La cantidad de un producto por caja se guarda en CAJAS en el pedido
//    (orderQuantity), nunca en piezas.
//  - Lo "en camino" descuenta lo ya recibido de pedidos parciales.

import { prisma } from "@/lib/db";
import {
  planOrder,
  computeRangeContinuity,
  localDayKey,
  type AutomationConfig,
  type AutomationProduct,
  type PlannedLine,
  type RangeContinuity,
} from "./order-automation";
import { getSupplierSales } from "@/lib/supplier-sales";
import { sendOrderEmail } from "@/lib/order-email";
import { notify } from "@/lib/notify";
import { logAudit } from "@/lib/audit";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";

export interface AutomationRow {
  id: number;
  name: string;
  active: boolean;
  supplierIds: string;
  trigger: string;
  schedule: string;
  config: string;
}

export interface ParsedAutomation {
  supplierIds: number[];
  cfg: AutomationConfig;
  schedule: { dayOfWeek?: number; time?: string; offsetDays?: number };
  action: "draft" | "draft_email" | "notify_only";
}

function safe<T>(raw: string, fallback: T): T {
  try {
    return (JSON.parse(raw || "") ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function parseAutomation(row: AutomationRow): ParsedAutomation {
  const ids = safe<unknown[]>(row.supplierIds, []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const cfg = safe<AutomationConfig>(row.config, {});
  const schedule = safe<{ dayOfWeek?: number; time?: string; offsetDays?: number }>(row.schedule, {});
  // El horario también puede venir en config (compatibilidad con la UI).
  if (schedule.time == null && cfg.time) schedule.time = cfg.time;
  if (schedule.dayOfWeek == null && cfg.dayOfWeek != null) schedule.dayOfWeek = cfg.dayOfWeek;
  const action = cfg.action === "draft_email" ? "draft_email" : cfg.action === "notify_only" ? "notify_only" : "draft";
  return { supplierIds: ids, cfg, schedule, action };
}

export { localDayKey };

/** Fin del último pedido del proveedor: toISO del rango guardado o createdAt del último pedido. */
export async function lastOrderEndISO(supplierId: number): Promise<string | null> {
  const [setting, lastOrder] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: `lastOrderRange_${supplierId}` } }),
    prisma.supplierOrder.findFirst({
      where: { supplierId, status: { not: "cancelled" } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);
  let fromSetting: string | null = null;
  if (setting?.value) {
    try {
      const parsed = JSON.parse(setting.value) as { toISO?: string };
      if (parsed.toISO && !Number.isNaN(new Date(parsed.toISO).getTime())) fromSetting = parsed.toISO;
    } catch {
      /* valor viejo corrupto: se usa createdAt */
    }
  }
  const fromOrder = lastOrder?.createdAt ? lastOrder.createdAt.toISOString() : null;
  if (!fromSetting) return fromOrder;
  if (!fromOrder) return fromSetting;
  // El más reciente de los dos: el rango guardado suele ser el instante exacto
  // del POST; createdAt puede ser anterior si el pedido se editó después.
  return new Date(fromSetting).getTime() >= new Date(fromOrder).getTime() ? fromSetting : fromOrder;
}

/**
 * Insumos para la fórmula: productos del proveedor con venta media diaria
 * (ventas − reembolsos de la ventana / días de la ventana) y piezas en camino
 * (pedidos no recibidos por completo). Devuelve también la continuidad por
 * proveedor para mostrarla en la UI.
 */
export async function loadAutomationProducts(
  supplierIds: number[],
  opts?: { now?: Date; windowDays?: number }
): Promise<{
  products: AutomationProduct[];
  suppliers: Map<number, { supplierId: number; supplierName: string; continuity: RangeContinuity }>;
  supplierOf: Map<number, number>;
  warnings: string[];
}> {
  const now = opts?.now ?? new Date();
  const windowDays = Math.max(1, Math.round(opts?.windowDays ?? 30));
  const continuityBySupplier = new Map<number, RangeContinuity>();
  const warnings: string[] = [];
  if (supplierIds.length === 0) return { products: [], suppliers: new Map(), supplierOf: new Map(), warnings };

  const suppliers = await prisma.supplier.findMany({
    where: { id: { in: supplierIds } },
    select: { id: true, name: true },
  });
  const supplierNameById = new Map(suppliers.map((s) => [s.id, s.name]));

  // Productos candidatos (activos, del proveedor, sin ser "Pieza de..." —
  // las piezas se suman a su caja dentro de getSupplierSales).
  const allProducts = await prisma.product.findMany({
    where: {
      active: true,
      pieceOfProductId: null,
      OR: [
        { supplierId: { in: supplierIds } },
        { productLines: { some: { supplierId: { in: supplierIds } } } },
      ],
    },
    select: {
      id: true,
      name: true,
      stock: true,
      minStock: true,
      price: true,
      cost: true,
      departmentId: true,
      soldByBox: true,
      unitsPerBox: true,
      supplierId: true,
      productLines: { select: { supplierId: true, isPrimary: true } },
    },
  });

  // Proveedor efectivo del producto: línea primaria dentro de la automatización,
  // luego cualquier línea dentro, luego product.supplierId.
  const supplierOf = new Map<number, number>();
  for (const p of allProducts) {
    const line = p.productLines.find((l) => l.isPrimary && supplierIds.includes(l.supplierId))
      ?? p.productLines.find((l) => supplierIds.includes(l.supplierId))
      ?? p.productLines.find((l) => l.isPrimary);
    const sid = line && supplierIds.includes(line.supplierId)
      ? line.supplierId
      : p.supplierId && supplierIds.includes(p.supplierId)
        ? p.supplierId
        : line?.supplierId ?? p.supplierId ?? null;
    if (sid != null) supplierOf.set(p.id, sid);
  }

  // Lo en camino: TODOS los pedidos no terminados, descontando lo ya recibido.
  const pendingItems = await prisma.supplierOrderItem.findMany({
    where: {
      productId: { not: null },
      supplierOrder: {
        supplierId: { in: supplierIds },
        status: { notIn: ["received", "cancelled"] },
      },
    },
    select: {
      productId: true,
      quantity: true,
      receivedQuantity: true,
      isBox: true,
      unitsPerBox: true,
    },
  });
  const onOrder = new Map<number, number>();
  for (const it of pendingItems) {
    if (it.productId == null) continue;
    const pending = Math.max(0, it.quantity - (it.receivedQuantity ?? 0));
    if (pending <= 0) continue;
    const units = it.isBox ? pending * Math.max(1, it.unitsPerBox ?? 1) : pending;
    onOrder.set(it.productId, (onOrder.get(it.productId) ?? 0) + units);
  }

  // Ventas netas por proveedor con la MISMA lógica del formulario manual.
  const salesBySupplier = new Map<number, Map<number, { units: number; productId: number }>>();
  for (const sid of supplierIds) {
    const lastISO = await lastOrderEndISO(sid);
    const cont = computeRangeContinuity(now, lastISO, windowDays);
    continuityBySupplier.set(sid, cont);
    if (cont.extended) warnings.push(`${supplierNameById.get(sid) ?? `#${sid}`}: ${cont.note}`);
    // Si la ventana se extendió, arrancar en el INSTANTE exacto en que terminó
    // el último pedido: así no se pierde ni la venta de esa misma tarde.
    const fromDate = cont.extended && cont.lastOrderToISO
      ? new Date(cont.lastOrderToISO)
      : new Date(`${cont.dateFrom}T00:00:00`);
    const rows = await getSupplierSales(sid, fromDate, now);
    const m = new Map<number, { units: number; productId: number }>();
    for (const r of rows) {
      const units = Math.max(0, r.totalSoldUnits ?? r.totalSold);
      m.set(r.productId, { units, productId: r.productId });
    }
    salesBySupplier.set(sid, m);
  }

  const products: AutomationProduct[] = [];
  for (const p of allProducts) {
    const sid = supplierOf.get(p.id);
    if (sid == null) continue;
    const cont = continuityBySupplier.get(sid);
    if (!cont) continue;
    const units = salesBySupplier.get(sid)?.get(p.id)?.units ?? 0;
    products.push({
      productId: p.id,
      name: p.name,
      stock: p.stock,
      minStock: p.minStock,
      price: p.price,
      cost: p.cost,
      avgDailySales: units / Math.max(1, cont.windowDays),
      onOrder: onOrder.get(p.id) ?? 0,
      isBox: p.soldByBox,
      unitsPerBox: p.unitsPerBox,
      departmentId: p.departmentId,
      windowDays: cont.windowDays,
    });
  }
  // Un producto con ventas en un proveedor que no estaba en allProducts
  // (p. ej. activo con línea al proveedor pero filtrado por otra regla) no
  // debería perderse: se agrega con sus datos de venta.
  const known = new Set(products.map((p) => p.productId));
  for (const sid of supplierIds) {
    const m = salesBySupplier.get(sid);
    if (!m) continue;
    const missing = [...m.keys()].filter((id) => !known.has(id));
    if (missing.length === 0) continue;
    const extra = await prisma.product.findMany({
      where: { id: { in: missing }, active: true },
      select: {
        id: true, name: true, stock: true, minStock: true, price: true, cost: true,
        departmentId: true, soldByBox: true, unitsPerBox: true,
      },
    });
    const cont = continuityBySupplier.get(sid)!;
    for (const p of extra) {
      products.push({
        productId: p.id,
        name: p.name,
        stock: p.stock,
        minStock: p.minStock,
        price: p.price,
        cost: p.cost,
        avgDailySales: (m.get(p.id)?.units ?? 0) / Math.max(1, cont.windowDays),
        onOrder: onOrder.get(p.id) ?? 0,
        isBox: p.soldByBox,
        unitsPerBox: p.unitsPerBox,
        departmentId: p.departmentId,
        windowDays: cont.windowDays,
      });
      supplierOf.set(p.id, sid);
      known.add(p.id);
    }
  }

  const resultSuppliers = new Map<number, { supplierId: number; supplierName: string; continuity: RangeContinuity }>();
  for (const s of suppliers) {
    const cont = continuityBySupplier.get(s.id);
    if (cont) resultSuppliers.set(s.id, { supplierId: s.id, supplierName: s.name, continuity: cont });
  }

  return { products, suppliers: resultSuppliers, supplierOf, warnings };
}

export interface SupplierPlan {
  supplierId: number;
  supplierName: string;
  lines: PlannedLine[];
  continuity: RangeContinuity | null;
}

/** Calcula (sin escribir nada) qué pediría la automatización, por proveedor. */
export async function previewAutomation(
  row: AutomationRow,
  opts?: { now?: Date }
): Promise<{
  plans: SupplierPlan[];
  warnings: string[];
  totalItems: number;
}> {
  const { supplierIds, cfg, action } = parseAutomation(row);
  const warnings: string[] = [];
  if (supplierIds.length === 0) warnings.push("La automatización no tiene proveedores");
  if (action === "draft_email") {
    const to = await getOrderEmailToSafe();
    if (!to) warnings.push("Sin correo destino de pedidos: el borrador se creará sin enviar nota");
  }

  const { products, suppliers, supplierOf, warnings: continuityWarnings } = await loadAutomationProducts(supplierIds, {
    windowDays: cfg.windowDays,
    now: opts?.now,
  });
  warnings.push(...continuityWarnings);
  const lines = planOrder(products, cfg);

  const plans: SupplierPlan[] = [...suppliers.values()]
    .map((s) => ({
      supplierId: s.supplierId,
      supplierName: s.supplierName,
      lines: lines.filter((l) => supplierOf.get(l.productId) === s.supplierId),
      continuity: s.continuity,
    }))
    .filter((p) => p.lines.length > 0);

  return { plans, warnings, totalItems: plans.reduce((s, p) => s + p.lines.length, 0) };
}

async function getOrderEmailToSafe(): Promise<string> {
  try {
    const mod = await import("@/lib/order-email");
    const fn = (mod as unknown as { getOrderEmailTo?: () => Promise<string | null> }).getOrderEmailTo;
    return fn ? (await fn()) ?? "" : "";
  } catch {
    return "";
  }
}

export interface RunResult {
  status: "ok" | "skipped" | "needs_review" | "failed";
  runKey: string;
  orders: Array<{ supplierId: number; orderId: number; items: number; email?: { ok: boolean; error?: string } }>;
  message: string;
}

/**
 * Ejecuta la automatización: crea un pedido pending por proveedor (o lo suma
 * a un pedido abierto del proveedor hoy, sin duplicar líneas), con runKey por
 * día para no duplicar. `dryRun` devuelve el plan sin escribir.
 */
export async function runAutomation(
  row: AutomationRow,
  opts?: { force?: boolean; now?: Date; dryRun?: boolean; triggerRef?: string }
): Promise<RunResult> {
  const now = opts?.now ?? new Date();
  const runKey = `${row.id}:${localDayKey(now)}`;
  const { cfg, action } = parseAutomation(row);
  const plan = await previewAutomation(row, { now });

  if (plan.plans.length === 0) {
    return { status: "skipped", runKey, orders: [], message: "Nada que pedir: ningún producto cumple la regla" };
  }
  if (opts?.dryRun) {
    return { status: "ok", runKey, orders: [], message: `Simulación: ${plan.totalItems} líneas en ${plan.plans.length} proveedor(es)` };
  }

  const existingRun = await prisma.orderAutomationRun.findUnique({ where: { runKey } });
  if (existingRun && !opts?.force) {
    return { status: "skipped", runKey, orders: [], message: `Ya se ejecutó hoy (${existingRun.status})` };
  }

  const orders: RunResult["orders"] = [];
  try {
    for (const sp of plan.plans) {
      let orderId: number | null = null;

      if (action === "notify_only") {
        await notify("order.suggested", {
          automation: row.name,
          supplier: sp.supplierName,
          items: sp.lines.length,
          lines: sp.lines.slice(0, 10).map((l) => `${l.name} × ${l.orderQuantity}`),
        }).catch(() => undefined);
      } else {
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const openOrder = await prisma.supplierOrder.findFirst({
          where: {
            supplierId: sp.supplierId,
            status: { in: ["pending", "on_hold", "ready", "partial"] },
            createdAt: { gte: todayStart },
          },
          include: { items: { select: { id: true, productId: true, quantity: true } } },
          orderBy: { createdAt: "desc" },
        });

        const productData = await prisma.product.findMany({
          where: { id: { in: sp.lines.map((l) => l.productId) } },
          select: {
            id: true, name: true, barcode: true, cost: true,
            productLines: {
              where: { supplierId: sp.supplierId },
              select: { supplierPrice: true, isPrimary: true },
            },
          },
        });
        const prodById = new Map(productData.map((p) => [p.id, p]));

        if (openOrder) {
          // Sumar al pedido abierto: si el producto ya está en la orden, se
          // incrementa su cantidad; si no, se agrega una línea nueva.
          for (const l of sp.lines) {
            const existing = openOrder.items.find((it) => it.productId === l.productId);
            if (existing) {
              await prisma.supplierOrderItem.update({
                where: { id: existing.id },
                data: { quantity: existing.quantity + l.orderQuantity },
              });
            } else {
              const prod = prodById.get(l.productId);
              const line = prod?.productLines.find((x) => x.isPrimary) ?? prod?.productLines[0];
              await prisma.supplierOrderItem.create({
                data: {
                  supplierOrderId: openOrder.id,
                  productId: l.productId,
                  productName: prod?.name ?? l.name,
                  productBarcode: prod?.barcode ?? "",
                  quantity: l.orderQuantity,
                  isBox: l.isBox,
                  unitsPerBox: l.isBox ? l.unitsPerBox : null,
                  costPrice: line?.supplierPrice ?? prod?.cost ?? 0,
                },
              });
            }
          }
          orderId = openOrder.id;
        } else {
          const created = await prisma.supplierOrder.create({
            data: {
              supplierId: sp.supplierId,
              status: "pending",
              notes: `Generado por automatización: ${row.name}`,
              source: "automation",
              automationId: row.id,
              items: {
                create: sp.lines.map((l) => {
                  const prod = prodById.get(l.productId);
                  const line = prod?.productLines.find((x) => x.isPrimary) ?? prod?.productLines[0];
                  return {
                    productId: l.productId,
                    productName: prod?.name ?? l.name,
                    productBarcode: prod?.barcode ?? "",
                    quantity: l.orderQuantity,
                    isBox: l.isBox,
                    unitsPerBox: l.isBox ? l.unitsPerBox : null,
                    costPrice: line?.supplierPrice ?? prod?.cost ?? 0,
                  };
                }),
              },
            },
            select: { id: true },
          });
          orderId = created.id;
        }

        // Continuidad para el próximo pedido (manual o automático): el "hasta"
        // es el instante exacto de esta ejecución.
        const fromISO = new Date(`${sp.continuity?.dateFrom ?? localDayKey(now)}T00:00:00`).toISOString();
        await prisma.appSetting.upsert({
          where: { key: `lastOrderRange_${sp.supplierId}` },
          create: {
            key: `lastOrderRange_${sp.supplierId}`,
            value: JSON.stringify({
              fromISO,
              toISO: now.toISOString(),
              dateFrom: sp.continuity?.dateFrom ?? localDayKey(now),
              timeFrom: "00:00",
              dateTo: localDayKey(now),
              timeTo: now.toISOString().slice(11, 19),
            }),
          },
          update: {
            value: JSON.stringify({
              fromISO,
              toISO: now.toISOString(),
              dateFrom: sp.continuity?.dateFrom ?? localDayKey(now),
              timeFrom: "00:00",
              dateTo: localDayKey(now),
              timeTo: now.toISOString().slice(11, 19),
            }),
          },
        });
      }

      let email: { ok: boolean; error?: string } | undefined;
      if (action === "draft_email" && orderId) {
        const order = await prisma.supplierOrder.findUnique({
          where: { id: orderId },
          include: { supplier: { select: { name: true } }, items: true },
        });
        if (order) {
          email = await sendOrderEmail({
            orderId: order.id,
            supplierName: order.supplier?.name ?? `#${sp.supplierId}`,
            createdAt: order.createdAt,
            createdBy: `Automatización: ${row.name}`,
            notes: order.notes,
            items: order.items.map((it) => ({
              productName: it.productName,
              productBarcode: it.productBarcode || null,
              quantity: it.quantity,
              isBox: it.isBox,
              unitsPerBox: it.unitsPerBox,
              costPrice: it.costPrice,
            })),
          });
        }
      }

      orders.push({ supplierId: sp.supplierId, orderId: orderId ?? 0, items: sp.lines.length, ...(email ? { email } : {}) });
    }

    const summary = JSON.stringify({ plans: plan.plans, warnings: plan.warnings, action });
    const status = "ok";
    if (existingRun) {
      await prisma.orderAutomationRun.update({
        where: { id: existingRun.id },
        data: { status, summary, orderId: orders[0]?.orderId ?? null, error: "", triggerRef: opts?.triggerRef ?? existingRun.triggerRef },
      });
    } else {
      await prisma.orderAutomationRun.create({
        data: {
          automationId: row.id,
          runKey,
          status,
          orderId: orders[0]?.orderId ?? null,
          summary,
          triggerRef: opts?.triggerRef ?? (cfg.action === "notify_only" ? "notify_only" : "manual"),
        },
      });
    }
    await prisma.orderAutomation.update({ where: { id: row.id }, data: { lastRunAt: now, lastRunKey: runKey } });

    for (const o of orders) {
      if (!o.orderId) continue;
      const created = !existingRun;
      void logChange(getDeviceId(), created ? "CREATE" : "UPDATE", "order", o.orderId, {
        id: o.orderId,
        source: "automation",
        automationId: row.id,
      });
      void logAudit({
        userId: 0,
        userName: `Automatización: ${row.name}`,
        userRole: "SYSTEM",
        action: "create",
        entity: "order",
        entityId: o.orderId,
        description: `Pedido #${o.orderId} creado por automatización «${row.name}» (${o.items} productos)`,
        details: { automatizacion: row.name, proveedor: o.supplierId, lineas: o.items },
        ip: "",
      });
    }

    return {
      status,
      runKey,
      orders,
      message: orders.length
        ? orders.map((o) => (o.orderId ? `Pedido #${o.orderId} (${o.items} líneas)` : `${o.items} líneas (solo aviso)`)).join(" · ")
        : "Solo aviso: no se creó pedido",
    };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Error desconocido";
    await prisma.orderAutomationRun.upsert({
      where: { runKey },
      update: { status: "failed", error },
      create: { automationId: row.id, runKey, status: "failed", error },
    });
    return { status: "failed", runKey, orders, message: error };
  }
}
