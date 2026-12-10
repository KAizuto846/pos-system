import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import sharp from "sharp";

// Foto de perfil del usuario autenticado.
// - GET: { avatar: string | null }
// - POST: { image: dataURL } — redimensiona a 256x256 y guarda base64 en la BD
// - DELETE: quita la foto
const MAX_DIM = 256;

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
 const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(dataUrl);
 if (!m) {
 return Response.json({ error: "Formato de imagen no soportado (usa PNG o JPG)" }, { status: 400 });
 }
 const base64 = m[2];
 const buf = Buffer.from(base64, "base64");
 if (buf.length > 8 * 1024 * 1024) {
 return Response.json({ error: "La imagen es demasiado grande (máx 8 MB)" }, { status: 400 });
 }

 // Redimensionar a cuadrado 256x256 y comprimir (queda ~15-40KB en la BD)
 const resized = await sharp(buf)
 .resize(MAX_DIM, MAX_DIM, { fit: "cover" })
 .jpeg({ quality: 82 })
 .toBuffer();
 const saved = `data:image/jpeg;base64,${resized.toString("base64")}`;

 await prisma.user.update({ where: { id: userId }, data: { avatar: saved } });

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

 return Response.json({ ok: true, avatar: saved });
 } catch (e) {
 console.error("avatar POST:", e);
 return Response.json({ error: "Error al guardar la foto" }, { status: 500 });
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
