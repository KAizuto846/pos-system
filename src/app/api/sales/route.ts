import { auth } from "@/lib/auth";
import { initializePrisma, prisma } from "@/lib/db";
import { saleSchema } from "@/lib/validations";
import { broadcast } from "@/lib/broadcast";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { consumeBatch } from "@/lib/stock";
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

    const where = Object.keys(createdAt).length > 0 ? { createdAt } : {};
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

    await initializePrisma();
    const openedPieces: Array<{
      boxId: number;
      pieceId: number;
      pieces: number;
      logId: number;
      createdAt: Date;
    }> = [];

    // Desglose del impuesto para el ticket (se llenan dentro de la transacción)
    let taxBase = 0;
    let taxAmount = 0;
    let taxPercentage = 0;
 let taxesApplied: { ruleId: number; name: string; percentage: number; amount: number }[] = [];

    // Cobros realizados sin stock suficiente: se permite la venta pero se
    // registra cada producto que no tenia existencia para notificarlo.
    const stockShortages: Array<{
      productId: number;
      productName: string;
      quantitySold: number;
      stockBefore: number;
      stockAfter: number;
      shortage: number;
    }> = [];

    // Un producto dado de baja no se cobra, aunque llegue su id (caso típico:
    // duplicado con el mismo código de barras que quedó inactivo).
    const sellable = await prisma.product.findMany({
      where: { id: { in: data.items.map((i: { productId: number }) => i.productId) } },
      select: { id: true, name: true, active: true },
    });
    const inactiveItem = sellable.find((prod) => !prod.active);
    if (inactiveItem) {
      return Response.json(
        { error: `"${inactiveItem.name}" está dado de baja y no se puede cobrar.` },
        { status: 400 }
      );
    }

    const sale = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Atomic stock check + decrement using raw SQL
      // This prevents race conditions between concurrent sales
      for (const item of data.items) {
        let result = await tx.$executeRaw`
          UPDATE products SET stock = stock - ${item.quantity}
          WHERE id = ${item.productId} AND stock >= ${item.quantity}
        `;

        if (result === 0 && Number.isInteger(item.productId)) {
          // Pieza con stock agotado: abrir cajas automáticamente (una por una)
          // hasta cubrir la venta o quedarse sin cajas. La pieza recuerda su N
          // (piecesPerUnit) incluso si la caja cambia.
          const product = await tx.product.findUnique({
            where: { id: item.productId },
            select: {
              id: true,
              name: true,
              stock: true,
              pieceOfProductId: true,
              piecesPerUnit: true,
            },
          });

          if (product?.pieceOfProductId) {
            // Límite de seguridad: nunca más de 100 cajas por renglón.
            for (let guard = 0; guard < 100 && result === 0; guard++) {
              const box = await tx.product.findUnique({
                where: { id: product.pieceOfProductId },
                select: { id: true, stock: true, piecesPerUnit: true },
              });
              if (!box || box.stock < 1) break;

              // Prioridad: N de la caja; si no tiene, el N que la pieza
              // recuerda desde su creación.
              const pieces = box.piecesPerUnit ?? product.piecesPerUnit ?? 0;
              if (pieces < 1) break;

              const consumed = await tx.$executeRaw`
                UPDATE products SET stock = stock - 1
                WHERE id = ${box.id} AND stock >= 1
              `;
              if (consumed !== 1) break;

              await tx.$executeRaw`
                UPDATE products SET stock = stock + ${pieces}
                WHERE id = ${item.productId}
              `;

              const log = await tx.piecesLog.create({
                data: {
                  boxProductId: box.id,
                  pieces,
                  source: "sale",
                },
              });
              openedPieces.push({
                boxId: box.id,
                pieceId: item.productId,
                pieces,
                logId: log.id,
                createdAt: log.createdAt,
              });

              // Reintentar el descuento con el stock recién abierto
              result = await tx.$executeRaw`
                UPDATE products SET stock = stock - ${item.quantity}
                WHERE id = ${item.productId} AND stock >= ${item.quantity}
              `;
            }
          }
        }

        if (result === 0) {
          // Sin stock suficiente: SE PERMITE el cobro (el stock queda negativo o
          // en cero) pero se registra la alerta para notificarlo.
          const product = await tx.product.findUnique({
            where: { id: item.productId },
            select: { name: true, stock: true },
          });

          if (!product) {
            throw new Error(`Producto con ID ${item.productId} no encontrado`);
          }

          const stockBefore = product.stock;
          await tx.$executeRaw`
            UPDATE products SET stock = stock - ${item.quantity}
            WHERE id = ${item.productId}
          `;
          stockShortages.push({
            productId: item.productId,
            productName: product.name,
            quantitySold: item.quantity,
            stockBefore,
            stockAfter: stockBefore - item.quantity,
            shortage: Math.max(item.quantity - Math.max(stockBefore, 0), 0),
          });
        }

        // Consume batches FIFO by expiration (stock total already decremented above)
        await consumeBatch(tx, item.productId, item.quantity);
      }

      // Impuesto/recargo por horario: el servidor es la fuente de verdad.
      // Si esta activo, cobra ceil(precio * (1 + pct/100)) y recalcula el total.
      // Condiciones (taxConditions): se evalúan contra la VENTA COMPLETA —
      // MIN_TOTAL (total >= monto), PAYMENT (método), HOUR_RANGE (ventana extra),
      // DEPARTMENT/SUPPLIER (algún ítem del dpto/proveedor). Si alguna no se
      // cumple, el impuesto no se cobra en esta venta.
      const { getTaxRules, applyTaxToPrice, taxMatchesScope, isTaxActive, parseTaxConditions } = await import("@/lib/tax-rule");
 const { conditionsMet } = await import("@/lib/tax-pricing");
 const taxRules = await getTaxRules();

 // Precalcular lo que las condiciones necesitan del carrito. Las condiciones
 // de venta (total, método y hora) usan los precios base del cliente.
 const dataTotalBeforeDiscount = data.items.reduce(
 (s: number, i: { price: number; quantity: number }) => s + i.price * i.quantity, 0
 );
 const saleProducts = await tx.product.findMany({
 where: { id: { in: data.items.map((i: { productId: number }) => i.productId) } },
 select: { id: true, supplierId: true, departmentId: true, price: true, cost: true, name: true, barcode: true },
});
const saleProductMap = new Map(saleProducts.map((prod) => [prod.id, prod]));
 const productCosts: Record<number, number> = {};
 for (const prod of saleProducts) productCosts[prod.id] = prod.cost;
 // Snapshot de identidad para que el ticket se pueda reimprimir aunque el
 // producto cambie de nombre o se retire (DISENO-MEJORAS-13 §1.5).
 const productNames: Record<number, string> = {};
 const productBarcodes: Record<number, string> = {};
 for (const prod of saleProducts) {
   productNames[prod.id] = prod.name;
   productBarcodes[prod.id] = prod.barcode;
 }

 taxesApplied = [];
 taxBase = 0;
 taxAmount = 0;
 taxPercentage = 0;
 const taxedPrices: Record<number, number> = {};
 for (const item of data.items) {
 taxedPrices[item.productId] = saleProductMap.get(item.productId)?.price ?? item.price;
 }

 for (const rule of taxRules) {
 if (!isTaxActive(rule) || rule.percentage <= 0) continue;
    const ctx = { paymentMethodId: data.paymentMethodId, hourMinutes: new Date().getHours() * 60 + new Date().getMinutes(), isRuleActiveNow: () => true };
    const pricingLines = data.items.map((i: { productId: number; quantity: number; price: number }) => ({
      productId: i.productId, quantity: i.quantity, basePrice: i.price,
      supplierId: saleProductMap.get(i.productId)?.supplierId ?? null,
      departmentId: saleProductMap.get(i.productId)?.departmentId ?? null,
    }));
    if (!conditionsMet({ ...rule, conditions: parseTaxConditions(rule.taxConditions) }, pricingLines, ctx, dataTotalBeforeDiscount)) continue;

 let ruleAmount = 0;
 const nextPrices = { ...taxedPrices };
 for (const item of data.items) {
 const prod = saleProductMap.get(item.productId);
 const matches = prod ? taxMatchesScope(rule, { supplierId: prod.supplierId, departmentId: prod.departmentId, price: prod.price }) : false;
 if (!matches) continue;
 const currentPrice = taxedPrices[item.productId] ?? item.price;
 const finalPrice = applyTaxToPrice(rule, currentPrice);
 nextPrices[item.productId] = finalPrice;
 ruleAmount += (finalPrice - currentPrice) * item.quantity;
 }
 if (ruleAmount > 0) {
 Object.assign(taxedPrices, nextPrices);
 taxesApplied.push({ ruleId: rule.id, name: rule.name || `Impuesto ${rule.id}`, percentage: rule.percentage, amount: ruleAmount });
 taxAmount += ruleAmount;
 }
 }

 const taxActive = taxesApplied.length > 0;
 taxBase = data.items.reduce((sum: number, i: { price: number; quantity: number }) => sum + i.price * i.quantity, 0);
 taxPercentage = taxesApplied.reduce((sum, t) => sum + t.percentage, 0);

 // Motor de descuentos (§9): el servidor recalcula con priceCart. Si hay
 // reglas aplicadas, su descuento manda sobre el discountTotal del cliente y
 // se guardan las filas de SaleDiscount; si no, se respeta lo que mandó el POS.
 const { priceCart } = await import("@/lib/pricing");
 const { loadRulesForPricing } = await import("@/lib/discount-rules");
 const [discountRules, saleCustomer, salePm] = await Promise.all([
 loadRulesForPricing(),
 data.customerId ? tx.customer.findUnique({ where: { id: data.customerId }, select: { tier: true, purchaseCount: true } }) : Promise.resolve(null),
 tx.paymentMethod.findUnique({ where: { id: data.paymentMethodId }, select: { name: true } }),
 ]);
 const cartLines = data.items.map((i: { productId: number; quantity: number; price: number }) => {
 const p = saleProductMap.get(i.productId);
 return {
 productId: i.productId,
 departmentId: p?.departmentId ?? null,
 supplierId: p?.supplierId ?? null,
 price: taxActive ? (taxedPrices[i.productId] ?? i.price) : i.price,
 cost: p?.cost ?? 0,
 quantity: i.quantity,
 };
 });
 const priced = priceCart(cartLines, discountRules, {
 now: new Date(),
 customerTier: saleCustomer?.tier ?? null,
 paymentMethodName: salePm?.name ?? null,
 couponCode: data.couponCode && data.couponCode.trim() ? data.couponCode.trim().toUpperCase() : null,
 firstPurchase: Boolean(saleCustomer) && (saleCustomer?.purchaseCount ?? 0) === 0,
 role: session.user.role === "ADMIN" ? "ADMIN" : session.user.role === "CASHIER" ? "CASHIER" : "HELPER",
 });
 const engineDiscount = priced.discounts.length > 0 ? priced.discountTotal : 0;
 const discountToUse = engineDiscount > 0 ? engineDiscount : (data.discountTotal || 0);

 // Tope de descuento manual (§9): un no administrador no puede regalar más del
 // porcentaje configurado (AppSetting pos.maxManualDiscountPercent, 15 % por
 // defecto). Las reglas ya aplicadas por el motor no cuentan para este tope.
 if (session.user.role !== "ADMIN" && engineDiscount === 0 && (data.discountTotal || 0) > 0) {
 const capRow = await tx.appSetting.findUnique({ where: { key: "pos.maxManualDiscountPercent" } });
 const capPct = Math.min(100, Math.max(0, Number(capRow?.value ?? 15)));
 const beforeDiscount = data.items.reduce(
 (sum: number, i: { productId: number; quantity: number; price: number }) => sum + (taxedPrices[i.productId] ?? i.price) * i.quantity,
 0
 );
 const capAmount = Math.round(beforeDiscount * capPct * 100) / 10000;
 if (data.discountTotal > capAmount + 0.009) {
 throw new Error(`descuento manual de $${data.discountTotal.toFixed(2)} supera el tope de ${capPct}% ($${capAmount.toFixed(2)}) para tu rol; pide autorización a un administrador`);
 }
 }

 const recomputedTotal = data.items.reduce(
 (sum: number, i: { productId: number; quantity: number; price: number }) => sum + (taxedPrices[i.productId] ?? i.price) * i.quantity,
 0
 ) - discountToUse;

 // Create the sale
 const newSale = await tx.sale.create({
 data: {
 total: Math.max(0, Math.round((recomputedTotal + Number.EPSILON) * 100) / 100),
 discountTotal: Math.round((discountToUse + Number.EPSILON) * 100) / 100,
 couponCode: data.couponCode && data.couponCode.trim() ? data.couponCode.trim().toUpperCase() : null,
 discounts: {
 create: priced.discounts.map((d) => ({
 ruleId: d.ruleId,
 name: d.name,
 kind: d.kind,
 amount: d.amount,
 base: d.base,
 scopeRef: d.scopeRef || "",
 })),
 },
      // Impuesto cobrado en esta venta (para el total de impuestos del turno)
      taxAmount: taxActive ? taxAmount : 0,
      taxPercentage: taxActive ? taxPercentage : 0,
      cashReceived: data.cashReceived ?? null,
      change: data.change ?? null,
      paymentMethodId: data.paymentMethodId,
      userId,
      customerId: data.customerId || null,
          items: {
          create: data.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          price: taxActive ? (taxedPrices[item.productId] ?? item.price) : item.price,
          // Congelar el costo al momento de la venta: la ganancia histórica
          // no debe cambiar cuando se actualice Product.cost después.
          unitCost: productCosts[item.productId] ?? 0,
          // Nombre/código congelados (§1.5): el ticket reimpreso no depende
          // de que el producto siga igual.
          productName: productNames[item.productId] ?? "",
          productBarcode: productBarcodes[item.productId] ?? "",
          })),
          },
        },
        include: {
          items: {
            include: { product: true },
          },
          paymentMethod: true,
          user: {
            select: { name: true },
          },
        },
      });

      // Update customer loyalty stats
      if (data.customerId) {
        const customer = await tx.customer.update({
          where: { id: data.customerId },
          data: {
            purchaseCount: { increment: 1 },
            totalSpent: { increment: data.total },
            lastPurchaseAt: new Date(),
          },
        });

        // Update tier based on new purchase count
        // Niveles configurables (§10): el umbral sale de loyalty_tiers, no de
        // umbrales escritos a mano aquí.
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
        data: { tier: newTier, tierSince: new Date() },
        });
        }
        // Nivel con el que se cobró la venta (el que tenía antes de esta compra).
        await tx.sale.update({
        where: { id: newSale.id },
        data: { customerTier: customer.tier },
        });
        }

      // Auto-create cash entry for this sale
      // OJO: amount debe ser el total REAL cobrado de la venta (newSale.total,
      // ya con impuesto); usar data.total deja la caja corta cuando hubo recargo.
      await tx.cashEntry.create({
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

      return newSale;
    });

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
        descuento: data.discountTotal || 0,
        ...(data.cashReceived != null ? { recibido: data.cashReceived, cambio: data.change } : {}),
        ...(data.customerId ? { clienteId: data.customerId } : {}),
        productos: sale.items.map((i) => ({
          producto: i.product.name,
          codigo: i.product.barcode || null,
          cantidad: i.quantity,
          precio: i.price,
          stockRestante: i.product.stock,
        })),
        ...(openedPieces.length > 0
          ? { cajasAbiertas: openedPieces.map((o) => ({ cajaId: o.boxId, piezas: o.pieces })) }
          : {}),
        ...(stockShortages.length > 0
          ? { cobrosSinStock: stockShortages.map((s) => ({ producto: s.productName, stockAntes: s.stockBefore, stockDespues: s.stockAfter, faltante: s.shortage })) }
          : {}),
      },
      after: { total: sale.total, items: sale.items.map((i) => ({ producto: i.product.name, cantidad: i.quantity, precio: i.price })) },
      ip: getClientIp(request),
    });
    void logChange(getDeviceId(), "CREATE", "sale", sale.id, {
      id: sale.id,
      total: sale.total,
      discountTotal: sale.discountTotal,
      cashReceived: sale.cashReceived,
      change: sale.change,
      paymentMethodId: sale.paymentMethodId,
      userId: sale.userId,
      customerId: sale.customerId,
      items: data.items,
      createdAt: sale.createdAt,
    });

    // Registrar los cobros sin existencia (la venta se permitio igualmente)
    const createdStockAlerts = [];
    for (const s of stockShortages) {
      const alert = await prisma.stockAlert.create({
        data: {
          saleId: sale.id,
          productId: s.productId,
          productName: s.productName,
          quantitySold: s.quantitySold,
          stockBefore: s.stockBefore,
          stockAfter: s.stockAfter,
          shortage: s.shortage,
          status: "pending",
        },
      });
      createdStockAlerts.push(alert);
      void logChange(getDeviceId(), "CREATE", "stockalert", alert.id, {
        saleId: sale.id,
        productId: s.productId,
        productName: s.productName,
        quantitySold: s.quantitySold,
        stockBefore: s.stockBefore,
        stockAfter: s.stockAfter,
        shortage: s.shortage,
        status: "pending",
      });
    }
    if (createdStockAlerts.length > 0) {
      broadcast("stock-alert:change", { count: createdStockAlerts.length });
    }

    for (const opened of openedPieces) {
      const freshBox = await prisma.product.findUnique({
        where: { id: opened.boxId },
        select: {
          id: true,
          name: true,
          barcode: true,
          price: true,
          cost: true,
          stock: true,
          minStock: true,
          active: true,
          departmentId: true,
          supplierId: true,
          piecesPerUnit: true,
          piecesTracked: true,
        },
      });
      const freshPiece = await prisma.product.findUnique({
        where: { id: opened.pieceId },
        select: {
          id: true,
          name: true,
          barcode: true,
          price: true,
          cost: true,
          stock: true,
          minStock: true,
          active: true,
          departmentId: true,
          supplierId: true,
          pieceOfProductId: true,
        },
      });
      broadcast("product:stock", { id: opened.boxId, stock: freshBox?.stock });
      if (freshBox) {
        const boxPatch = { ...freshBox } as Partial<typeof freshBox>;
        delete boxPatch.id;
        void logChange(getDeviceId(), "UPDATE", "product", opened.boxId, boxPatch);
      }
      if (freshPiece) {
        const piecePatch = { ...freshPiece } as Partial<typeof freshPiece>;
        delete piecePatch.id;
        void logChange(getDeviceId(), "UPDATE", "product", opened.pieceId, piecePatch);
      }
      void logChange(getDeviceId(), "CREATE", "pieceslog", opened.logId, {
        id: opened.logId,
        boxProductId: opened.boxId,
        pieces: opened.pieces,
        source: "sale",
        createdAt: opened.createdAt.toISOString(),
      });
    }
    return Response.json(
      {
        ...sale,
        taxBase,
        taxAmount,
        taxPercentage,
        taxesApplied,
        stockAlerts: createdStockAlerts.map((a) => ({
          id: a.id,
          productName: a.productName,
          quantitySold: a.quantitySold,
          shortage: a.shortage,
        })),
      },
      { status: 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear venta";
    console.error("Error creating sale:", error);

    if (message.includes("no encontrado") || message.includes("insuficiente") || message.includes("descuento manual")) {
      return Response.json({ error: message }, { status: 400 });
    }

    return Response.json({ error: "Error al crear venta", detail: message }, { status: 500 });
  }
}
