import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isAdminRole } from "@/lib/roles";
import { getAiConfig } from "@/lib/agent/config";
import { campaignPrompt } from "@/lib/agent/image";

export const runtime = "nodejs";

interface Proposal { title: string; body: string; prompt: string; discountPct: number | null; source: "agente" | "plantilla" }

function templateProposal(name: string, body: string, discountPct: number | null): Proposal {
  const clean = body.replace(/\{\{[^}]+\}\}/g, "").replace(/\s+/g, " ").trim();
  return {
    title: name.slice(0, 80),
    body: body && body.trim() ? body : `Hola {{nombre}}: ${name}. Te esperamos en {{negocio}}.`,
    prompt: campaignPrompt(name, clean),
    discountPct,
    source: "plantilla",
  };
}

function parseJsonLoose(text: string): Partial<Proposal> | null {
  const cleaned = text.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Partial<Proposal>;
  } catch {
    return null;
  }
}

// POST /api/campaigns/[id]/proposal — el agente redacta la propuesta de
// publicidad (título, texto, prompt de imagen y descuento sugerido) ANTES de
// generar la imagen. No genera imagen ni envía nada. Si el agente no está
// configurado o falla, devuelve una propuesta de plantilla (source: plantilla).
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return Response.json({ error: "No autorizado" }, { status: 401 });
    if (!isAdminRole(session.user.role)) return Response.json({ error: "Solo un administrador" }, { status: 403 });

    const { id } = await params;
    const cid = parseInt(id, 10);
    if (!Number.isInteger(cid)) return Response.json({ error: "ID inválido" }, { status: 400 });

    const campaign = await prisma.campaign.findUnique({
      where: { id: cid },
      select: { id: true, name: true, body: true, goal: true, segment: true },
    });
    if (!campaign) return Response.json({ error: "Campaña no encontrada" }, { status: 404 });

    let discountPct: number | null = null;
    try {
      const seg = JSON.parse(campaign.segment || "{}") as { discountPct?: number };
      if (typeof seg.discountPct === "number" && Number.isFinite(seg.discountPct)) discountPct = seg.discountPct;
    } catch { /* segmento no JSON */ }

    const fallback = templateProposal(campaign.name, campaign.body, discountPct);
    const cfg = await getAiConfig();
    if (!cfg.enabled || !cfg.baseUrl || !cfg.apiKey || !cfg.model) {
      return Response.json({ proposal: fallback });
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.6,
          max_tokens: 500,
          messages: [
            {
              role: "system",
              content:
                "Redactas publicidad para una tienda en México. Responde SOLO con JSON válido, sin texto extra, con las claves: title (máx 60 caracteres), body (mensaje de WhatsApp máx 300 caracteres, puede usar {{nombre}} y {{negocio}}), prompt (descripción en español para generar una foto publicitaria del producto, sin texto ni logos en la imagen), discountPct (número o null).",
            },
            {
              role: "user",
              content: JSON.stringify({
                nombre: campaign.name,
                textoActual: campaign.body,
                objetivo: campaign.goal,
                descuentoPropuesto: discountPct,
              }),
            },
          ],
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = json.choices?.[0]?.message?.content || "";
      const parsed = parseJsonLoose(content);
      if (!parsed) throw new Error("Respuesta sin JSON");
      const proposal: Proposal = {
        title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim().slice(0, 80) : fallback.title,
        body: typeof parsed.body === "string" && parsed.body.trim() ? parsed.body.trim().slice(0, 1000) : fallback.body,
        prompt: typeof parsed.prompt === "string" && parsed.prompt.trim() ? parsed.prompt.trim().slice(0, 1200) : fallback.prompt,
        discountPct: typeof parsed.discountPct === "number" && Number.isFinite(parsed.discountPct) ? parsed.discountPct : discountPct,
        source: "agente",
      };
      return Response.json({ proposal });
    } catch {
      return Response.json({ proposal: { ...fallback, source: "plantilla" as const } });
    }
  } catch (e) {
    console.error("campaign proposal:", e);
    return Response.json({ error: "Error al generar la propuesta" }, { status: 500 });
  }
}
