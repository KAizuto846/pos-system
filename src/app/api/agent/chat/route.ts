import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { logAudit, getClientIp } from "@/lib/audit";
import { getAiConfig } from "@/lib/agent/config";
import { runAgent } from "@/lib/agent/loop";
import { normalizeRole, type ToolContext } from "@/lib/agent/permissions";

// POST /api/agent/chat { message, conversationId? }
// El agente solo lee datos (tools de solo lectura). Guarda la conversación en
// AgentConversation / AgentMessage. Un HELPER no tiene acceso al agente.
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });

    const role = normalizeRole(session.user.role);
    if (role === "HELPER") {
      return Response.json({ error: "El agente de IA no está disponible para ayudantes" }, { status: 403 });
    }

    const body = (await request.json().catch(() => null)) as { message?: string; conversationId?: number } | null;
    const message = (body?.message || "").trim();
    if (!message) return Response.json({ error: "Escribe tu pregunta" }, { status: 400 });
    if (message.length > 2000) return Response.json({ error: "La pregunta es demasiado larga (máx. 2000 caracteres)" }, { status: 400 });

    const cfg = await getAiConfig();
    if (!cfg.enabled || !cfg.baseUrl || !cfg.apiKey || !cfg.model) {
      return Response.json(
        { error: "El agente de IA no está configurado. Un administrador debe poner URL, modelo y clave en Administración → Agente de IA — proveedor." },
        { status: 400 }
      );
    }

    const userId = parseInt(session.user.id, 10);
    let conversationId = body?.conversationId && Number.isInteger(body.conversationId) ? body.conversationId : null;
    if (conversationId) {
      const conv = await prisma.agentConversation.findUnique({ where: { id: conversationId }, select: { userId: true } });
      if (!conv || conv.userId !== userId) {
        return Response.json({ error: "Conversación no encontrada" }, { status: 404 });
      }
    } else {
      const created = await prisma.agentConversation.create({
        data: { userId, channel: "app", title: message.slice(0, 80) },
        select: { id: true },
      });
      conversationId = created.id;
    }

    const previous = await prisma.agentMessage.findMany({
      where: { conversationId, role: { in: ["user", "assistant"] } },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { role: true, content: true },
    });
    const history = previous.reverse() as Array<{ role: "user" | "assistant"; content: string }>;

    const ctx: ToolContext = { userId, userName: session.user.name || "usuario", role };
    const result = await runAgent({ cfg, ctx, businessName: process.env.BUSINESS_NAME || "mi negocio", history, message });

    // Solo se persisten los mensajes visibles (user/assistant) y un resumen
    // corto de cada herramienta usada, para auditoría y depuración.
    await prisma.agentMessage.create({ data: { conversationId, role: "user", content: message } });
    for (const t of result.trace) {
      await prisma.agentMessage.create({
        data: { conversationId, role: "tool", toolName: t.name, toolArgs: t.args, toolResultSummary: t.resultSummary },
      });
    }
    await prisma.agentMessage.create({ data: { conversationId, role: "assistant", content: result.reply, tokens: result.tokens } });
    await prisma.agentConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });

    void logAudit({
      userId,
      userName: session.user.name,
      userRole: session.user.role,
      action: "agent.query",
      entity: "agent_conversation",
      entityId: conversationId,
      description: `Consulta al agente de IA: ${message.slice(0, 80)}`,
      details: { tools: result.trace.map((t) => t.name), steps: result.steps },
      ip: getClientIp(request),
    });

    return Response.json({
      conversationId,
      reply: result.reply,
      tools: result.trace.map((t) => t.name),
      degraded: result.degraded ?? null,
      markdown: true,
    });
  } catch (e) {
    console.error("agent chat:", e);
    return Response.json({ error: "Error al consultar al agente" }, { status: 500 });
  }
}
