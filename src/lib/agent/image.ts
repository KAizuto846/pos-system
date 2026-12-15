// Imagen de campaña con el modelo configurado (§8.5): POST {baseUrl}/images/generations.
// El texto del precio/descuento NO se le pide al modelo: se compone en el
// navegador con canvas (o aquí mismo, si algún día se quiere servidor).
import fs from "node:fs";
import path from "node:path";
import type { AiConfig } from "@/lib/agent/config";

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

export function campaignPrompt(name: string, body: string): string {
  const clean = body.replace(/\{\{[^}]+\}\}/g, "").replace(/\s+/g, " ").trim().slice(0, 200);
  return `Fotografía publicitaria de producto para una tienda de abarrotes en México, fondo limpio de mostrador, luz natural cálida, sin texto ni letras ni logotipos. Producto o tema: ${name}. Contexto: ${clean || "promoción de temporada"}.`;
}

export async function generateCampaignImage(cfg: AiConfig, name: string, body: string): Promise<ImageResult> {
  if (!cfg.imageModel) return { ok: false, error: "No hay modelo de imágenes configurado" };
  if (!cfg.baseUrl || !cfg.apiKey) return { ok: false, error: "Falta URL o clave del proveedor de IA" };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/images/generations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.imageModel, prompt: campaignPrompt(name, body), size: "1024x1024", n: 1, response_format: "b64_json" }),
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

    const dir = path.join(process.cwd(), "public", "campaigns");
    fs.mkdirSync(dir, { recursive: true });
    const file = `${slugify(name)}-${Date.now()}.png`;
    fs.writeFileSync(path.join(dir, file), buffer);
    return { ok: true, mediaPath: `/campaigns/${file}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error generando la imagen" };
  }
}
