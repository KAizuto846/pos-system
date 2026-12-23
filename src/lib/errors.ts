// Traducción de errores técnicos a mensajes que dicen qué pasó y qué hacer.
// Regla: si el texto ya es español legible se muestra tal cual; si parece un
// error de Prisma / red / timeout, se traduce con este mapa corto.

const MAP: Array<[RegExp, string]> = [
  [/timed? ?out|ETIMEDOUT|AbortError/i, "La operación tardó demasiado. Revisa la conexión e inténtalo otra vez."],
  [/unique constraint|P2002/i, "Ya existe un registro con esos datos."],
  [/foreign key constraint|P2003/i, "No se puede completar: hay registros relacionados que lo impiden."],
  [/record.*not found|P2025/i, "El registro ya no existe. Actualiza la pantalla e inténtalo de nuevo."],
  [/P1001|ECONNREFUSED|Failed to fetch|NetworkError|fetch failed|load failed/i, "No hay conexión con el servidor del POS. ¿Sigue abierto en esta computadora?"],
  [/P20\d\d|PrismaClient/i, "La base de datos no respondió. Cierra la ventana unos segundos e inténtalo otra vez."],
];

export function friendlyError(raw: unknown, fallback = "No se pudo completar la operación."): string {
  const text = raw instanceof Error ? raw.message : typeof raw === "string" ? raw : "";
  if (!text) return fallback;
  for (const [re, msg] of MAP) {
    if (re.test(text)) return msg;
  }
  // Texto en español legible (tiene letras y no parece un identificador técnico)
  if (/[áéíóúñ¿¡]/i.test(text) || (/[a-z]{4,}\s+[a-z]{3,}/i.test(text) && !/^(Error|TypeError|SyntaxError|Invalid)\b/.test(text))) {
    return text;
  }
  return fallback;
}

/** Extrae el mensaje de un `{ error: string }` de la API y lo traduce. */
export async function apiError(res: Response, fallback?: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string") return friendlyError(data.error, fallback);
  } catch {
    // respuesta sin JSON
  }
  return friendlyError(undefined, fallback);
}
