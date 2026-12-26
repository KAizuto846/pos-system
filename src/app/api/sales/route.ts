import { auth } from "@/lib/auth";
import { initializePrisma, prisma } from "@/lib/db";
import { saleSchema } from "@/lib/validations";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { consumeBatch } from "@/lib/stock";
import { applyStockMovements, newMovementId } from "@/lib/stock-movements";
import { fromCents, round2, toCents } from "@/lib/money";
import { logAudit, getClientIp } from "@/lib/audit";
import { parseLocalDate } from "@/lib/date-range";
import { emitDomainEvent } from "@/lib/domain-events";
import type { Prisma } from "@prisma/client";

function positiveInt(value: string | null, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const page = positiveInt(searchParams.get("page"), 1);
    const limit = Math.min(positiveInt(searchParams.get("limit"), 50), 100);
    const skip = (page - 1) * limit;
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const createdAt: { gte?: Date; lte?: Date } = {};

    if (startDate) {
      const start = parseLocalDate(startDate, "start");
      if (!start) {
        return Response.json({ error: "startDate inválida" }, { status: 400 });
      }
      createdAt.gte = start;
    }

    if (endDate) {
      const end = parseLocalDate(endDate, "end");
      if (!end) {
        return Response.json({ error: "endDate inválida" }, { status: 400 });
      }
      createdAt.lte = end;
    }

    // FEAT-02: filtros combinables de ventas (texto y metodo de pago con las fechas).
 const qSale = (searchParams.get("q") || "").trim();
 const paymentMethodId = positiveInt(searchParams.get("paymentMethodId"), 0);
 const andSale: Record<string, unknown>[] = [];
 if (Object.keys(createdAt).length > 0) andSale.push({ createdAt });
 if (paymentMethodId > 0) andSale.push({ paymentMethodId });
 if (qSale) {
 const or: Record<string, unknown>[] = [
 { items: { some: { product: { name: { contains: qSale } } } } },
 { items: { some: { product: { barcode: { contains: qSale } } } } },
 { paymentMethod: { name: { contains: qSale } } },
 { user: { name: { contains: qSale } } },
 ];
 if (/^#?\d+$/.test(qSale)) or.unshift({ id: parseInt(qSale.replace("#", ""), 10) });
 andSale.push({ OR: or });
 }
 const where = andSale.length > 0 ? { AND: andSale } : {};
    const [sales, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        select: {
          id: true,
          total: true,
          discountTotal: true,
          cashReceived: true,
          change: true,
          paymentMethodId: true,
          userId: true,
          customerId: true,
          createdAt: true,
          items: {
            select: {
              id: true,
              productId: true,
              quantity: true,
              price: true,
              product: { select: { id: true, name: true, barcode: true } },
            },
          },
          paymentMethod: { select: { id: true, name: true } },
          user: { select: { name: true } },
          refunds: {
            select: {
              id: true,
              productId: true,
              quantity: true,
              amount: true,
              reason: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.sale.count({ where }),
    ]);

    return Response.json({
      sales,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: skip + sales.length < total,
      },
    });
  } catch (error) {
    console.error("Error listing sales:", error);
    return Response.json({ error: "Error al obtener ventas" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json();
    const parsed = saleSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        { error: "Datos inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const userId = parseInt(session.user.id, 10);
    const isAdmin = session.user.role === "ADMIN";

    await initializePrisma();

    // ── Idempotencia del checkout (ADR-0001 §2.6) ─────────────────────────
    // Un reintento con la misma idempotencyKey devuelve la venta existente.
    if (data.idempotencyKey) {
      const existing = await prisma.sale.findUnique({
        where: { idempotencyKey: data.idempotencyKey },
        include: {
          items: { include: { product: true } },
          paymentMethod: true,
          user: { select: { name: true } },
        },
      });
      if (existing) {
        return Response.json({ ...existing, idempotentReplay: true, stockAlerts: [], taxesApplied: [] }, { status: 200 });
      }
    }

    // ── Catálogo: el precio del servidor es la fuente de verdad (D-05) ────
    const productIds = Array.from(new Set(data.items.map((i) => i.productId)));
    const catalog = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true,
        name: true,
        barcode: true,
        price: true,
        cost: true,
        stock: true,
        active: true,
        departmentId: true,
        supplierId: true,
        pieceOfProductId: true,
        piecesPerUnit: true,
      },
    });
    const catalogMap = new Map(catalog.map((prod) => [prod.id, prod]));

    for (const item of data.items) {
      const prod = catalogMap.get(item.productId);
      if (!prod) {
        return Response.json({ error: `Producto con ID ${item.productId} no encontrado` }, { status: 400 });
      }
      if (!prod.active) {
        return Response.json(
          { error: `"${prod.name}" está dado de baja y no se puede cobrar.` },
          { status: 400 }
        );
      }
    }

    interface SaleLine {
      productId: number;
      quantity: number;
      baseCents: number;
      overrideReason: string | null;
    }

    // Un renglón por producto (cantidades sumadas). Un precio distinto al del
    // catálogo solo se acepta para ADMIN, con motivo auditado y dentro de rango.
    const lineMap = new Map<number, SaleLine>();
    for (const item of data.items) {
      const prod = catalogMap.get(item.productId)!;
      const catalogCents = toCents(prod.price);
      let baseCents = catalogCents;
      let overrideReason: string | null = null;

      if (item.price !== undefined && toCents(item.price) !== catalogCents) {
        if (!isAdmin) {
          return Response.json(
            { error: `El precio de "${prod.name}" no coincide con el catálogo y tu rol no puede modificarlo.` },
            { status: 400 }
          );
        }
        if (!item.priceOverrideReason) {
          return Response.json(
            { error: `Indica el motivo del cambio de precio de "${prod.name}".` },
            { status: 400 }
          );
        }
        if (item.price < 0 || toCents(item.price) > catalogCents * 10) {
          return Response.json(
            { error: `Precio manual fuera de rango para "${prod.name}".` },
            { status: 400 }
          );
        }
        baseCents = toCents(item.price);
        overrideReason = item.priceOverrideReason;
      }

      const prev = lineMap.get(item.productId);
      if (prev) {
        if (prev.baseCents !== baseCents) {
          return Response.json(
            { error: `El producto "${prod.name}" aparece con precios distintos en la venta.` },
            { status: 400 }
          );
        }
        prev.quantity += item.quantity;
        prev.overrideReason = prev.overrideReason ?? overrideReason;
      } else {
        lineMap.set(item.productId, { productId: item.productId, quantity: item.quantity, baseCents, overrideReason });
      }
    }
    const lines = Array.from(lineMap.values());
    const overrideAudit = lines
      .filter((l) => l.overrideReason)
      .map((l) => ({
        productId: l.productId,
        productName: catalogMap.get(l.productId)?.name ?? "",
        catalogPrice: catalogMap.get(l.productId)?.price ?? 0,
        soldPrice: fromCents(l.baseCents),
        reason: l.overrideReason,
      }));

    const result = await prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        // Re-chequeo de idempotencia dentro de la transacción (carrera).
        if (data.idempotencyKey) {
          const existing = await tx.sale.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
            include: {
              items: { include: { product: true } },
              paymentMethod: true,
              user: { select: { name: true } },
            },
          });
          if (existing) {
            return {
              sale: existing,
              cashEntry: null,
              stockAlerts: [] as Array<{ id: number; productName: string; quantitySold: number; shortage: number }>,
              openedPieces: [],
              taxesApplied: [] as { ruleId: number; name: string; percentage: number; amount: number }[],
              taxAmount: 0,
              taxBase: 0,
              taxPercentage: 0,
              stockShortages: [],
              overrideAudit: [],
              idempotentReplay: true,
            };
          }
        }

        const deviceId = getDeviceId();
        const now = new Date();

        const productsInTx = await tx.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            name: true,
            barcode: true,
            price: true,
            cost: true,
            stock: true,
            active: true,
            departmentId: true,
            supplierId: true,
            pieceOfProductId: true,
            piecesPerUnit: true,
          },
        });
        const productMap = new Map(productsInTx.map((prod) => [prod.id, prod]));

        // ── Stock: deltas netos por producto + libro de movimientos ────────
        const stockDeltas = new Map<number, number>();
        const addDelta = (productId: number, delta: number) =>
          stockDeltas.set(productId, (stockDeltas.get(productId) ?? 0) + delta);
        const openedBoxes = new Map<number, number>();
        const openedPieces: Array<{ boxId: number; pieceId: number; pieces: number; logId: number; createdAt: Date }> = [];
        const stockShortages: Array<{
          productId: number;
          productName: string;
          quantitySold: number;
          stockBefore: number;
          stockAfter: number;
          shortage: number;
        }> = [];
        const batchConsumption: Array<{ productId: number; quantity: number }> = [];

        for (const line of lines) {
          const prod = productMap.get(line.productId)!;
          let available = prod.stock;

          // Pieza sin stock: abrir cajas (una por una) como en 0.9.74.
          if (available < line.quantity && prod.pieceOfProductId) {
            for (let guard = 0; guard < 100 && available < line.quantity; guard++) {
              const box = await tx.product.findUnique({
                where: { id: prod.pieceOfProductId },
                select: { id: true, stock: true, piecesPerUnit: true },
              });
              const alreadyOpened = box ? openedBoxes.get(box.id) ?? 0 : 0;
              if (!box || box.stock - alreadyOpened < 1) break;
              const pieces = box.piecesPerUnit ?? prod.piecesPerUnit ?? 0;
              if (pieces < 1) break;

              const log = await tx.piecesLog.create({
                data: { boxProductId: box.id, pieces, source: "sale" },
              });
              openedBoxes.set(box.id, alreadyOpened + 1);
              openedPieces.push({
                boxId: box.id,
                pieceId: line.productId,
                pieces,
                logId: log.id,
                createdAt: log.createdAt,
              });
              addDelta(box.id, -1);
              addDelta(line.productId, pieces);
              available += pieces;
            }
          }

          if (available < line.quantity) {
 // D-01 (actualizada en POLISH-01): el inventario nunca puede quedar negativo.
 // El servidor rechaza la venta completa; el cliente muestra el motivo.
 throw new Error(
 `Stock insuficiente para ${prod.name}: disponible ${Math.max(available, 0)}, solicitado ${line.quantity}`
 );
 }

 addDelta(line.productId, -line.quantity);
          batchConsumption.push({ productId: line.productId, quantity: line.quantity });
          await consumeBatch(tx, line.productId, line.quantity, { now });
        }

        // ── Impuestos (servidor = fuente de verdad) ────────────────────────
        const { getTaxRules, applyTaxToPrice, taxMatchesScope, isTaxActive, parseTaxConditions } = await import("@/lib/tax-rule");
        const { conditionsMet } = await import("@/lib/tax-pricing");
        const taxRules = await getTaxRules();

        const taxBaseCents = lines.reduce((sum, l) => sum + l.baseCents * l.quantity, 0);
        const cartTotalForTax = fromCents(taxBaseCents);
        const taxedCents = new Map<number, number>(lines.map((l) => [l.productId, l.baseCents]));
        const taxesApplied: { ruleId: number; name: string; percentage: number; amount: number }[] = [];
        let taxAmountCents = 0;
        const hourMinutes = now.getHours() * 60 + now.getMinutes();

        for (const rule of taxRules) {
          if (!isTaxActive(rule, now) || rule.percentage <= 0) continue;
          const ctx = { paymentMethodId: data.paymentMethodId, hourMinutes, isRuleActiveNow: () => true };
          const pricingLines = lines.map((l) => {
            const prod = productMap.get(l.productId)!;
            return {
              productId: l.productId,
              quantity: l.quantity,
              basePrice: fromCents(l.baseCents),
              supplierId: prod.supplierId,
              departmentId: prod.departmentId,
            };
          });
          if (!conditionsMet({ ...rule, conditions: parseTaxConditions(rule.taxConditions) }, pricingLines, ctx, cartTotalForTax)) continue;

          let ruleAmountCents = 0;
          const next = new Map(taxedCents);
          for (const l of lines) {
            const prod = productMap.get(l.productId)!;
            if (!taxMatchesScope(rule, { supplierId: prod.supplierId, departmentId: prod.departmentId, price: prod.price })) continue;
            const currentCents = taxedCents.get(l.productId) ?? l.baseCents;
            const finalCents = toCents(applyTaxToPrice(rule, fromCents(currentCents)));
            next.set(l.productId, finalCents);
            ruleAmountCents += (finalCents - currentCents) * l.quantity;
          }
          if (ruleAmountCents > 0) {
            for (const [productId, cents] of next) taxedCents.set(productId, cents);
            taxesApplied.push({
              ruleId: rule.id,
              name: rule.name || `Impuesto ${rule.id}`,
              percentage: rule.percentage,
              amount: fromCents(ruleAmountCents),
            });
            taxAmountCents += ruleAmountCents;
          }
        }
        const taxActive = taxesApplied.length > 0;
        const taxPercentage = taxesApplied.reduce((sum, t) => sum + t.percentage, 0);

        // ── Descuentos: motor único (servidor) + tope manual por rol ───────
        const { priceCart } = await import("@/lib/pricing");
        const { loadRulesForPricing } = await import("@/lib/discount-rules");
        const [discountRules, saleCustomer, salePm] = await Promise.all([
          loadRulesForPricing(),
          data.customerId
            ? tx.customer.findUnique({ where: { id: data.customerId }, select: { tier: true, purchaseCount: true } })
            : Promise.resolve(null),
          tx.paymentMethod.findUnique({ where: { id: data.paymentMethodId }, select: { name: true, affectsCash: true } }),
        ]);
        if (!salePm) throw new Error("Método de pago no encontrado");

        const cartLines = lines.map((l) => {
          const prod = productMap.get(l.productId)!;
          return {
            productId: l.productId,
            departmentId: prod.departmentId,
            supplierId: prod.supplierId,
            price: fromCents(taxedCents.get(l.productId) ?? l.baseCents),
            cost: prod.cost,
            quantity: l.quantity,
          };
        });
        const priced = priceCart(cartLines, discountRules, {
          now,
          customerTier: saleCustomer?.tier ?? null,
          paymentMethodName: salePm.name ?? null,
          couponCode: data.couponCode && data.couponCode.trim() ? data.couponCode.trim().toUpperCase() : null,
          firstPurchase: Boolean(saleCustomer) && (saleCustomer?.purchaseCount ?? 0) === 0,
          role: session.user.role === "ADMIN" ? "ADMIN" : session.user.role === "CASHIER" ? "CASHIER" : "HELPER",
        });

        const subtotalCents = lines.reduce((sum, l) => sum + (taxedCents.get(l.productId) ?? l.baseCents) * l.quantity, 0);
        const engineDiscountCents = priced.discounts.length > 0 ? toCents(priced.discountTotal) : 0;
        const clientDiscountCents = toCents(data.discountTotal || 0);
        const discountCents = Math.max(0, Math.min(engineDiscountCents > 0 ? engineDiscountCents : clientDiscountCents, subtotalCents));

        if (!isAdmin && engineDiscountCents === 0 && clientDiscountCents > 0) {
          const capRow = await tx.appSetting.findUnique({ where: { key: "pos.maxManualDiscountPercent" } });
          const capPct = Math.min(100, Math.max(0, Number(capRow?.value ?? 15)));
          const capAmountCents = Math.round((subtotalCents * capPct) / 100);
          if (clientDiscountCents > capAmountCents + 1) {
            throw new Error(
              `descuento manual de $${fromCents(clientDiscountCents).toFixed(2)} supera el tope de ${capPct}% ($${fromCents(capAmountCents).toFixed(2)}) para tu rol; pide autorización a un administrador`
            );
          }
        }

        const totalCents = subtotalCents - discountCents;

        // ── Efectivo recibido y cambio (recalculado en el servidor) ────────
        let cashReceived: number | null = data.cashReceived ?? null;
        let change: number | null = null;
        if (salePm.affectsCash && cashReceived != null) {
          const receivedCents = toCents(cashReceived);
          if (receivedCents < totalCents) throw new Error("Efectivo recibido insuficiente");
          change = fromCents(receivedCents - totalCents);
        } else if (!salePm.affectsCash) {
          cashReceived = data.cashReceived ?? null;
          change = null;
        }

        // ── Venta (agregado con snapshot de líneas) ────────────────────────
        const newSale = await tx.sale.create({
          data: {
            total: fromCents(totalCents),
            discountTotal: fromCents(discountCents),
            couponCode: data.couponCode && data.couponCode.trim() ? data.couponCode.trim().toUpperCase() : null,
            discounts: {
              create: priced.discounts.map((d) => ({
                ruleId: d.ruleId,
                name: d.name,
                kind: d.kind,
                amount: round2(d.amount),
                base: round2(d.base),
                scopeRef: d.scopeRef || "",
              })),
            },
            taxAmount: fromCents(taxAmountCents),
            taxPercentage: taxActive ? taxPercentage : 0,
            cashReceived,
            change,
            paymentMethodId: data.paymentMethodId,
            userId,
            customerId: data.customerId || null,
            customerTier: saleCustomer?.tier ?? null,
            idempotencyKey: data.idempotencyKey ?? null,
            items: {
              create: lines.map((l) => {
                const prod = productMap.get(l.productId)!;
                const unitCents = taxedCents.get(l.productId) ?? l.baseCents;
                return {
                  productId: l.productId,
                  quantity: l.quantity,
                  price: fromCents(unitCents),
                  unitCost: prod.cost,
                  productName: prod.name,
                  productBarcode: prod.barcode,
                };
              }),
            },
          },
          include: {
            items: { include: { product: true } },
            paymentMethod: true,
            user: { select: { name: true } },
          },
        });

        // ── Lealtad del cliente ────────────────────────────────────────────
        if (data.customerId) {
          const customer = await tx.customer.update({
            where: { id: data.customerId },
            data: {
              purchaseCount: { increment: 1 },
              totalSpent: { increment: newSale.total },
              lastPurchaseAt: now,
            },
          });
          const { getLoyaltyTiers, resolveTierKey } = await import("@/lib/loyalty");
          const loyaltyTiers = await getLoyaltyTiers();
          const newTier = resolveTierKey(loyaltyTiers, {
            purchaseCount: customer.purchaseCount,
            totalSpent: customer.totalSpent,
            tierOverride: customer.tierOverride,
          });
          if (newTier !== customer.tier) {
            await tx.customer.update({
              where: { id: data.customerId },
              data: { tier: newTier, tierSince: now },
            });
          }
        }

        // ── Caja: solo métodos que afectan efectivo (D-07) ─────────────────
        let cashEntry: { id: number; type: string; category: string; amount: number; paymentMethodId: number | null; userId: number } | null = null;
        if (salePm.affectsCash) {
          const ce = await tx.cashEntry.create({
            data: {
              type: "INCOME",
              category: "sales",
              amount: newSale.total,
              description: `Venta #${newSale.id}`,
              saleId: newSale.id,
              paymentMethodId: data.paymentMethodId,
              userId,
            },
          });
          cashEntry = {
            id: ce.id,
            type: ce.type,
            category: ce.category,
            amount: ce.amount,
            paymentMethodId: ce.paymentMethodId,
            userId: ce.userId,
          };
        }

        // ── Libro de movimientos de stock (ADR-0002) ───────────────────────
        const movementInputs = [];
        let movementSeq = 0;
        for (const [productId, delta] of Array.from(stockDeltas.entries())) {
          if (delta === 0) continue;
          movementSeq++;
          movementInputs.push({
            id: newMovementId(),
            productId,
            delta,
            reason: "VENTA",
            refType: "sale",
            refId: String(newSale.id),
            actorId: userId,
            deviceId,
            idempotencyKey: `sale:${data.idempotencyKey ?? newSale.id}:${productId}:${movementSeq}`,
          });
        }
        if (movementInputs.length > 0) {
          await applyStockMovements(tx, movementInputs);
        }

        // ── Alertas de faltante ────────────────────────────────────────────
        const createdStockAlerts = [];
        for (const s of stockShortages) {
          const alert = await tx.stockAlert.create({
            data: {
              saleId: newSale.id,
              productId: s.productId,
              productName: s.productName,
              quantitySold: s.quantitySold,
              stockBefore: s.stockBefore,
              stockAfter: s.stockAfter,
              shortage: s.shortage,
              status: "pending",
            },
          });
          createdStockAlerts.push({
            id: alert.id,
            productId: alert.productId,
            productName: alert.productName,
            quantitySold: alert.quantitySold,
            stockBefore: alert.stockBefore,
            stockAfter: alert.stockAfter,
            shortage: alert.shortage,
            status: alert.status,
          });
        }

        // ── Outbox durable: mismo commit que la venta (P0-SALE-02) ─────────
        const eventId = data.idempotencyKey ? `sale:${data.idempotencyKey}` : undefined;
        const saleEventPayload = {
          payloadVersion: 2,
          sale: {
            id: newSale.id,
            total: newSale.total,
            discountTotal: newSale.discountTotal,
            couponCode: newSale.couponCode,
            taxAmount: newSale.taxAmount,
            taxPercentage: newSale.taxPercentage,
            cashReceived: newSale.cashReceived,
            change: newSale.change,
            paymentMethodId: newSale.paymentMethodId,
            userId: newSale.userId,
            customerId: newSale.customerId,
            customerTier: newSale.customerTier,
            idempotencyKey: data.idempotencyKey ?? null,
            createdAt: newSale.createdAt.toISOString(),
            items: newSale.items.map((it) => ({
              productId: it.productId,
              quantity: it.quantity,
              price: it.price,
              unitCost: it.unitCost,
              productName: it.productName,
              productBarcode: it.productBarcode,
              discountAmount: it.discountAmount,
            })),
          },
          stockDeltas: Array.from(stockDeltas.entries()).map(([productId, delta]) => ({ productId, delta })),
          batchConsumption,
          cashEntry,
          stockAlerts: createdStockAlerts,
          openedPieces: openedPieces.map((o) => ({ boxId: o.boxId, pieceId: o.pieceId, pieces: o.pieces })),
        };
        await logChange(deviceId, "CREATE", "sale", newSale.id, saleEventPayload, { tx, eventId });

        return {
          sale: newSale,
          cashEntry,
          stockAlerts: createdStockAlerts,
          openedPieces,
          taxesApplied,
          taxAmount: fromCents(taxAmountCents),
          taxBase: fromCents(taxBaseCents),
          taxPercentage: taxActive ? taxPercentage : 0,
          stockShortages,
          overrideAudit,
          idempotentReplay: false,
        };
      },
      { timeout: 30000 }
    );

    if (!result.idempotentReplay) {
      const { sale } = result;
      broadcast("sale:create", { id: sale.id, total: sale.total });
      // Bus de dominio (§0.2): alimenta avisos, reportes y automatizaciones sin
      // acoplar la venta a sus consumidores. Si el bus falla, la venta ya está hecha.
      void emitDomainEvent("sale.created", {
        saleId: sale.id,
        total: sale.total,
        userId,
        customerId: data.customerId ?? null,
        items: sale.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          price: i.price,
        })),
      });
      void logAudit({
        userId,
        userName: session.user.name,
        userRole: session.user.role,
        action: "create",
        entity: "sale",
        entityId: sale.id,
        description: `Venta registrada #${sale.id} por ${sale.total}`,
        details: {
          total: sale.total,
          descuento: sale.discountTotal,
          ...(sale.cashReceived != null ? { recibido: sale.cashReceived, cambio: sale.change } : {}),
          ...(data.customerId ? { clienteId: data.customerId } : {}),
          productos: sale.items.map((i) => ({
            producto: i.product.name,
            codigo: i.product.barcode || null,
            cantidad: i.quantity,
            precio: i.price,
            stockRestante: i.product.stock,
          })),
          ...(result.openedPieces.length > 0
            ? { cajasAbiertas: result.openedPieces.map((o) => ({ cajaId: o.boxId, piezas: o.pieces })) }
            : {}),
          ...(result.stockShortages.length > 0
            ? {
                cobrosSinStock: result.stockShortages.map((s) => ({
                  producto: s.productName,
                  stockAntes: s.stockBefore,
                  stockDespues: s.stockAfter,
                  faltante: s.shortage,
                })),
              }
            : {}),
          ...(result.overrideAudit.length > 0 ? { preciosManuales: result.overrideAudit } : {}),
        },
        after: { total: sale.total, items: sale.items.map((i) => ({ producto: i.product.name, cantidad: i.quantity, precio: i.price })) },
        ip: getClientIp(request),
      });
      if (result.stockAlerts.length > 0) {
        broadcast("stock-alert:change", { count: result.stockAlerts.length });
      }
      for (const opened of result.openedPieces) {
        broadcast("product:stock", { id: opened.boxId, stock: undefined });
      }
    }

    const { sale, ...meta } = result;
    return Response.json(
      {
        ...sale,
        taxBase: meta.taxBase,
        taxAmount: meta.taxAmount,
        taxPercentage: meta.taxPercentage,
        taxesApplied: meta.taxesApplied,
        stockAlerts: meta.stockAlerts.map((a) => ({
          id: a.id,
          productName: a.productName,
          quantitySold: a.quantitySold,
          shortage: a.shortage,
        })),
        ...(meta.overrideAudit.length > 0 ? { priceOverrides: meta.overrideAudit } : {}),
        ...(meta.idempotentReplay ? { idempotentReplay: true } : {}),
      },
      { status: meta.idempotentReplay ? 200 : 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear venta";
    console.error("Error creating sale:", error);

    const clientError =
      message.includes("no encontrado") ||
      message.includes("insuficiente") ||
      message.includes("descuento manual") ||
      message.includes("no coincide con el catálogo") ||
      message.includes("motivo del cambio") ||
      message.includes("fuera de rango") ||
      message.includes("dado de baja") ||
      message.includes("precios distintos");
    if (clientError) {
      return Response.json({ error: message }, { status: 400 });
    }

    return Response.json({ error: "Error al crear venta", detail: message }, { status: 500 });
  }
}
