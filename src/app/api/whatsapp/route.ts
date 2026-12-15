import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import { bridgeStatus, bridgeQr, bridgeSend, bridgeUnlink } from "@/lib/whatsapp/bridge";
import { getWhatsAppConfig, saveWhatsAppConfig, parsePhones } from "@/lib/whatsapp/config";

// /api/whatsapp — ADMIN.
//   GET  ?qr=1        → estado del puente + config (y QR si se pide)
//   POST {action:"config", enabled, mode, allowedPhones, autoReply}
//   POST {action:"send", to, text}   (prueba)
//   POST {action:"unlink"}
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

  const url = new URL(request.url);
  const config = await getWhatsAppConfig();
  const status = await bridgeStatus();
  let qr: { qr: string | null; png: string | null } | null = null;
  if (url.searchParams.get("qr") === "1" && "port" in status) {
    try {
      qr = await bridgeQr();
    } catch {
      qr = null;
    }
  }
  return Response.json({ config, status, qr });
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const body = (await request.json().catch(() => null)) as
      | { action?: string; enabled?: boolean; mode?: string; allowedPhones?: string; autoReply?: boolean; to?: string; text?: string }
      | null;
    const action = body?.action || "config";

    if (action === "config") {
      const config = await saveWhatsAppConfig({
        ...(body?.enabled !== undefined ? { enabled: body.enabled === true } : {}),
        ...(body?.mode ? { mode: body.mode as "bot" | "self-chat" } : {}),
        ...(body?.allowedPhones !== undefined ? { allowedPhones: String(body.allowedPhones) } : {}),
        ...(body?.autoReply !== undefined ? { autoReply: body.autoReply === true } : {}),
      });
      void logAudit({
        userId: parseInt(session.user.id, 10),
        userName: session.user.name,
        userRole: session.user.role,
        action: "update",
        entity: "whatsapp_config",
        entityId: 0,
        description: "Configuración de WhatsApp actualizada",
        details: { enabled: config.enabled, mode: config.mode, phones: parsePhones(config.allowedPhones).length },
        ip: getClientIp(request),
      });
      return Response.json({ config, status: await bridgeStatus() });
    }

    if (action === "send") {
      const to = String(body?.to || "").replace(/[^\d]/g, "");
      const text = String(body?.text || "").trim();
      if (!to || !text) return Response.json({ error: "Indica destinatario y texto" }, { status: 400 });
      const cfg = await getWhatsAppConfig();
      // Prueba desde administración: solo a números permitidos o al propio número vinculado.
      const phones = parsePhones(cfg.allowedPhones);
      const status = await bridgeStatus();
      const selfNumber = "user" in status && status.user ? String(status.user).split(":")[0] : "";
      if (phones.length > 0 && !phones.includes(to) && to !== selfNumber) {
        return Response.json({ error: "Ese número no está en la lista de permitidos (whatsapp.allowedPhones)" }, { status: 400 });
      }
      const result = await bridgeSend(to, text);
      return Response.json({ ...result, status: await bridgeStatus() });
    }

    if (action === "unlink") {
      const result = await bridgeUnlink();
      return Response.json({ ...result, status: await bridgeStatus() });
    }

    return Response.json({ error: "Acción inválida" }, { status: 400 });
  } catch (e) {
    console.error("whatsapp API:", e);
    return Response.json({ error: "Error en WhatsApp" }, { status: 500 });
  }
}
