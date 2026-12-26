// P2P Sync Engine — eventos de negocio idempotentes (ADR-0001).
//
// Cambios respecto a 0.9.74:
// - Cada evento tiene `eventId` global (UUID) además de su id local.
// - `syncVersion` es único y monotónico POR DISPOSITIVO (max + 1 en la misma
//   transacción), no Date.now().
// - El receptor es idempotente por `eventId` (`sync_applied_events`) y traduce
//   IDs del origen a IDs locales con `sync_entity_map`.
// - Las operaciones contables (venta, reembolso, caja, movimientos de stock,
//   lotes) se aplican como agregados atómicos; NO usan LWW.
// - LWW queda solo para metadatos, y nunca sobrescribe `Product.stock`.

import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { consumeBatch } from "@/lib/stock";
import { applyStockMovements, clampDeltaToAvailable, newMovementId } from "@/lib/stock-movements";

type Tx = Prisma.TransactionClient;

export interface SyncLogEntry {
  id: number;
  deviceId: string;
  operation: string;
  entity: string;
  entityId: number;
  data: string;
  timestamp: Date | string;
  synced: boolean;
  syncVersion: number;
  eventId?: string | null;
}

export interface AppendSyncEventInput {
  deviceId: string;
  operation: "CREATE" | "UPDATE" | "DELETE";
  entity: string;
  entityId: number;
  data: unknown;
  eventId?: string;
  timestamp?: Date;
  synced?: boolean;
}

export interface ApplyResult {
  applied: number;
  skipped: number;
  errors: { id: number; eventId: string; error: string }[];
  appliedEventIds: string[];
  skippedEventIds: string[];
  failedEventIds: string[];
}

/** Eventos que contienen operaciones contables/inventario: nunca LWW. */
const CRITICAL_ENTITIES = new Set([
  "sale",
  "refund",
  "cashentry",
  "stockmovement",
  "productbatch",
  "stockalert",
]);

/** Entidades de catálogo compartido cuyo id local suele coincidir. */
const CATALOG_ENTITIES: Record<string, keyof Tx> = {
  product: "product",
  department: "department",
  supplier: "supplier",
  user: "user",
  paymentmethod: "paymentMethod",
  customer: "customer",
  taxrule: "taxRule",
  sale: "sale",
  cashentry: "cashEntry",
  refund: "refund",
  productbatch: "productBatch",
  stockalert: "stockAlert",
  order: "supplierOrder",
  supplierorderitem: "supplierOrderItem",
  customerwishlistitem: "customerWishlistItem",
  userwishlistitem: "customerWishlistItem",
  deliverynotice: "deliveryNotice",
  pieceslog: "piecesLog",
  orderautomation: "orderAutomation",
};

function delegateName(entity: string): keyof Tx | null {
  return CATALOG_ENTITIES[entity.toLowerCase()] ?? null;
}

async function rowExists(tx: Tx, entity: string, id: number): Promise<boolean> {
  const name = delegateName(entity);
  if (!name) return false;
  const delegate = (tx as unknown as Record<string, { findUnique?: (a: { where: { id: number }; select?: { id: true } }) => Promise<unknown> }>)[name as string];
  if (!delegate || typeof delegate.findUnique !== "function") return false;
  const row = await delegate.findUnique({ where: { id }, select: { id: true } }).catch(() => null);
  return Boolean(row);
}

export function newEventId(): string {
  return randomUUID();
}

/** Clave global del evento. Los eventos legacy (sin eventId) derivan una clave estable. */
export function eventKeyOf(change: {
  eventId?: string | null;
  deviceId: string;
  syncVersion: number;
  entity: string;
  entityId: number;
  operation: string;
}): string {
  if (change.eventId) return change.eventId;
  return `legacy:${change.deviceId}:${change.syncVersion}:${change.entity}:${change.entityId}:${change.operation}`;
}

/** `syncVersion` único y monotónico por dispositivo (se llama dentro de una tx). */
export async function allocateSyncVersion(tx: Tx, deviceId: string): Promise<bigint> {
  const row = await tx.syncLog.aggregate({
    where: { deviceId },
    _max: { syncVersion: true },
  });
  const current = row._max.syncVersion ? BigInt(row._max.syncVersion) : BigInt(0);
  return current + BigInt(1);
}

/**
 * Crea el evento de outbox en la MISMA transacción de negocio. Los errores se
 * propagan: si el outbox no se puede escribir, la operación de negocio se
 * revierte (P0-SALE-02).
 */
export async function appendSyncEvent(tx: Tx, input: AppendSyncEventInput) {
  const syncVersion = await allocateSyncVersion(tx, input.deviceId);
  return tx.syncLog.create({
    data: {
      deviceId: input.deviceId,
      operation: input.operation,
      entity: input.entity,
      entityId: input.entityId,
      data: typeof input.data === "string" ? input.data : JSON.stringify(input.data),
      synced: input.synced ?? false,
      syncVersion,
      eventId: input.eventId ?? newEventId(),
      timestamp: input.timestamp ?? new Date(),
    },
  });
}

export interface LogChangeOptions {
  /** Si se pasa una transacción, el evento se escribe dentro de ella y los errores se propagan. */
  tx?: Tx;
  eventId?: string;
  timestamp?: Date;
}

