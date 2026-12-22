import { auth } from "@/lib/auth";
import { restoreFromBackup } from "@/lib/backup";
import { logAudit, getClientIp } from "@/lib/audit";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST /api/backup/import — restaura la base desde un JSON de respaldo subido
// por archivo (mismo formato backup-*.json). Requiere confirm: "RESTAURAR".
export async function POST(request: Request) {
 try {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (session.user.role !== "ADMIN") return Response.json({ error: "Solo administradores" }, { status: 403 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file") as File | null;
  const confirm = String(form?.get("confirm") || "");
  if (!file) return Response.json({ error: "No se envió ningún archivo" }, { status: 400 });
  if (confirm !== "RESTAURAR") {
   return Response.json({ error: "Falta confirmación. Escribe RESTAURAR para habilitar la restauración." }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith(".json")) {
   return Response.json({ error: "El respaldo debe ser un archivo .json" }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0) return Response.json({ error: "Archivo vacío" }, { status: 400 });

  const tmp = path.join(os.tmpdir(), `pos-backup-import-${Date.now()}.json`);
  fs.writeFileSync(tmp, buffer);
  let result: { ok: boolean; restored?: Record<string, number>; error?: string };
  try {
   result = await restoreFromBackup(tmp);
  } finally {
   try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }

  void logAudit({
   userId: parseInt(session.user.id, 10),
   userName: session.user.name,
   userRole: session.user.role,
   action: result.ok ? "update" : "delete",
   entity: "backup",
   entityId: null,
   description: result.ok
    ? `Base restaurada desde archivo subido ${file.name}`
    : `Intento fallido de restaurar ${file.name}: ${result.error}`,
   details: result.ok ? result.restored : result.error,
   ip: getClientIp(request),
  });

  if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
  return Response.json({ ok: true, restored: result.restored });
 } catch (e) {
  console.error("backup import:", e);
  return Response.json({ error: e instanceof Error ? e.message : "Error al importar el respaldo" }, { status: 500 });
 }
}
