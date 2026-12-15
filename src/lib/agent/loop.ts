// Bucle del agente (§5.2.3): tool-calling compatible con OpenAI usando fetch
// (sin SDK). Solo lee: las tools disponibles son las de tools.ts.
import type { AiConfig } from "./config";
import { openAiTools, TOOLS_BY_NAME, toolsForRole } from "./tools";
import { roleAtLeast, type ToolContext } from "./permissions";

export interface ChatMsg {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
  name?: string;
}

export interface ToolTrace {
  name: string;
  args: string;
  resultSummary: string;
}

export interface AgentResult {
  reply: string;
  trace: ToolTrace[];
  steps: number;
  tokens: number;
  /** Se llena si el modelo no acepta tools y se respondió sin herramientas. */
  degraded?: string;
}

function summarize(v: unknown, max = 1500): string {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function describeFetchError(status: number, body: string): string {
  const short = body.slice(0, 300);
  if (status === 401 || status === 403) return `La API rechazó la clave (HTTP ${status}). Revisa la API key. ${short}`;
  if (status === 404) return `URL o modelo no encontrado (HTTP 404). Revisa la URL base y el nombre del modelo. ${short}`;
  if (status === 429) return "El proveedor respondió 429 (límite de uso). Intenta de nuevo en un momento.";
  return `El proveedor respondió HTTP ${status}: ${short}`;
}

export function systemPrompt(ctx: ToolContext, businessName: string, now = new Date()): string {
  return [
    `Eres el asistente del POS de "${businessName}". Hoy es ${now.toLocaleDateString("es-MX", { weekday: "long", year: "numeric", month: "long", day: "numeric" })} (${now.toISOString()}).`,
    `Hablas con ${ctx.userName} (rol ${ctx.role}). Responde en español, breve y claro, con cifras en pesos.`,
    "Usa SOLO las herramientas disponibles para obtener datos reales: no inventes cifras ni supongas ventas. Si falta un dato o un rango de fechas, pídelo.",
    "No puedes modificar ni borrar nada: solo consultas y reportas. Si te piden cambiar precios, borrar productos o hacer una venta, di que no puedes y explica qué ventana del POS se usa.",
    ctx.role === "ADMIN" ? "Como administrador puede consultar el negocio completo." : "Solo puedes ver las ventas del usuario que pregunta, no las del negocio ni costos.",
  ].join("\n");
}

export async function runAgent(opts: {
  cfg: AiConfig;
  ctx: ToolContext;
  businessName: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  message: string;
}): Promise<AgentResult> {
  const { cfg, ctx } = opts;
  const tools = openAiTools(ctx.role);
  const messages: ChatMsg[] = [
    { role: "system", content: systemPrompt(ctx, opts.businessName) },
    ...opts.history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: opts.message },
  ];

  const trace: ToolTrace[] = [];
  let tokens = 0;
  let degraded: string | undefined;
  let useTools = tools.length > 0;
  const maxSteps = Math.min(10, Math.max(1, cfg.maxSteps || 6));

  for (let step = 1; step <= maxSteps; step++) {
    const body = {
      model: cfg.model,
      messages,
      temperature: cfg.temperature,
      max_tokens: cfg.maxTokens,
      ...(useTools ? { tools, tool_choice: "auto" } : {}),
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      const msg = e instanceof Error && e.name === "AbortError" ? "Tiempo de espera agotado (30 s) llamando al modelo" : e instanceof Error ? e.message : "Error de red llamando al modelo";
      return { reply: `No pude consultar al modelo: ${msg}`, trace, steps: step, tokens, ...(degraded ? { degraded } : {}) };
    }
    const text = await res.text();
    clearTimeout(timer);

    if (!res.ok) {
      // Modelo sin soporte de tools: se degrada a chat simple una sola vez.
      if (useTools && res.status === 400 && /tool/i.test(text) && !degraded) {
        useTools = false;
        degraded = "El modelo no aceptó herramientas; se respondió sin ellas (los datos pueden faltar).";
        continue;
      }
      return { reply: `No pude consultar al modelo: ${describeFetchError(res.status, text)}`, trace, steps: step, tokens, ...(degraded ? { degraded } : {}) };
    }

    let json: { choices?: Array<{ message?: ChatMsg }>; usage?: { total_tokens?: number } };
    try {
      json = JSON.parse(text);
    } catch {
      return { reply: `El endpoint no devolvió JSON válido. ¿Es compatible con OpenAI? (${text.slice(0, 160)})`, trace, steps: step, tokens };
    }
    tokens += json.usage?.total_tokens ?? 0;
    const msg = json.choices?.[0]?.message;
    if (!msg) return { reply: "El modelo respondió vacío.", trace, steps: step, tokens };

    const calls = msg.tool_calls || [];
    if (calls.length === 0) {
      return { reply: (msg.content || "").trim() || "El modelo no dio una respuesta.", trace, steps: step, tokens, ...(degraded ? { degraded } : {}) };
    }

    messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: calls });
    for (const call of calls) {
      const name = call.function?.name || "";
      const rawArgs = call.function?.arguments || "{}";
      const def = TOOLS_BY_NAME[name];
      let result: unknown;
      if (!def || !roleAtLeast(ctx.role, def.minRole) || !toolsForRole(ctx.role).some((t) => t.name === name)) {
        result = { error: `La herramienta ${name} no está disponible para tu rol` };
      } else {
        try {
          const args = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
          result = await def.run(args, ctx);
        } catch (e) {
          result = { error: e instanceof Error ? e.message : "Error ejecutando la herramienta" };
        }
      }
      const summary = summarize(result);
      trace.push({ name, args: rawArgs.slice(0, 400), resultSummary: summary.slice(0, 400) });
      messages.push({ role: "tool", tool_call_id: call.id, name, content: summary });
    }
  }

  return { reply: "No alcancé una respuesta final en los pasos permitidos. Intenta preguntar de forma más concreta.", trace, steps: maxSteps, tokens, ...(degraded ? { degraded } : {}) };
}
