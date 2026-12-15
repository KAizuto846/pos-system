// Configuración del canal WhatsApp (§5.3): se guarda en AppSetting (`whatsapp.config`).
import { prisma } from "@/lib/db";

const KEY = "whatsapp.config";

export interface WhatsAppConfig {
  /** Lanzar el puente y aceptar envíos. */
  enabled: boolean;
  /** bot = número dedicado con respuestas; self-chat = el admin escribe a su propio número. */
  mode: "bot" | "self-chat";
  /** Teléfonos permitidos (E.164 separados por coma) para hablarle al agente. */
  allowedPhones: string;
  /** Responder a mensajes entrantes con el agente de IA (si no, solo envíos). */
  autoReply: boolean;
  /** Mostrar conteo exacto de existencias a clientes (§7.4). Si no, «sí hay». */
  stockDetail: boolean;
}

const DEFAULTS: WhatsAppConfig = { enabled: false, mode: "bot", allowedPhones: "", autoReply: false, stockDetail: false };

export function parsePhones(csv: string): string[] {
  const norm = (s: string) => s.replace(/[^\d]/g, "");
  let parts = csv
    .split(/[;,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  // Un número pegado con espacios ("+52 155 1234 5678") es UN número; dos
  // números completos separados por espacio son dos.
  if (parts.length === 1 && /\s/.test(parts[0])) {
    const tokens = parts[0].split(/\s+/).filter(Boolean);
    if (tokens.length > 1 && tokens.every((t) => norm(t).length >= 10)) parts = tokens;
  }
  return parts.map(norm).filter((p) => p.length >= 10);
}

export async function getWhatsAppConfig(): Promise<WhatsAppConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  if (!row) return { ...DEFAULTS };
  try {
    const raw = JSON.parse(row.value) as Partial<WhatsAppConfig>;
    return {
      enabled: raw.enabled === true,
      mode: raw.mode === "self-chat" ? "self-chat" : "bot",
      allowedPhones: typeof raw.allowedPhones === "string" ? raw.allowedPhones : "",
      autoReply: raw.autoReply === true,
      stockDetail: raw.stockDetail === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function saveWhatsAppConfig(patch: Partial<WhatsAppConfig>): Promise<WhatsAppConfig> {
  const current = await getWhatsAppConfig();
  const next: WhatsAppConfig = {
    enabled: patch.enabled ?? current.enabled,
    mode: patch.mode === "self-chat" ? "self-chat" : patch.mode === "bot" ? "bot" : current.mode,
    allowedPhones: patch.allowedPhones !== undefined ? String(patch.allowedPhones).slice(0, 500) : current.allowedPhones,
    autoReply: patch.autoReply ?? current.autoReply,
    stockDetail: patch.stockDetail ?? current.stockDetail,
  };
  await prisma.appSetting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(next) }, create: { key: KEY, value: JSON.stringify(next) } });
  return next;
}
