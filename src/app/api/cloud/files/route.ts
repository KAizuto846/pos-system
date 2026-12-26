import { auth } from "@/lib/auth";
import { isHelperRole, helperForbidden } from "@/lib/roles";
import { listCloudImages, readCloudImage } from "@/lib/order-receipts";

export const runtime = "nodejs";

// Imágenes de la cuenta en la nube (carpeta sincronizada configurada en
// Respaldos): se usan para elegir el ticket de compra de un pedido sin
// descargarlo primero al dispositivo.
//
// GET /api/cloud/files?q=texto              → lista de imágenes de la carpeta
// GET /api/cloud/files?preview=<ruta-rel>   → bytes de una imagen (vista previa)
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
    const preview = searchParams.get("preview");
    if (preview) {
      const img = await readCloudImage(preview);
      if (!img.ok) return Response.json({ error: img.error }, { status: 404 });
      return new Response(new Uint8Array(img.buffer), {
        status: 200,
        headers: {
          "Content-Type": img.contentType,
          "Content-Length": String(img.buffer.length),
          "Cache-Control": "private, max-age=60",
        },
      });
    }

    const result = await listCloudImages();
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const files = q
      ? result.files.filter((f) => f.rel.toLowerCase().includes(q))
      : result.files;
    return Response.json({ ...result, files });
  } catch (error) {
    console.error("Error GET cloud files:", error);
    return Response.json({ error: "Error al leer la carpeta en la nube" }, { status: 500 });
  }
}
