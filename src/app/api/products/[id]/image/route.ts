import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logAudit, getClientIp } from "@/lib/audit";
import { broadcast } from "@/lib/broadcast";
import { decodeImageDataUrl, saveProductImage, removeProductImage, productImageFile } from "@/lib/product-images";
import fs from "node:fs";

export const runtime = "nodejs";

// GET /api/products/[id]/image — sirve la imagen del producto (cacheable por
// versión: ETag = imageUpdatedAt). Sin imagen → 404 para que la UI muestre su
// placeholder.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { imagePath: true, imageUpdatedAt: true },
    });
    if (!product?.imagePath) {
      return Response.json({ error: "Sin imagen" }, { status: 404 });
    }

    const file = productImageFile(productId);
    if (!fs.existsSync(file)) {
      return Response.json({ error: "Sin imagen" }, { status: 404 });
    }

    const etag = `"${product.imageUpdatedAt ? product.imageUpdatedAt.getTime() : 0}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag } });
    }

    const buffer = fs.readFileSync(file);
    const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50;
    const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8;
    const contentType = isPng ? "image/png" : isJpeg ? "image/jpeg" : "image/webp";

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buffer.length),
        "Cache-Control": "private, max-age=3600",
        ETag: etag,
      },
    });
  } catch (error) {
    console.error("Error reading product image:", error);
    return Response.json({ error: "Error al leer la imagen" }, { status: 500 });
  }
}

// POST /api/products/[id]/image — sube/reemplaza la imagen (ADMIN).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (session.user.role !== "ADMIN") {
      return Response.json({ error: "Solo un administrador puede subir imágenes de producto" }, { status: 403 });
    }

    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, name: true, imagePath: true },
    });
    if (!product) {
      return Response.json({ error: "Producto no encontrado" }, { status: 404 });
    }

    let body: { image?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Cuerpo inválido" }, { status: 400 });
    }

    const decoded = decodeImageDataUrl(body.image);
    if (!decoded.ok) {
      return Response.json({ error: decoded.error }, { status: 400 });
    }

    const imagePath = saveProductImage(productId, decoded.buffer);
    const now = new Date();
    await prisma.product.update({
      where: { id: productId },
      data: { imagePath, imageUpdatedAt: now },
    });

    broadcast("product:update", { id: productId });
    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "product",
      entityId: productId,
      description: `Imagen de producto actualizada: ${product.name}`,
      details: { bytes: decoded.buffer.length, contentType: decoded.contentType },
      ip: getClientIp(request),
    });

    return Response.json({ success: true, imageUpdatedAt: now.toISOString() });
  } catch (error) {
    console.error("Error saving product image:", error);
    return Response.json({ error: "Error al guardar la imagen" }, { status: 500 });
  }
}

// DELETE /api/products/[id]/image — quita la imagen (ADMIN).
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return Response.json({ error: "No autorizado" }, { status: 401 });
    }
    if (session.user.role !== "ADMIN") {
      return Response.json({ error: "Solo un administrador puede quitar imágenes" }, { status: 403 });
    }

    const { id } = await params;
    const productId = parseInt(id, 10);
    if (isNaN(productId)) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    removeProductImage(productId);
    await prisma.product.update({
      where: { id: productId },
      data: { imagePath: null, imageUpdatedAt: null },
    });
    broadcast("product:update", { id: productId });
    await logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "product",
      entityId: productId,
      description: "Imagen de producto eliminada",
      ip: getClientIp(request),
    });
    return Response.json({ success: true });
  } catch (error) {
    console.error("Error deleting product image:", error);
    return Response.json({ error: "Error al eliminar la imagen" }, { status: 500 });
  }
}