// Log a local change. Sin `tx` mantiene el comportamiento histórico (mejor
// esfuerzo); con `tx` es parte atómica de la transacción de negocio.
export async function logChange(
  deviceId: string,
  operation: "CREATE" | "UPDATE" | "DELETE",
  entity: string,
  entityId: number,
  data: unknown,
  opts: LogChangeOptions = {}
) {
  if (opts.tx) {
    return appendSyncEvent(opts.tx, { deviceId, operation, entity, entityId, data, eventId: opts.eventId, timestamp: opts.timestamp });
  }
  try {
    return await prisma.$transaction((tx) =>
      appendSyncEvent(tx, { deviceId, operation, entity, entityId, data, eventId: opts.eventId, timestamp: opts.timestamp })
    );
  } catch (e) {
    console.error(`[sync] Failed to log change:`, e);
    return null;
  }
}

// Log many local changes at once (p. ej. subida masiva de precios).
// Cada fila recibe una versión ÚNICA y creciente: antes compartían
// `Date.now()` y el relay descartaba filas (P0-SYNC-02).
export async function logChangesBulk(
  deviceId: string,
  operation: "CREATE" | "UPDATE" | "DELETE",
  entity: string,
  entries: Array<{ entityId: number; data: unknown }>,
  opts: { tx?: Tx } = {}
) {
  if (entries.length === 0) return;
  const run = async (tx: Tx) => {
    const base = (await allocateSyncVersion(tx, deviceId)) - BigInt(1);
    const rows = entries.map((e, i) => ({
      deviceId,
      operation,
      entity,
      entityId: e.entityId,
      data: JSON.stringify(e.data),
      synced: false,
      syncVersion: base + BigInt(i + 1),
      eventId: newEventId(),
    }));
    const CHUNK = 200;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.syncLog.createMany({ data: rows.slice(i, i + CHUNK) });
    }
  };
  if (opts.tx) {
    await run(opts.tx);
    return;
  }
  try {
    await prisma.$transaction(run, { timeout: 30000 });
  } catch (e) {
    console.error(`[sync] Failed to log bulk changes:`, e);
  }
}

function mapEntry(r: SyncLogEntry & { syncVersion: bigint }): SyncLogEntry {
  return { ...r, syncVersion: Number(r.syncVersion) };
}

// Get unsynced changes for a specific device (not including its own changes)
export async function getUnsyncedChanges(
  excludeDeviceId: string,
  since = 0,
  limit = 500
): Promise<SyncLogEntry[]> {
  const where: Prisma.SyncLogWhereInput = {
    deviceId: { not: excludeDeviceId },
    syncVersion: { gt: BigInt(since) },
  };
  const rows = await prisma.syncLog.findMany({
    where,
    orderBy: [{ syncVersion: "asc" }, { id: "asc" }],
    take: Math.min(500, Math.max(1, limit)),
  });
  return rows.map((r) => mapEntry(r as SyncLogEntry & { syncVersion: bigint }));
}

// Get my changes to share with a peer, ordered by the stable cursor
// (syncVersion), not by wall-clock timestamp.
export async function getMyUnsyncedChanges(
  deviceId: string,
  since = 0,
  limit = 500
): Promise<SyncLogEntry[]> {
  const where: Prisma.SyncLogWhereInput = {
    deviceId,
    syncVersion: { gt: BigInt(since) },
  };

  const rows = await prisma.syncLog.findMany({
    where,
    orderBy: [{ syncVersion: "asc" }, { id: "asc" }],
    take: Math.min(500, Math.max(1, limit)),
  });
  return rows.map((r) => mapEntry(r as SyncLogEntry & { syncVersion: bigint }));
}

// Mark local changes as synced (legacy API by local id; kept for /api/sync/ack).
export async function markSynced(ids: number[]) {
  if (ids.length === 0) return;
  await prisma.syncLog.updateMany({
    where: { id: { in: ids } },
    data: { synced: true },
  });
}

// ACK by global event identity (ADR-0001 §2.7).
export async function markSyncedByEventIds(eventIds: string[]) {
  if (eventIds.length === 0) return 0;
  const res = await prisma.syncLog.updateMany({
    where: { eventId: { in: eventIds } },
    data: { synced: true },
  });
  return res.count;
}

// ─── Mapa de identidad (ADR-0001 §2.3) ──────────────────────────────────────

export async function recordLocalId(
  tx: Tx,
  entity: string,
  originDeviceId: string,
  originId: number,
  localId: number
): Promise<void> {
  await tx.syncEntityMap.upsert({
    where: { entity_originDeviceId_originId: { entity, originDeviceId, originId } },
    create: { entity, originDeviceId, originId, localId },
    update: { localId },
  });
}

export interface ResolveOptions {
  /** Búsqueda alternativa (p. ej. producto por código de barras) si no hay mapa ni mismo id. */
  fallback?: () => Promise<number | null>;
}

/**
 * Traduce un id del dispositivo origen al id local. Nunca devuelve un id sin
 * verificar que la fila existe localmente:
 * 1. mapa explícito;
 * 2. adopción por mismo id (catálogos compartidos);
 * 3. fallback opcional (p. ej. barcode);
 * 4. si no existe, lanza missing-dependency (el evento queda failed y se
 *    reintenta cuando llegue la dependencia).
 */
