import { auth } from "@/lib/auth";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { initializePrisma, prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import {
  decodeReceiptDataUrl,
  readCloudImage,
  readOrderReceiptImage,
  removeOrderReceiptImage,
  saveOrderReceiptImage,
} from "@/lib/order-receipts";

export const runtime = "nodejs";

// Ticket de compra / nota de la recepción de un pedido (FEAT-01).
//
// GET  /api/orders/[id]/receipt            → { note, hasImage, updatedAt }
// GET  /api/orders/[id]/receipt?image=1    → bytes de la imagen (o 404)
// POST /api/orders/[id]/receipt            → JSON { note?, image?, cloudFile? }
//   - note: escribe la nota de texto (máx 2000 caracteres; "" la borra)
//   - image: dataURL (webp/png/jpeg) o null para quitar la imagen
//   - cloudFile: ruta relativa dentro de la carpeta de nube configurada
// DELETE /api/orders/[id]/receipt          → quita imagen y nota
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("pedidos");
    }

    const { id } = await params;
    const orderId = parseInt(id, 10);
    if (isNaN(orderId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const order = await prisma.supplierOrder.findUnique({
      where: { id: orderId },
      select: { receiptNote: true, receiptImagePath: true, receiptUpdatedAt: true },
    });
    if (!order) return Response.json({ error: "Orden no encontrada" }, { status: 404 });

    const { searchParams } = new URL(request.url);
    if (searchParams.get("image") === "1") {
      const img = readOrderReceiptImage(orderId);
      if (!img) return Response.json({ error: "Sin imagen" }, { status: 404 });
      const etag = `"${order.receiptUpdatedAt ? order.receiptUpdatedAt.getTime() : 0}"`;
      if (request.headers.get("if-none-match") === etag) {
        return new Response(null, { status: 304, headers: { ETag: etag } });
      }
      return new Response(new Uint8Array(img.buffer), {
        status: 200,
        headers: {
          "Content-Type": img.contentType,
          "Content-Length": String(img.buffer.length),
          "Cache-Control": "private, max-age=3600",
          ETag: etag,
        },
      });
    }

    return Response.json({
      note: order.receiptNote || "",
      hasImage: Boolean(order.receiptImagePath) && Boolean(readOrderReceiptImage(orderId)),
      updatedAt: order.receiptUpdatedAt,
    });
  } catch (error) {
    console.error("Error GET order receipt:", error);
    return Response.json({ error: "Error al leer el ticket" }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("pedidos");
    }

    const { id } = await params;
    const orderId = parseInt(id, 10);
    if (isNaN(orderId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    await initializePrisma();
    const order = await prisma.supplierOrder.findUnique({
      where: { id: orderId },
      select: { id: true },
    });
    if (!order) return Response.json({ error: "Orden no encontrada" }, { status: 404 });

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const data: {
      receiptNote?: string;
      receiptImagePath?: string | null;
      receiptUpdatedAt: Date;
    } = { receiptUpdatedAt: new Date() };

    if (typeof body.note === "string") {
      const note = body.note.trim();
      if (note.length > 2000) {
        return Response.json({ error: "La nota no puede superar 2000 caracteres" }, { status: 400 });
      }
      data.receiptNote = note;
    }

    if (body.image === null) {
      removeOrderReceiptImage(orderId);
      data.receiptImagePath = null;
    } else if (typeof body.image === "string") {
      const decoded = decodeReceiptDataUrl(body.image);
      if (!decoded.ok) return Response.json({ error: decoded.error }, { status: 400 });
      data.receiptImagePath = saveOrderReceiptImage(orderId, decoded.buffer);
    } else if (typeof body.cloudFile === "string" && body.cloudFile.trim()) {
      const fromCloud = await readCloudImage(body.cloudFile.trim());
      if (!fromCloud.ok) return Response.json({ error: fromCloud.error }, { status: 400 });
      data.receiptImagePath = saveOrderReceiptImage(orderId, fromCloud.buffer);
    }

    const updated = await prisma.supplierOrder.update({
      where: { id: orderId },
      data,
      select: { receiptNote: true, receiptImagePath: true, receiptUpdatedAt: true },
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "order",
      entityId: orderId,
      description: `Ticket/nota del pedido #${orderId} actualizado${
        typeof body.cloudFile === "string" ? ` (desde nube: ${body.cloudFile})` : ""
      }`,
      details: {
        ...(typeof body.note === "string" ? { nota: data.receiptNote } : {}),
        ...(data.receiptImagePath !== undefined ? { imagen: Boolean(data.receiptImagePath) } : {}),
      },
      ip: getClientIp(request),
    });

    return Response.json({
      ok: true,
      note: updated.receiptNote || "",
      hasImage: Boolean(updated.receiptImagePath) && Boolean(readOrderReceiptImage(orderId)),
      updatedAt: updated.receiptUpdatedAt,
    });
  } catch (error) {
    console.error("Error POST order receipt:", error);
    return Response.json({ error: "Error al guardar el ticket" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (isHelperRole(session.user.role)) {
      return helperForbidden("pedidos");
    }

    const { id } = await params;
    const orderId = parseInt(id, 10);
    if (isNaN(orderId)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const order = await prisma.supplierOrder.findUnique({
      where: { id: orderId },
      select: { id: true },
    });
    if (!order) return Response.json({ error: "Orden no encontrada" }, { status: 404 });

    removeOrderReceiptImage(orderId);
    await prisma.supplierOrder.update({
      where: { id: orderId },
      data: { receiptImagePath: null, receiptNote: "", receiptUpdatedAt: new Date() },
    });
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Error DELETE order receipt:", error);
    return Response.json({ error: "Error al borrar el ticket" }, { status: 500 });
  }
}
