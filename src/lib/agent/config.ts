// Configuración del agente de IA (§5.2.1): se guarda en AppSetting (`ai.config`)
// con la API key cifrada en reposo (AES-256-GCM, clave derivada de AUTH_SECRET).
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";
import { prisma } from "@/lib/db";

const KEY = "ai.config";
const ALGO = "aes-256-gcm";

function deriveKey(): Buffer {
  const secret = process.env.AUTH_SECRET || "pos-dev-secret";
  return scryptSync(secret, "pos-ai-config", 32);
}

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored) return "";
  if (!stored.startsWith("v1:")) return ""; // formato desconocido: no adivinar
  try {
    const [, ivB64, tagB64, dataB64] = stored.split(":");
    const decipher = createDecipheriv(ALGO, deriveKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  maxSteps: number;
  enabled: boolean;
  /** Modelo de imágenes (opcional) para las piezas de campaña (§8.5). */
  imageModel: string;
  }

const DEFAULTS: AiConfig = {
  baseUrl: "",
  apiKey: "",
  model: "",
  temperature: 0.2,
  maxTokens: 800,
  maxSteps: 6,
  enabled: false,
  imageModel: "",
  };

export function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 3)}…${key.slice(-4)}`;
}

export async function getAiConfig(): Promise<AiConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  if (!row) return { ...DEFAULTS };
  try {
    const raw = JSON.parse(row.value) as Partial<AiConfig>;
    return {
      baseUrl: String(raw.baseUrl || "").replace(/\/+$/, ""),
      apiKey: raw.apiKey ? decryptSecret(String(raw.apiKey)) : "",
      model: String(raw.model || ""),
      temperature: Number.isFinite(Number(raw.temperature)) ? Number(raw.temperature) : DEFAULTS.temperature,
      maxTokens: Number.isFinite(Number(raw.maxTokens)) ? Number(raw.maxTokens) : DEFAULTS.maxTokens,
      maxSteps: Number.isFinite(Number(raw.maxSteps)) ? Number(raw.maxSteps) : DEFAULTS.maxSteps,
      enabled: raw.enabled === true,
      imageModel: String(raw.imageModel || ""),
      };
  } catch {
    return { ...DEFAULTS };
  }
}

/** La key nunca sale completa al cliente (§5.2.1). */
export async function getAiConfigMasked(): Promise<Omit<AiConfig, "apiKey"> & { apiKeyMasked: string; hasKey: boolean }> {
  const cfg = await getAiConfig();
  const { apiKey, ...rest } = cfg;
  return { ...rest, apiKeyMasked: maskKey(apiKey), hasKey: Boolean(apiKey) };
}

export async function saveAiConfig(patch: Partial<AiConfig>): Promise<void> {
  const current = (await prisma.appSetting.findUnique({ where: { key: KEY } }))?.value;
  const raw = current ? (JSON.parse(current) as Partial<AiConfig>) : {};
  // Si el parche trae apiKey vacía o ausente, se conserva la guardada.
  const nextKey = patch.apiKey === undefined ? (raw.apiKey ?? "") : patch.apiKey ? encryptSecret(patch.apiKey) : (raw.apiKey ?? "");
  const merged: Partial<AiConfig> = {
    ...raw,
    ...patch,
    apiKey: nextKey,
  };
  delete (merged as Record<string, unknown>).apiKeyMasked;
  await prisma.appSetting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(merged) }, create: { key: KEY, value: JSON.stringify(merged) } });
}