export async function resolveLocalId(
  tx: Tx,
  entity: string,
  originDeviceId: string,
  originId: number,
  opts: ResolveOptions = {}
): Promise<number> {
  const map = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity, originDeviceId, originId } },
  });
  if (map) {
    if (await rowExists(tx, entity, map.localId)) return map.localId;
    throw new Error(`missing-local:${entity}#${map.localId}`);
  }

  if (await rowExists(tx, entity, originId)) {
    await recordLocalId(tx, entity, originDeviceId, originId, originId);
    return originId;
  }

  if (opts.fallback) {
    const fb = await opts.fallback();
    if (fb != null && (await rowExists(tx, entity, fb))) {
      await recordLocalId(tx, entity, originDeviceId, originId, fb);
      return fb;
    }
  }

  throw new Error(`missing-dependency:${entity}#${originId}`);
}

// ─── Aplicación de cambios remotos (ADR-0001 §2.2) ──────────────────────────

function parsePayload(change: SyncLogEntry): Record<string, unknown> {
  const data: unknown = JSON.parse(change.data);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Invalid sync entity data");
  }
  return data as Record<string, unknown>;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toDate(value: unknown, fallback = new Date()): Date {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? fallback : d;
}

/**
 * Aplica cambios remotos. Devuelve el conteo compatible con versiones
 * anteriores y las listas de `eventId` para el ACK por evento.
 * - Un evento que falla NO se marca como aplicado (queda reintentable).
 * - Las entidades críticas se aplican como agregados idempotentes sin LWW.
 */
