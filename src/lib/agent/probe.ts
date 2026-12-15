import { getAiConfig } from "./config";

/** Prueba la conexión al proveedor (API compatible OpenAI): GET {baseUrl}/models. */
export async function probeProvider(): Promise<{ ok: boolean; status?: number; message: string; models?: string[] }> {
  const cfg = await getAiConfig();
  if (!cfg.baseUrl || !cfg.apiKey) return { ok: false, message: "Falta la URL base o la API key" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${cfg.baseUrl}/models`, { headers: { Authorization: `Bearer ${cfg.apiKey}` }, signal: controller.signal });
    const text = await res.text();
    if (res.status === 401 || res.status === 403) return { ok: false, status: res.status, message: `La API rechazó la clave (HTTP ${res.status})` };
    if (res.status === 404) return { ok: false, status: 404, message: "El endpoint /models no existe (HTTP 404). ¿La URL base incluye /v1?" };
    if (!res.ok) return { ok: false, status: res.status, message: `El proveedor respondió HTTP ${res.status}: ${text.slice(0, 160)}` };
    let models: string[] = [];
    try {
      const json = JSON.parse(text) as { data?: Array<{ id?: string }> };
      models = (json.data || []).map((m) => String(m.id || "")).filter(Boolean).slice(0, 40);
    } catch {
      return { ok: false, message: "La respuesta de /models no es JSON válido: el endpoint no parece compatible con OpenAI" };
    }
    const hasModel = !cfg.model || models.length === 0 || models.includes(cfg.model);
    return {
      ok: true,
      status: res.status,
      models,
      message: hasModel
        ? `Conexión correcta (${models.length} modelos visibles)`
        : `Conexión correcta, pero el modelo «${cfg.model}» no aparece en la lista del proveedor`,
    };
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return { ok: false, message: "Tiempo de espera agotado (15 s) conectando con el proveedor" };
    return { ok: false, message: e instanceof Error ? e.message : "Error de red" };
  } finally {
    clearTimeout(timer);
  }
}
