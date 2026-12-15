// Automatizaciones de pedidos — capa de servidor (DISENO-MEJORAS-13 §4).
// La matemática de cantidades está en ./order-automation.ts (pura, con pruebas).
import { prisma } from "@/lib/db";
import { planOrder, type AutomationConfig, type AutomationProduct, type PlannedLine } from "./order-automation";
import { sendOrderEmail } from "@/lib/order-email";

const DAY = 86_400_000;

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
  const action = cfg.action === "draft_email" ? "draft_email" : cfg.action === "notify_only" ? "notify_only" : "draft";
  return { supplierIds: ids, cfg, schedule: safe(row.schedule, {}), action };
}

export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Insumos para la fórmula: productos del proveedor con venta media diaria
 * (ventas − reembolsos de 30 días / 30) y piezas en camino (pedidos pending).
 */
export async function loadAutomationProducts(supplierIds: number[]): Promise<AutomationProduct[]> {
  if (supplierIds.length === 0) return [];
  const since = new Date(Date.now() - 30 * DAY);

  const [products, soldRows, refundRows, pendingItems] = await Promise.all([
    prisma.product.findMany({
      where: {
        active: true,
        OR: [{ supplierId: { in: supplierIds } }, { productLines: { some: { supplierId: { in: supplierIds } } } }],
      },
      select: { id: true, name: true, stock: true, minStock: true, price: true, cost: true, departmentId: true, soldByBox: true, unitsPerBox: true },
    }),
    prisma.saleItem.groupBy({
      by: ["productId"],
      where: { sale: { createdAt: { gte: since } } },
      _sum: { quantity: true },
    }),
    prisma.refund.groupBy({
      by: ["productId"],
      where: { createdAt: { gte: since } },
      _sum: { quantity: true },
    }),
    prisma.supplierOrderItem.findMany({
      where: { received: false, supplierOrder: { status: "pending" } },
      select: { productId: true, quantity: true, isBox: true, unitsPerBox: true },
    }),
  ]);

  const sold = new Map(soldRows.map((r) => [r.productId, r._sum.quantity ?? 0]));
  const refunded = new Map(refundRows.map((r) => [r.productId, r._sum.quantity ?? 0]));
  const onOrder = new Map<number, number>();
  for (const it of pendingItems) {
    if (it.productId == null) continue;
    const units = it.isBox ? it.quantity * Math.max(1, it.unitsPerBox ?? 1) : it.quantity;
    onOrder.set(it.productId, (onOrder.get(it.productId) ?? 0) + units);
  }

  return products.map((p) => ({
    productId: p.id,
    name: p.name,
    stock: p.stock,
    minStock: p.minStock,
    price: p.price,
    cost: p.cost,
    avgDailySales: Math.max(0, ((sold.get(p.id) ?? 0) - (refunded.get(p.id) ?? 0)) / 30),
    onOrder: onOrder.get(p.id) ?? 0,
    isBox: p.soldByBox,
    unitsPerBox: p.unitsPerBox,
    departmentId: p.departmentId,
  }));
}

export interface SupplierPlan {
  supplierId: number;
  supplierName: string;
  lines: PlannedLine[];
}

/** Calcula (sin escribir nada) qué pediría la automatización, por proveedor. */
export async function previewAutomation(row: AutomationRow): Promise<{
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

  const products = await loadAutomationProducts(supplierIds);
  const lines = planOrder(products, cfg);

  const suppliers = await prisma.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true } });
  const nameById = new Map(suppliers.map((s) => [s.id, s.name]));
  const productSupplier = await prisma.product.findMany({
    where: { id: { in: lines.map((l) => l.productId) } },
    select: { id: true, supplierId: true, productLines: { select: { supplierId: true }, take: 1 } },
  });
  const supplierOf = new Map<number, number | null>();
  for (const p of productSupplier) {
    supplierOf.set(p.id, p.supplierId ?? p.productLines[0]?.supplierId ?? null);
  }
  for (const p of await prisma.product.findMany({
    where: { id: { in: lines.map((l) => l.productId) } },
    select: { id: true, productLines: { select: { supplierId: true } } },
  })) {
    if (supplierOf.get(p.id) == null) {
      const sid = p.productLines.find((pl) => supplierIds.includes(pl.supplierId))?.supplierId;
      if (sid) supplierOf.set(p.id, sid);
    }
  }

  const plans: SupplierPlan[] = suppliers
    .map((s) => ({
      supplierId: s.id,
      supplierName: nameById.get(s.id) ?? `#${s.id}`,
      lines: lines.filter((l) => supplierOf.get(l.productId) === s.id),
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
 * Ejecuta la automatización: crea un pedido pending por proveedor (o lo añade
 * si ya hay uno pendiente del proveedor hoy), con runKey por día para no
 * duplicar. `dryRun` devuelve el plan sin escribir.
 */
export async function runAutomation(row: AutomationRow, opts?: { force?: boolean; now?: Date; dryRun?: boolean }): Promise<RunResult> {
  const now = opts?.now ?? new Date();
  const runKey = `${row.id}:${localDayKey(now)}`;
  const { cfg, action } = parseAutomation(row);
  const plan = await previewAutomation(row);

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
      if (action !== "notify_only") {
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const pending = await prisma.supplierOrder.findFirst({
          where: { supplierId: sp.supplierId, status: "pending", createdAt: { gte: todayStart } },
          select: { id: true, notes: true, supplier: { select: { name: true } } },
        });

        if (pending) {
          await prisma.supplierOrderItem.createMany({
            data: sp.lines.map((l) => ({
              supplierOrderId: pending.id,
              productId: l.productId,
              productName: l.name,
              quantity: l.quantity,
              isBox: l.isBox,
              unitsPerBox: l.isBox ? l.unitsPerBox : null,
            })),
          });
          orderId = pending.id;
        } else {
          const created = await prisma.supplierOrder.create({
            data: {
              supplierId: sp.supplierId,
              status: "pending",
              notes: `Generado por automatización: ${row.name}`,
              source: "automation",
              automationId: row.id,
              items: {
                create: sp.lines.map((l) => ({
                  productId: l.productId,
                  productName: l.name,
                  quantity: l.quantity,
                  isBox: l.isBox,
                  unitsPerBox: l.isBox ? l.unitsPerBox : null,
                })),
              },
            },
            select: { id: true },
          });
          orderId = created.id;
        }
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
        data: { status, summary, orderId: orders[0]?.orderId ?? null, error: "" },
      });
    } else {
      await prisma.orderAutomationRun.create({
        data: {
          automationId: row.id,
          runKey,
          status,
          orderId: orders[0]?.orderId ?? null,
          summary,
          triggerRef: cfg.action === "notify_only" ? "notify_only" : "manual",
        },
      });
    }
    await prisma.orderAutomation.update({ where: { id: row.id }, data: { lastRunAt: now, lastRunKey: runKey } });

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