export async function applyChanges(changes: SyncLogEntry[], myDeviceId: string): Promise<ApplyResult> {
  const appliedEventIds: string[] = [];
  const skippedEventIds: string[] = [];
  const errors: { id: number; eventId: string; error: string }[] = [];

  for (const change of changes) {
    const eventKey = eventKeyOf(change);

    if (change.deviceId === myDeviceId) {
      skippedEventIds.push(eventKey);
      continue;
    }

    try {
      const payload = parsePayload(change);

      if (CRITICAL_ENTITIES.has(change.entity)) {
        const result = await applyCriticalChange(change, payload, eventKey);
        if (result === "skipped") skippedEventIds.push(eventKey);
        else appliedEventIds.push(eventKey);
      } else {
        const result = await applyMetadataWithLww(change, payload, myDeviceId, eventKey);
        if (result === "skipped") skippedEventIds.push(eventKey);
        else appliedEventIds.push(eventKey);
      }
    } catch (e) {
      errors.push({ id: change.id, eventId: eventKey, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return {
    applied: appliedEventIds.length,
    skipped: skippedEventIds.length,
    errors,
    appliedEventIds,
    skippedEventIds,
    failedEventIds: errors.map((e) => e.eventId),
  };
}

// Metadatos: LWW aceptable (no son operaciones contables). Nunca toca stock.
async function applyMetadataWithLww(
  change: SyncLogEntry,
  payload: Record<string, unknown>,
  myDeviceId: string,
  eventKey: string
): Promise<"applied" | "skipped"> {
  return prisma.$transaction(
    async (tx) => {
      const again = await tx.syncAppliedEvent.findUnique({ where: { eventId: eventKey } });
      if (again) return "skipped" as const;

      const changeTimestamp = change.timestamp instanceof Date ? change.timestamp : new Date(change.timestamp);
      if (Number.isNaN(changeTimestamp.getTime())) throw new Error("Invalid change timestamp");

      const localConflict = await tx.syncLog.findFirst({
        where: { entity: change.entity, entityId: change.entityId, deviceId: myDeviceId },
        orderBy: { timestamp: "desc" },
      });
      if (localConflict && localConflict.timestamp > changeTimestamp) {
        await tx.syncAppliedEvent.create({
          data: { eventId: eventKey, deviceId: change.deviceId, entity: change.entity, entityId: change.entityId, result: "skipped-lww" },
        });
        return "skipped" as const;
      }

      await applyMetadataChange(tx, change, payload, eventKey);
      await tx.syncAppliedEvent.create({
        data: { eventId: eventKey, deviceId: change.deviceId, entity: change.entity, entityId: change.entityId, result: "applied" },
      });
      return "applied" as const;
    },
    { timeout: 30000 }
  );
}

// Entidades críticas: un solo commit (agregado + marca de aplicado).
async function applyCriticalChange(
  change: SyncLogEntry,
  payload: Record<string, unknown>,
  eventKey: string
): Promise<"applied" | "skipped" | "legacy"> {
  return prisma.$transaction(
    async (tx) => {
      const again = await tx.syncAppliedEvent.findUnique({ where: { eventId: eventKey } });
      if (again) return "skipped" as const;

      let result: "applied" | "skipped" | "legacy" = "applied";
      switch (change.entity) {
        case "sale":
          result = await applySale(tx, change, payload, eventKey);
          break;
        case "refund":
          result = await applyRefundChange(tx, change, payload, eventKey);
          break;
        case "cashentry":
          result = await applyCashEntryChange(tx, change, payload);
          break;
        case "stockmovement":
          result = await applyStockMovementChange(tx, change, payload);
          break;
        case "productbatch":
          result = await applyProductBatchChange(tx, change, payload);
          break;
        case "stockalert":
          result = await applyStockAlertChange(tx, change, payload);
          break;
        default:
          throw new Error(`unsupported critical entity: ${change.entity}`);
      }

      await tx.syncAppliedEvent.create({
        data: { eventId: eventKey, deviceId: change.deviceId, entity: change.entity, entityId: change.entityId, result },
      });
      return result;
    },
    { timeout: 30000 }
  );
}

// ─── Metadatos (LWW) ────────────────────────────────────────────────────────
// Portado de 0.9.74. Reglas nuevas:
// - `product`: nunca sobrescribe `stock` en un UPDATE; un CREATE con stock
//   registra un movimiento de apertura (la caché se deriva del libro).
// - El id local se resuelve por mapa si existe; si no, se adopta el mismo id
//   (catálogos compartidos) y se registra el mapa.

async function applyMetadataChange(
  tx: Tx,
  change: SyncLogEntry,
  entityData: Record<string, unknown>,
  eventKey: string
): Promise<void> {
  const entity = change.entity;
  const operation = change.operation;
  let entityId = change.entityId;

  const map = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity, originDeviceId: change.deviceId, originId: change.entityId } },
  });
  if (map) entityId = map.localId;

  switch (entity) {
    case "product": {
      if (operation === "DELETE") {
        await tx.product.deleteMany({ where: { id: entityId } });
        break;
      }
      const { stock: rawStock, id: _ignoredId, ...meta } = entityData;
      if (operation === "CREATE") {
        const initialStock = Number.isInteger(Number(rawStock)) ? Number(rawStock) : 0;
        const existing = await tx.product.findUnique({ where: { id: entityId }, select: { id: true } });
        if (!existing) {
          await tx.product.create({
            data: { ...(meta as unknown as Prisma.ProductUncheckedCreateInput), id: entityId, stock: 0 },
          });
        } else {
          await tx.product.update({ where: { id: entityId }, data: meta as Prisma.ProductUncheckedUpdateInput });
        }
        if (initialStock !== 0) {
          await applyStockMovements(tx, [
            {
              id: newMovementId(),
              productId: entityId,
              delta: initialStock,
              reason: "APERTURA",
              refType: "sync-product",
              refId: eventKey,
              deviceId: change.deviceId,
              idempotencyKey: `sync-product:${eventKey}`,
            },
          ]);
        }
      } else {
        // UPDATE: metadatos únicamente. El stock viaja como movimiento/venta.
        // Si el producto aún no existe localmente, el evento queda fallido y
        // se reintenta cuando llegue su CREATE (no se pierde el cambio).
        if (!(await rowExists(tx, "product", entityId))) {
          throw new Error(`missing-dependency:product#${change.entityId}`);
        }
        await tx.product.updateMany({
          where: { id: entityId },
          data: meta as Prisma.ProductUncheckedUpdateInput,
        });
      }
      await recordLocalId(tx, "product", change.deviceId, change.entityId, entityId);
      break;
    }

    case "department":
      if (operation === "DELETE") {
        await tx.department.deleteMany({ where: { id: entityId } });
      } else {
        await tx.department.upsert({
          where: { id: entityId },
          create: { ...(entityData as Prisma.DepartmentUncheckedCreateInput), id: entityId },
          update: entityData as Prisma.DepartmentUncheckedUpdateInput,
        });
      }
      await recordLocalId(tx, "department", change.deviceId, change.entityId, entityId);
      break;

    case "supplier":
      if (operation === "DELETE") {
        await tx.supplier.deleteMany({ where: { id: entityId } });
      } else {
        await tx.supplier.upsert({
          where: { id: entityId },
          create: { ...(entityData as Prisma.SupplierUncheckedCreateInput), id: entityId },
          update: entityData as Prisma.SupplierUncheckedUpdateInput,
        });
      }
      await recordLocalId(tx, "supplier", change.deviceId, change.entityId, entityId);
      break;

    case "user":
      if (operation === "DELETE") {
        await tx.user.deleteMany({ where: { id: entityId } });
      } else {
        await tx.user.upsert({
          where: { id: entityId },
          create: { ...(entityData as Prisma.UserUncheckedCreateInput), id: entityId },
          update: entityData as Prisma.UserUncheckedUpdateInput,
        });
      }
      await recordLocalId(tx, "user", change.deviceId, change.entityId, entityId);
      break;

    case "paymentmethod":
      if (operation === "DELETE") {
        await tx.paymentMethod.deleteMany({ where: { id: entityId } });
      } else {
        await tx.paymentMethod.upsert({
          where: { id: entityId },
          create: { ...(entityData as Prisma.PaymentMethodUncheckedCreateInput), id: entityId },
          update: entityData as Prisma.PaymentMethodUncheckedUpdateInput,
        });
      }
      await recordLocalId(tx, "paymentmethod", change.deviceId, change.entityId, entityId);
      break;

    case "order":
      if (operation === "CREATE") {
        const { items: orderItems, ...orderData } = entityData;
        const existing = await tx.supplierOrder.findUnique({ where: { id: entityId } });
        if (!existing) {
          await tx.supplierOrder.create({
            data: {
              ...(orderData as Prisma.SupplierOrderUncheckedCreateInput),
              items: orderItems ? { create: orderItems as unknown as Prisma.SupplierOrderItemCreateWithoutSupplierOrderInput[] } : undefined,
            } as Prisma.SupplierOrderCreateArgs["data"],
          });
        }
      } else if (operation === "UPDATE") {
        const { items: _ignoredItems, removedItemIds: _ignoredRemoved, ...updateData } = entityData;
        void _ignoredItems;
        void _ignoredRemoved;
        await tx.supplierOrder.update({ where: { id: entityId }, data: updateData as Prisma.SupplierOrderUncheckedUpdateInput });
      }
      await recordLocalId(tx, "order", change.deviceId, change.entityId, entityId);
      break;

    case "supplierorderitem":
      if (operation === "DELETE") {
        await tx.supplierOrderItem.deleteMany({ where: { id: entityId } });
      } else if (operation === "CREATE") {
        const existing = await tx.supplierOrderItem.findUnique({ where: { id: entityId } });
        if (!existing) {
          await tx.supplierOrderItem.create({ data: { ...(entityData as Prisma.SupplierOrderItemUncheckedCreateInput), id: entityId } });
        }
      } else {
        await tx.supplierOrderItem.updateMany({ where: { id: entityId }, data: entityData as Prisma.SupplierOrderItemUncheckedUpdateInput });
      }
      break;

    case "customer":
      if (operation === "DELETE") {
        await tx.customer.updateMany({ where: { id: entityId }, data: { active: false } });
      } else {
        await tx.customer.upsert({
          where: { id: entityId },
          create: { ...(entityData as Prisma.CustomerUncheckedCreateInput), id: entityId },
          update: entityData as Prisma.CustomerUncheckedUpdateInput,
        });
      }
      await recordLocalId(tx, "customer", change.deviceId, change.entityId, entityId);
      break;

    case "userwishlistitem":
    case "customerwishlistitem": {
      // Compatibilidad con dispositivos antiguos (0.4.x) que logueaban "userId"
      const clean = { ...entityData };
      delete clean.userId;
      if (operation === "DELETE") {
        await tx.customerWishlistItem.deleteMany({ where: { id: entityId } });
      } else {
        await tx.customerWishlistItem.upsert({
          where: { id: entityId },
          create: { ...(clean as Prisma.CustomerWishlistItemUncheckedCreateInput), id: entityId },
          update: clean as Prisma.CustomerWishlistItemUncheckedUpdateInput,
        });
      }
      break;
    }

    case "deliverynotice": {
      const clean = { ...entityData };
      delete clean.userId;
      if (operation === "CREATE") {
        const existing = await tx.deliveryNotice.findUnique({ where: { id: entityId } });
        if (!existing) {
          await tx.deliveryNotice.create({ data: clean as Prisma.DeliveryNoticeUncheckedCreateInput });
        }
      } else if (operation === "UPDATE") {
        await tx.deliveryNotice.updateMany({ where: { id: entityId }, data: clean as Prisma.DeliveryNoticeUncheckedUpdateInput });
      }
      break;
    }

    case "pieceslog":
      if (operation === "CREATE") {
        const existing = await tx.piecesLog.findUnique({ where: { id: entityId } });
        if (!existing) {
          await tx.piecesLog.create({ data: { ...(entityData as Prisma.PiecesLogUncheckedCreateInput), id: entityId } });
        }
      } else if (operation === "DELETE") {
        await tx.piecesLog.deleteMany({ where: { id: entityId } });
      }
      break;

    case "orderautomation":
      if (operation === "DELETE") {
        await tx.orderAutomation.deleteMany({ where: { id: entityId } });
      } else {
        const existing = await tx.orderAutomation.findUnique({ where: { id: entityId } });
        if (!existing) {
          await tx.orderAutomation.create({ data: { ...(entityData as Prisma.OrderAutomationUncheckedCreateInput), id: entityId } });
        } else {
          await tx.orderAutomation.update({ where: { id: entityId }, data: entityData as Prisma.OrderAutomationUncheckedUpdateInput });
        }
      }
      break;

    // local-only: DomainEvent, NotificationRule (no se replican).
    default:
      // Entidad desconocida: se ignora de forma visible en lugar de romper el lote.
      console.warn(`[sync] entidad no soportada: ${entity} (evento ${eventKey})`);
      break;
  }
}

