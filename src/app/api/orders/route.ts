import { auth } from "@/lib/auth";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { initializePrisma, prisma } from "@/lib/db";
import { orderSchema } from "@/lib/validations";
import { logChange } from "@/lib/sync-engine";
import { getDeviceId } from "@/lib/sync-utils";
import { logAudit, getClientIp } from "@/lib/audit";
import { sendOrderEmail } from "@/lib/order-email";
import { notify } from "@/lib/notify";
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
    if (isHelperRole(session.user.role)) {
      return helperForbidden("pedidos");
    }

    const { searchParams } = new URL(request.url);
    const page = positiveInt(searchParams.get("page"), 1);
    const limit = Math.min(positiveInt(searchParams.get("limit"), 50), 100);
    const skip = (page - 1) * limit;
    
    // FEAT-02: filtros combinables (AND) de la lista de pedidos.
    const filterSupplierId = positiveInt(searchParams.get("supplierId"), 0);
    const filterStatus = (searchParams.get("status") || "").split(",").map((x) => x.trim()).filter(Boolean);
    const filterQ = (searchParams.get("q") || "").trim();
    const filterFrom = searchParams.get("dateFrom");
    const filterTo = searchParams.get("dateTo");
    const where: Prisma.SupplierOrderWhereInput = {};
    if (filterSupplierId > 0) where.supplierId = filterSupplierId;
    if (filterStatus.length > 0) where.status = { in: filterStatus };
    if (filterFrom || filterTo) {
     const created: { gte?: Date; lte?: Date } = {};
     if (filterFrom) {
     const [y, m, d] = filterFrom.split("-").map(Number);
     const start = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
     if (!isNaN(start.getTime())) created.gte = start;
     }
     if (filterTo) {
     const [y, m, d] = filterTo.split("-").map(Number);
     const end = new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999);
     if (!isNaN(end.getTime())) created.lte = end;
     }
     if (Object.keys(created).length > 0) where.createdAt = created;
    }
    if (filterQ) {
     const or: Prisma.SupplierOrderWhereInput[] = [
     { supplier: { name: { contains: filterQ } } },
     { notes: { contains: filterQ } },
     { items: { some: { OR: [{ productName: { contains: filterQ } }, { product: { name: { contains: filterQ } } }, { product: { barcode: { contains: filterQ } } }] } } },
     ];
     if (/^#?\d+$/.test(filterQ)) or.unshift({ id: parseInt(filterQ.replace("#", ""), 10) });
     where.OR = or;
    }

    const [orders, total] = await Promise.all([
      prisma.supplierOrder.findMany({
        where,
        select: {
          id: true,
          supplierId: true,
          status: true,
          notes: true,
          receiptNote: true,
          receiptImagePath: true,
          createdAt: true,
          updatedAt: true,
          sentAt: true,
 // Trazabilidad de automatizaciones (§4.6): manual | automation
 source: true,
 automationId: true,
          createdBy: { select: { id: true, name: true } },
          receivedBy: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true, active: true } },
          items: {
            select: {
              id: true,
              productId: true,
              productName: true,
              productBarcode: true,
              quantity: true,
              receivedQuantity: true,
              received: true,
              notes: true,
              product: {
                select: {
                  id: true, name: true, barcode: true, stock: true, active: true,
                  price: true, cost: true,
                  productLines: {
                    select: { supplierId: true, supplierPrice: true, isPrimary: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.supplierOrder.count({ where }),
    ]);

    return Response.json({
      orders,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: skip + orders.length < total,
      },
    });
  } catch (error) {
    console.error("Error listing orders:", error);
    return Response.json({ error: "Error al obtener órdenes" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("pedidos");
    }

    const body = await request.json();
    const parsed = orderSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        { error: "Datos inválidos", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;

    await initializePrisma();
    const order = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const realItems = data.items.filter((i) => typeof i.productId === "number");
      const products = realItems.length > 0
        ? await tx.product.findMany({
            where: { id: { in: realItems.map((i) => i.productId as number) } },
            include: {
              productLines: {
                where: { supplierId: data.supplierId },
              },
            },
          })
        : [];
      const linesByProduct = new Map(
        products.map((p) => [
          p.id,
          p.productLines.find((l) => l.isPrimary) ?? p.productLines[0] ?? null,
        ])
      );

      const newOrder = await tx.supplierOrder.create({
        data: {
          supplierId: data.supplierId,
          notes: data.notes,
          status: data.status ?? "pending",
          createdById: parseInt(session.user.id, 10),
          items: {
            create: data.items.map((item) => {
              if (typeof item.productId === "number") {
                const line = linesByProduct.get(item.productId);
                const product = products.find((p) => p.id === item.productId);
                return {
                  productId: item.productId,
                  productName: product?.name ?? "",
                  productBarcode: product?.barcode ?? "",
                  quantity: item.quantity,
                  costPrice: line?.supplierPrice ?? product?.cost ?? 0,
                  // Gestión de cajas: la cantidad va en cajas
                  isBox: item.isBox === true ? true : undefined,
                  unitsPerBox: item.isBox === true ? item.unitsPerBox ?? null : undefined,
                };
              }
              // Producto fantasma: no existe en inventario, se guarda el snapshot
              return {
                productId: null,
                productName: (item.name ?? "").trim(),
                productBarcode: (item.barcode ?? "").trim(),
                quantity: item.quantity,
                costPrice: item.cost ?? 0,
                notes: `P. venta: ${item.price ?? 0}`,
              };
            }),
          },
        },
        include: {
          supplier: true,
          items: {
            include: { product: true },
          },
        },
      });

      // Gestión de cajas: el sobrante (piezas que no completaron una caja) se
      // acumula en el producto para tomarlo en el siguiente pedido.
      const remainderUpdates: Array<{ productId: number; boxRemainder: number }> = [];
      for (const item of data.items) {
        if (
          item.isBox === true &&
          typeof item.productId === "number" &&
          item.unitsPerBox &&
          item.newRemainder !== undefined
        ) {
          await tx.product.update({
            where: { id: item.productId },
            data: { boxRemainder: item.newRemainder },
          });
          remainderUpdates.push({ productId: item.productId, boxRemainder: item.newRemainder });
        }
      }

      return { newOrder, remainderUpdates };
    });

    for (const r of order.remainderUpdates) {
    void logChange(getDeviceId(), "UPDATE", "product", r.productId, {
    boxRemainder: r.boxRemainder,
    });
    }

    // Registro automático por correo: nota de pedido con imagen (PNG) y CSV.
    // No bloquea la respuesta del pedido — si falla el correo, el pedido ya
    // está creado y el error queda en el log/auditoría.
    const orderEmailData = {
    orderId: order.newOrder.id,
    supplierName: order.newOrder.supplier?.name || `Proveedor #${data.supplierId}`,
    createdAt: order.newOrder.createdAt,
    createdBy: session.user.name,
    notes: data.notes,
    items: order.newOrder.items.map((i) => ({
    productName: i.product?.name || i.productName,
    productBarcode: i.product?.barcode || i.productBarcode || null,
    quantity: i.quantity,
    isBox: i.isBox,
    unitsPerBox: i.unitsPerBox,
    costPrice: i.costPrice,
    })),
    };
    void (async () => {
    const emailResult = await sendOrderEmail(orderEmailData);
    // Aviso por WhatsApp si hay regla activa (§5.4). No bloquea: si el puente
    // no está, se reporta skipped en el resultado y el pedido sigue creado.
    const waItems = orderEmailData.items.reduce((s, i) => s + i.quantity, 0);
    const notifyResult = await notify("order.created", {
    orderId: order.newOrder.id,
    supplier: orderEmailData.supplierName,
    items: waItems,
    total: orderEmailData.items.reduce((s, i) => s + (i.costPrice || 0) * i.quantity, 0),
    emailNote: emailResult.ok ? "Nota de pedido enviada por correo" : undefined,
    });
    await logAudit({
    userId: parseInt(session.user.id, 10),
    userName: session.user.name,
    userRole: session.user.role,
    action: emailResult.ok ? "create" : "update",
    entity: "order",
    entityId: order.newOrder.id,
    description: emailResult.ok
    ? `Correo de registro del pedido #${order.newOrder.id} enviado`
    : `No se pudo enviar el correo del pedido #${order.newOrder.id}: ${emailResult.error}`,
    details: { ...emailResult, notify: notifyResult.channels },
    ip: getClientIp(request),
    });
    })();

    void logChange(getDeviceId(), "CREATE", "order", order.newOrder.id, {
      id: order.newOrder.id,
      supplierId: order.newOrder.supplierId,
      notes: order.newOrder.notes,
      createdById: parseInt(session.user.id, 10),
      items: data.items.map((i) => ({
        productId: i.productId,
        name: i.name,
        barcode: i.barcode,
        price: i.price,
        cost: i.cost,
        quantity: i.quantity,
        isBox: i.isBox,
        unitsPerBox: i.unitsPerBox,
      })),
    });
    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "create",
      entity: "order",
      entityId: order.newOrder.id,
      description: `Pedido creado a ${order.newOrder.supplier?.name || 'proveedor'} (${data.items.length} productos)`,
      details: {
        proveedor: order.newOrder.supplier?.name || `#${data.supplierId}`,
        estado: order.newOrder.status,
        notas: data.notes || null,
        productos: order.newOrder.items.map((i) => ({
          producto: i.product?.name || i.productName || 'sin inventario',
          codigo: i.product?.barcode || i.productBarcode || null,
          cantidad: i.quantity,
          ...(i.isBox ? { enCajas: true, piezasPorCaja: i.unitsPerBox } : {}),
          costoProveedor: i.costPrice,
        })),
      },
      after: {
        supplierId: data.supplierId,
        status: order.newOrder.status,
        items: data.items,
      },
      ip: getClientIp(request),
    });

    // Guardar el rango de fechas/horas usado para que el siguiente pedido a este
    // proveedor continúe donde terminó el anterior.
    // El "hasta" es el INSTANTE EXACTO de este POST según el servidor (no el
    // del formulario, que puede llevar minutos abierto: usarlo dejaría fuera
    // las ventas de esa ventana). El siguiente pedido prellena su "desde" con
    // este instante +1s → continuidad exacta, sin huecos ni dobles conteos.
    if (data.range && (data.range.dateFrom || data.range.timeFrom)) {
    const nowIso = new Date();
    const rangeToSave = {
    fromISO: new Date(`${data.range.dateFrom}T${(data.range.timeFrom || "00:00")}:00`).toISOString(),
    toISO: nowIso.toISOString(),
    // keys antiguas por compatibilidad con versiones previas
    dateFrom: data.range.dateFrom,
    timeFrom: data.range.timeFrom,
    dateTo: nowIso.toISOString().slice(0, 10),
    timeTo: nowIso.toISOString().slice(11, 19),
    };
    const key = `lastOrderRange_${data.supplierId}`;
    await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: JSON.stringify(rangeToSave) },
    update: { value: JSON.stringify(rangeToSave) },
    });
    }

    return Response.json(order.newOrder, { status: 201 });
  } catch (error) {
    console.error("Error creating order:", error);
    return Response.json({ error: "Error al crear orden" }, { status: 500 });
  }
}
