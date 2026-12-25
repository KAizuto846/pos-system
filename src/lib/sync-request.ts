import { timingSafeEqual } from "node:crypto";

export class SyncRequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function secretsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * ADR-0001 §2.7: la sincronización falla CERRADA.
 * Si `SYNC_SECRET` no está configurado en este equipo, ninguna request de sync
 * se acepta (antes se aceptaban todas: P0-SYNC-05). La comparación es en
 * tiempo constante.
 */
export function isSyncAuthorized(request: Request): boolean {
  const secret = (process.env.SYNC_SECRET ?? "").trim();
  if (!secret) return false;
  const provided = request.headers.get("x-sync-secret") ?? "";
  if (!provided) return false;
  return secretsEqual(provided, secret);
}

/** Motivo del rechazo para respuestas 401 (nunca revela el secreto). */
export function syncAuthError(request: Request): string {
  const secret = (process.env.SYNC_SECRET ?? "").trim();
  if (!secret) return "SYNC_SECRET no configurado en este equipo";
  if (!request.headers.get("x-sync-secret")) return "Falta header x-sync-secret";
  return "x-sync-secret inválido";
}

export async function readLimitedJson(request: Request, maxBytes: number): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new SyncRequestError("Payload too large", 413);
  }

  if (!request.body) throw new SyncRequestError("Request body required", 400);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new SyncRequestError("Payload too large", 413);
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new SyncRequestError("Invalid JSON payload", 400);
  }
}