// ─── Agregados críticos (ADR-0001 §2.4-2.5) ─────────────────────────────────

interface SaleItemPayload {
  productId: number;
  quantity: number;
  price: number;
  unitCost?: number;
  productName?: string;
  productBarcode?: string;
  discountAmount?: number;
  discountRuleId?: number | null;
}

interface SaleAggregatePayload {
  payloadVersion?: number;
  sale?: Record<string, unknown>;
  items?: SaleItemPayload[];
  stockDeltas?: Array<{ productId: number; delta: number }>;
  batchConsumption?: Array<{ productId: number; quantity: number }>;
  cashEntry?: Record<string, unknown>;
  stockAlerts?: Array<Record<string, unknown>>;
}

async function resolveProductForEvent(tx: Tx, change: SyncLogEntry, productRef: number, barcode?: string): Promise<number> {
  return resolveLocalId(tx, "product", change.deviceId, Number(productRef), {
    fallback: async () => {
      if (!barcode) return null;
      const prod = await tx.product.findFirst({ where: { barcode }, select: { id: true } });
      return prod?.id ?? null;
    },
  });
}

async function applySale(
  tx: Tx,
  change: SyncLogEntry,
  payload: Record<string, unknown>,
  eventKey: string
): Promise<"applied" | "skipped" | "legacy"> {
  const p = payload as SaleAggregatePayload;
  const s = (p.sale ?? payload) as Record<string, unknown>;
  const items = (s.items ?? p.items ?? []) as SaleItemPayload[];
  const isV2 = Number(p.payloadVersion ?? 1) >= 2;
  const originSaleId = Number(s.id ?? change.entityId);

  if (s.idempotencyKey) {
    const byKey = await tx.sale.findUnique({ where: { idempotencyKey: String(s.idempotencyKey) } });
    if (byKey) return "skipped";
  }

  // Si ya existe una venta mapeada para este origen, no se duplica.
  const existingMap = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity: "sale", originDeviceId: change.deviceId, originId: originSaleId } },
  });
  if (existingMap && (await rowExists(tx, "sale", existingMap.localId))) return "skipped";

  // Venta legacy (clientes <= 0.9.74): si el id ya existe, se omite como antes.
  if (!isV2 && (await rowExists(tx, "sale", originSaleId))) return "skipped";

  const userId = await resolveLocalId(tx, "user", change.deviceId, Number(s.userId));
  const paymentMethodId = s.paymentMethodId != null
    ? await resolveLocalId(tx, "paymentmethod", change.deviceId, Number(s.paymentMethodId))
    : null;
  let customerId: number | null = null;
  if (s.customerId != null) {
    try {
      customerId = await resolveLocalId(tx, "customer", change.deviceId, Number(s.customerId));
    } catch {
      customerId = null; // cliente ausente no bloquea la venta; queda null
    }
  }

  const saleItems: Array<{
    productId: number;
    quantity: number;
    price: number;
    unitCost: number;
    productName: string;
    productBarcode: string;
    discountAmount: number;
    discountRuleId: number | null;
  }> = [];
  for (const it of items) {
    const productId = await resolveProductForEvent(tx, change, it.productId, it.productBarcode);
    saleItems.push({
      productId,
      quantity: Number(it.quantity),
      price: num(it.price),
      unitCost: num(it.unitCost),
      productName: it.productName ?? "",
      productBarcode: it.productBarcode ?? "",
      discountAmount: num(it.discountAmount),
      discountRuleId: it.discountRuleId ?? null,
    });
  }

  const created = await tx.sale.create({
    data: {
      total: num(s.total),
      discountTotal: num(s.discountTotal),
      couponCode: (s.couponCode as string | null) ?? null,
      taxAmount: num(s.taxAmount),
      taxPercentage: num(s.taxPercentage),
      cashReceived: s.cashReceived != null ? num(s.cashReceived) : null,
      change: s.change != null ? num(s.change) : null,
      paymentMethodId,
      userId,
      customerId,
      customerTier: (s.customerTier as string | null) ?? null,
      idempotencyKey: (s.idempotencyKey as string | null) ?? null,
      createdAt: toDate(s.createdAt),
      items: { create: saleItems },
    },
  });
  await recordLocalId(tx, "sale", change.deviceId, originSaleId, created.id);

  if (isV2) {
    // 1) Deltas de stock como movimientos idempotentes (libro + caché).
    const deltas = Array.isArray(p.stockDeltas) ? p.stockDeltas : [];
    for (let i = 0; i < deltas.length; i++) {
      const d = deltas[i];
      const delta = Number(d.delta);
      if (!Number.isInteger(delta) || delta === 0) continue;
      const productId = await resolveProductForEvent(tx, change, d.productId);
 // Nunca dejar stock negativo en el receptor: si el equipo destino tiene
 // menos existencia que la vendida offline, se descuenta solo lo disponible
 // y se alerta el faltante (D-02). El libro registra el delta real.
 const localProduct = await tx.product.findUnique({ where: { id: productId }, select: { stock: true, name: true } });
 const stockBefore = localProduct?.stock ?? 0;
 const appliedDelta = clampDeltaToAvailable(stockBefore, delta);
 if (appliedDelta === 0) {
 if (localProduct) {
 await tx.stockAlert.create({
 data: {
 saleId: created.id,
 productId,
 productName: localProduct.name,
 quantitySold: Math.abs(delta),
 stockBefore,
 stockAfter: 0,
 shortage: Math.abs(delta),
 status: "pending",
 },
 });
 }
 continue;
 }
 await applyStockMovements(tx, [
 {
 id: newMovementId(),
 productId,
 delta: appliedDelta,
 reason: "VENTA",
 refType: "sale",
 refId: String(created.id),
 deviceId: change.deviceId,
 idempotencyKey: `sync:${eventKey}:${d.productId}:${i}`,
 },
 ]);
 if (appliedDelta !== delta && localProduct) {
 await tx.stockAlert.create({
 data: {
 saleId: created.id,
 productId,
 productName: localProduct.name,
 quantitySold: Math.abs(delta),
 stockBefore,
 stockAfter: 0,
 shortage: Math.abs(delta - appliedDelta),
 status: "pending",
 },
 });
 }
 }

 // 2) Consumo de lotes por cantidad (FEFO local).
    for (const b of p.batchConsumption ?? []) {
      if (!b || !b.quantity) continue;
      const productId = await resolveProductForEvent(tx, change, b.productId);
      await consumeBatch(tx, productId, Number(b.quantity));
    }

    // 3) Caja del cobro.
    if (p.cashEntry) {
      const ce = p.cashEntry;
      const cashMethodId = ce.paymentMethodId != null
        ? await resolveLocalId(tx, "paymentmethod", change.deviceId, Number(ce.paymentMethodId)).catch(() => paymentMethodId)
        : paymentMethodId;
      const cashUserId = ce.userId != null
        ? await resolveLocalId(tx, "user", change.deviceId, Number(ce.userId)).catch(() => userId)
        : userId;
      const originCashId = ce.id != null ? Number(ce.id) : null;
      const already = originCashId != null
        ? await tx.syncEntityMap.findUnique({
            where: { entity_originDeviceId_originId: { entity: "cashentry", originDeviceId: change.deviceId, originId: originCashId } },
          })
        : null;
      if (!already) {
        const cash = await tx.cashEntry.create({
          data: {
            type: String(ce.type ?? "INCOME"),
            category: String(ce.category ?? "sales"),
            amount: num(ce.amount, created.total),
            description: String(ce.description ?? `Venta #${created.id}`),
            saleId: created.id,
            paymentMethodId: cashMethodId ?? null,
            userId: cashUserId,
            recordedAt: toDate(ce.recordedAt),
          },
        });
        if (originCashId != null) {
          await recordLocalId(tx, "cashentry", change.deviceId, originCashId, cash.id);
        }
      }
    }

    // 4) Alertas de faltante.
    for (const a of p.stockAlerts ?? []) {
      if (!a) continue;
      const productId = await resolveProductForEvent(tx, change, Number(a.productId));
      const originAlertId = a.id != null ? Number(a.id) : null;
      if (originAlertId != null) {
        const already = await tx.syncEntityMap.findUnique({
          where: { entity_originDeviceId_originId: { entity: "stockalert", originDeviceId: change.deviceId, originId: originAlertId } },
        });
        if (already) continue;
      }
      const alert = await tx.stockAlert.create({
        data: {
          saleId: created.id,
          productId,
          productName: String(a.productName ?? ""),
          quantitySold: Number(a.quantitySold ?? 0),
          stockBefore: Number(a.stockBefore ?? 0),
          stockAfter: Number(a.stockAfter ?? 0),
          shortage: Number(a.shortage ?? 0),
          status: String(a.status ?? "pending"),
        },
      });
      if (originAlertId != null) {
        await recordLocalId(tx, "stockalert", change.deviceId, originAlertId, alert.id);
      }
    }
  }

  return isV2 ? "applied" : "legacy";
}

