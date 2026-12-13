import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";

// Foto de perfil del usuario autenticado.
// - GET: { avatar: string | null }
// - POST: { image: dataURL } — el navegador ya la entrega en 256x256 JPEG
// - DELETE: quita la foto
//
// Nota: aquí NO se usa `sharp`. En el .exe de Windows el binario nativo de
// sharp no viaja en el paquete y la subida fallaba con "Could not load the
// sharp module". El redimensionado se hace en el cliente (canvas).
const MAX_BYTES = 1024 * 1024;

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    const user = await prisma.user.findUnique({
      where: { id: Number(session.user.id) },
      select: { avatar: true },
    });
    return Response.json({ avatar: user?.avatar ?? null });
  } catch (e) {
    console.error("avatar GET:", e);
    return Response.json({ error: "Error al leer la foto" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    const userId = Number(session.user.id);

    const body = (await request.json().catch(() => null)) as { image?: string } | null;
    const dataUrl = body?.image || "";
    const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
    if (!m) {
      return Response.json({ error: "Formato de imagen no soportado (usa PNG o JPG)" }, { status: 400 });
    }

    const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
    if (buf.length === 0) {
      return Response.json({ error: "La imagen está vacía" }, { status: 400 });
    }
    if (buf.length > MAX_BYTES) {
      return Response.json({ error: "La imagen es demasiado grande (máx 1 MB)" }, { status: 400 });
    }

    // Firma real del archivo, para no guardar cualquier cosa disfrazada.
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isWebp = buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
    if (!isPng && !isJpg && !isWebp) {
      return Response.json({ error: "El archivo no es una imagen válida" }, { status: 400 });
    }

    await prisma.user.update({ where: { id: userId }, data: { avatar: dataUrl } });

    void logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "user",
      entityId: userId,
      description: "Foto de perfil actualizada",
      ip: getClientIp(request),
    });

    return Response.json({ ok: true, avatar: dataUrl });
  } catch (e) {
    console.error("avatar POST:", e);
    const msg = e instanceof Error ? e.message : "";
    const detail = msg.includes("avatar") && msg.includes("exist") ? "Falta la columna users.avatar en la base (se repara al abrir la app)" : undefined;
    return Response.json({ error: "Error al guardar la foto", detail }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    const userId = Number(session.user.id);
    await prisma.user.update({ where: { id: userId }, data: { avatar: null } });
    void logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "user",
      entityId: userId,
      description: "Foto de perfil eliminada",
      ip: getClientIp(request),
    });
    return Response.json({ ok: true });
  } catch (e) {
    console.error("avatar DELETE:", e);
    return Response.json({ error: "Error al eliminar la foto" }, { status: 500 });
  }
}
