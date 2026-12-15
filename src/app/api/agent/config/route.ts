import { auth } from "@/lib/auth";
import { isAdminRole } from "@/lib/roles";
import { logAudit, getClientIp } from "@/lib/audit";
import { getAiConfigMasked, saveAiConfig } from "@/lib/agent/config";
import { probeProvider } from "@/lib/agent/probe";

// GET /api/agent/config — configuración del agente con la key enmascarada.
export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
  if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });
  return Response.json(await getAiConfigMasked());
}

/**
 * POST /api/agent/config — guarda (ADMIN).
 * Body: { baseUrl, apiKey?, model, temperature?, maxTokens?, maxSteps?, enabled?, test? }
 * Si `test` es true, además prueba `GET {baseUrl}/models` y distingue 401/404/400/timeout.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return Response.json({ error: "Cuerpo inválido" }, { status: 400 });

    if (body.baseUrl !== undefined) {
      const url = String(body.baseUrl).trim();
      if (url && !/^https?:\/\//i.test(url)) return Response.json({ error: "La URL debe empezar con http:// o https://" }, { status: 400 });
    }

    await saveAiConfig({
      ...(body.baseUrl !== undefined ? { baseUrl: String(body.baseUrl).trim().replace(/\/+$/, "") } : {}),
      ...(body.apiKey !== undefined ? { apiKey: String(body.apiKey) } : {}),
      ...(body.model !== undefined ? { model: String(body.model).trim() } : {}),
      ...(body.temperature !== undefined ? { temperature: Number(body.temperature) } : {}),
      ...(body.maxTokens !== undefined ? { maxTokens: Number(body.maxTokens) } : {}),
      ...(body.maxSteps !== undefined ? { maxSteps: Number(body.maxSteps) } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled === true } : {}),
 ...(body.imageModel !== undefined ? { imageModel: String(body.imageModel).trim() } : {}),
    });

    void logAudit({
      userId: parseInt(session.user.id, 10),
      userName: session.user.name,
      userRole: session.user.role,
      action: "update",
      entity: "ai_config",
      entityId: 0,
      description: "Configuración del agente de IA actualizada",
      details: { model: body.model, baseUrl: body.baseUrl, enabled: body.enabled },
      ip: getClientIp(request),
    });

    let probe: { ok: boolean; status?: number; message: string; models?: string[] } | null = null;
    if (body.test === true) {
      probe = await probeProvider();
    }

    return Response.json({ ...(await getAiConfigMasked()), ...(probe ? { probe } : {}) });
  } catch (e) {
    console.error("agent config:", e);
    return Response.json({ error: "Error al guardar la configuración" }, { status: 500 });
  }
}