async function applyRefundChange(
  tx: Tx,
  change: SyncLogEntry,
  payload: Record<string, unknown>,
  eventKey: string
): Promise<"applied" | "skipped"> {
  const originRefundId = Number(payload.id ?? change.entityId);
  const already = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity: "refund", originDeviceId: change.deviceId, originId: originRefundId } },
  });
  if (already) return "skipped";

  const saleId = await resolveLocalId(tx, "sale", change.deviceId, Number(payload.saleId));
  const productId = await resolveProductForEvent(tx, change, Number(payload.productId));
  const userId = await resolveLocalId(tx, "user", change.deviceId, Number(payload.userId));
  const created = await tx.refund.create({
    data: {
      saleId,
      productId,
      quantity: Number(payload.quantity ?? 0),
      amount: num(payload.amount),
      reason: String(payload.reason ?? ""),
      userId,
    },
  });
  await recordLocalId(tx, "refund", change.deviceId, originRefundId, created.id);

  const delta = Number(payload.stockDelta ?? payload.quantity ?? 0);
  if (Number.isInteger(delta) && delta !== 0) {
    await applyStockMovements(tx, [
      {
        id: newMovementId(),
        productId,
        delta,
        reason: "DEVOLUCION",
        refType: "refund",
        refId: String(created.id),
        deviceId: change.deviceId,
        idempotencyKey: `sync:${eventKey}:stock`,
      },
    ]);
  }

  if (payload.cashEntry && typeof payload.cashEntry === "object") {
    const ce = payload.cashEntry as Record<string, unknown>;
    const pmId = ce.paymentMethodId != null
      ? await resolveLocalId(tx, "paymentmethod", change.deviceId, Number(ce.paymentMethodId)).catch(() => null)
      : null;
    const originCashId = ce.id != null ? Number(ce.id) : null;
    const cashAlready = originCashId != null
      ? await tx.syncEntityMap.findUnique({
          where: { entity_originDeviceId_originId: { entity: "cashentry", originDeviceId: change.deviceId, originId: originCashId } },
        })
      : null;
    if (!cashAlready) {
      const cash = await tx.cashEntry.create({
        data: {
          type: String(ce.type ?? "EXPENSE"),
          category: String(ce.category ?? "refund"),
          amount: num(ce.amount ?? payload.amount),
          description: String(ce.description ?? `Reembolso Venta #${saleId}`),
          saleId,
          paymentMethodId: pmId,
          userId,
        },
      });
      if (originCashId != null) await recordLocalId(tx, "cashentry", change.deviceId, originCashId, cash.id);
    }
  }
  return "applied";
}

