// Imagen de campaña con el modelo configurado (§8.5): POST {baseUrl}/images/generations.
// El texto del precio/descuento NO se le pide al modelo: se compone en el
// navegador con canvas (o aquí mismo, si algún día se quiere servidor).
import fs from "node:fs";
import path from "node:path";
import type { AiConfig } from "@/lib/agent/config";

/** Resuelve el nombre de archivo de un mediaPath de campaña (nuevo o legado). */
export function campaignFileFromMediaPath(mediaPath: string): string {
 const clean = (mediaPath || "").replace(/^\/+/, "").replace(/^api\/campaigns\/[^/]+\/image\/?/, "");
 const base = path.basename(clean);
 return base;
}

/** Carpeta de imágenes de campaña: SIEMPRE en POS_USER_DATA (nunca en public/,
 * que en el .exe de Windows vive dentro de Program Files y es de solo lectura). */
export function campaignUploadsDir(): string {
 return path.join(process.env.POS_USER_DATA || process.cwd(), "campaigns");
}


export interface ImageResult {
  ok: boolean;
  mediaPath?: string;
  error?: string;
}

function slugify(s: string): string {
  return (s || "campana")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export function campaignPrompt(name: string, body: string, custom?: string): string {
 if (custom && custom.trim()) return custom.trim().slice(0, 1200);
  const clean = body.replace(/\{\{[^}]+\}\}/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  return `Fotografía publicitaria de producto para una tienda de abarrotes en México, fondo limpio de mostrador, luz natural cálida, sin texto ni letras ni logotipos. Producto o tema: ${name}. Contexto: ${clean || "promoción de temporada"}.`;
}

export async function generateCampaignImage(cfg: AiConfig, name: string, body: string, customPrompt?: string): Promise<ImageResult> {
  if (!cfg.imageModel) return { ok: false, error: "No hay modelo de imágenes configurado" };
  if (!cfg.baseUrl || !cfg.apiKey) return { ok: false, error: "Falta URL o clave del proveedor de IA" };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/images/generations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.imageModel, prompt: campaignPrompt(name, body, customPrompt), size: "1024x1024", n: 1, response_format: "b64_json" }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      data?: Array<{ b64_json?: string; url?: string }>;
    };
    if (!res.ok) {
      return { ok: false, error: json.error?.message || `El proveedor de imágenes respondió HTTP ${res.status}` };
    }
    const first = json.data?.[0];
    let buffer: Buffer | null = null;
    if (first?.b64_json) {
      buffer = Buffer.from(first.b64_json, "base64");
    } else if (first?.url) {
      const img = await fetch(first.url);
      if (!img.ok) return { ok: false, error: `No se pudo descargar la imagen (HTTP ${img.status})` };
      buffer = Buffer.from(await img.arrayBuffer());
    }
    if (!buffer || buffer.length === 0) return { ok: false, error: "El proveedor no devolvió imagen" };

    const dir = campaignUploadsDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = `${slugify(name)}-${Date.now()}.png`;
    fs.writeFileSync(path.join(dir, file), buffer);
    return { ok: true, mediaPath: `campaigns/${file}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error generando la imagen" };
  }
}