async function applyCashEntryChange(
  tx: Tx,
  change: SyncLogEntry,
  payload: Record<string, unknown>
): Promise<"applied" | "skipped"> {
  const originId = Number(payload.id ?? change.entityId);
  const already = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity: "cashentry", originDeviceId: change.deviceId, originId } },
  });
  if (already) return "skipped";
  if (change.operation === "DELETE") return "applied";

  const saleId = payload.saleId != null
    ? await resolveLocalId(tx, "sale", change.deviceId, Number(payload.saleId)).catch(() => null)
    : null;
  const paymentMethodId = payload.paymentMethodId != null
    ? await resolveLocalId(tx, "paymentmethod", change.deviceId, Number(payload.paymentMethodId)).catch(() => null)
    : null;
  const userId = await resolveLocalId(tx, "user", change.deviceId, Number(payload.userId));
  const created = await tx.cashEntry.create({
    data: {
      type: String(payload.type ?? "INCOME"),
      category: String(payload.category ?? "other"),
      amount: num(payload.amount),
      description: String(payload.description ?? ""),
      saleId,
      paymentMethodId,
      userId,
      recordedAt: toDate(payload.recordedAt),
    },
  });
  await recordLocalId(tx, "cashentry", change.deviceId, originId, created.id);
  return "applied";
}

async function applyStockMovementChange(
  tx: Tx,
  change: SyncLogEntry,
  payload: Record<string, unknown>
): Promise<"applied" | "skipped"> {
  if (change.operation === "DELETE") return "skipped";
  const productId = await resolveProductForEvent(tx, change, Number(payload.productId));
  const delta = Number(payload.delta);
  if (!Number.isInteger(delta) || delta === 0) throw new Error("invalid stockmovement delta");
  const idempotencyKey = String(
    payload.idempotencyKey || `sync:${change.deviceId}:${change.entityId}:${change.syncVersion}`
  );
  const existing = await tx.stockMovement.findUnique({ where: { idempotencyKey } });
 if (existing) return "skipped";
 // El receptor tampoco permite stock negativo: recorta el delta al disponible.
 const localProduct = await tx.product.findUnique({ where: { id: productId }, select: { stock: true } });
 const appliedDelta = clampDeltaToAvailable(localProduct?.stock ?? 0, delta);
 if (appliedDelta === 0) return "skipped";

 await applyStockMovements(tx, [
 {
 id: newMovementId(),
 productId,
 delta: appliedDelta,
 reason: String(payload.reason ?? "SYNC"),
 refType: payload.refType != null ? String(payload.refType) : null,
 refId: payload.refId != null ? String(payload.refId) : null,
 actorId: payload.actorId != null ? Number(payload.actorId) : null,
 deviceId: change.deviceId,
      idempotencyKey,
    },
  ]);
  return "applied";
}

async function applyProductBatchChange(
  tx: Tx,
  change: SyncLogEntry,
  payload: Record<string, unknown>
): Promise<"applied" | "skipped"> {
  const originBatchId = Number(payload.id ?? change.entityId);
  const map = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity: "productbatch", originDeviceId: change.deviceId, originId: originBatchId } },
  });
  if (change.operation === "DELETE") {
    if (map) await tx.productBatch.deleteMany({ where: { id: map.localId } });
    return "applied";
  }

  const productId = await resolveProductForEvent(tx, change, Number(payload.productId));
  const data = {
    quantity: Number(payload.quantity ?? 0),
    expiresAt: payload.expiresAt ? toDate(payload.expiresAt) : null,
    costPrice: num(payload.costPrice),
  };

  if (map) {
    await tx.productBatch.updateMany({ where: { id: map.localId }, data });
    return "applied";
  }
  if (await rowExists(tx, "productbatch", originBatchId)) {
    // El lote se creó localmente con el mismo id (catálogo adoptado).
    await tx.productBatch.updateMany({ where: { id: originBatchId }, data });
    await recordLocalId(tx, "productbatch", change.deviceId, originBatchId, originBatchId);
    return "applied";
  }
  const created = await tx.productBatch.create({
    data: { productId, quantity: data.quantity, expiresAt: data.expiresAt, costPrice: data.costPrice },
  });
  await recordLocalId(tx, "productbatch", change.deviceId, originBatchId, created.id);
  return "applied";
}

async function applyStockAlertChange(
  tx: Tx,
  change: SyncLogEntry,
  payload: Record<string, unknown>
): Promise<"applied" | "skipped"> {
  const originId = Number(payload.id ?? change.entityId);
  const map = await tx.syncEntityMap.findUnique({
    where: { entity_originDeviceId_originId: { entity: "stockalert", originDeviceId: change.deviceId, originId } },
  });
  if (change.operation === "DELETE") {
    if (map) await tx.stockAlert.deleteMany({ where: { id: map.localId } });
    return "applied";
  }
  if (map) {
    await tx.stockAlert.updateMany({
      where: { id: map.localId },
      data: { status: String(payload.status ?? "pending"), ackedBy: payload.ackedBy != null ? Number(payload.ackedBy) : null, ackedAt: payload.ackedAt ? toDate(payload.ackedAt) : null },
    });
    return "applied";
  }
  const saleId = await resolveLocalId(tx, "sale", change.deviceId, Number(payload.saleId));
  const productId = await resolveProductForEvent(tx, change, Number(payload.productId));
  const created = await tx.stockAlert.create({
    data: {
      saleId,
      productId,
      productName: String(payload.productName ?? ""),
      quantitySold: Number(payload.quantitySold ?? 0),
      stockBefore: Number(payload.stockBefore ?? 0),
      stockAfter: Number(payload.stockAfter ?? 0),
      shortage: Number(payload.shortage ?? 0),
      status: String(payload.status ?? "pending"),
    },
  });
  await recordLocalId(tx, "stockalert", change.deviceId, originId, created.id);
  return "applied";
}

// Get latest sync version
export async function getLatestSyncVersion(): Promise<number> {
  const latest = await prisma.syncLog.findFirst({
    orderBy: { syncVersion: "desc" },
    select: { syncVersion: true },
  });
  return latest ? Number(latest.syncVersion) : 0;
}

// Get device statistics
export async function getSyncStats() {
  const [total, unsynced, lastTimestamp] = await Promise.all([
    prisma.syncLog.count(),
    prisma.syncLog.count({ where: { synced: false } }),
    prisma.syncLog.findFirst({
      orderBy: { timestamp: "desc" },
      select: { timestamp: true },
    }),
  ]);

  return {
    totalChanges: total,
    pendingSync: unsynced,
    lastChangeAt: lastTimestamp?.timestamp?.toISOString() || null,
  };
}
