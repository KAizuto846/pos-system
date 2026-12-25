// Limitación de intentos de login persistente (AUTH-01 / DEC-08).
// Se guarda en AppSetting (SQLite) para que sobreviva reinicios y sea común a
// todos los workers del proceso standalone. Claves:
//   loginThrottle:u:<usuario>   → por usuario (protege la cuenta)
//   loginThrottle:ip:<ip>       → por IP (protege el equipo/LAN)
// Política: 5 fallos en 15 minutos → bloqueo de 15 minutos. Un login correcto
// limpia el contador del usuario/IP. Los mensajes al cliente no revelan si el
// usuario existe.

import { prisma } from "@/lib/prisma";

export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60 * 1000;
export const LOCK_MS = 15 * 60 * 1000;
const KEY_PREFIX = "loginThrottle:";

export interface ThrottleState {
  failures: number;
  firstAt: number;
  lockedUntil: number;
}

export interface ThrottleCheck {
  blocked: boolean;
  retryAfterSec: number;
  remainingAttempts: number;
}

export function throttleIds(username: string, ip?: string | null): string[] {
  const u = username.trim().toLowerCase().slice(0, 120);
  const ids: string[] = [];
  if (u) ids.push(`u:${u}`);
  if (ip && ip.trim()) ids.push(`ip:${ip.trim().slice(0, 80)}`);
  return ids;
}

function settingKey(id: string): string {
  return KEY_PREFIX + id;
}

function parseState(raw: string): ThrottleState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ThrottleState>;
    if (typeof parsed.failures !== "number" || typeof parsed.firstAt !== "number" || typeof parsed.lockedUntil !== "number") {
      return null;
    }
    return { failures: parsed.failures, firstAt: parsed.firstAt, lockedUntil: parsed.lockedUntil };
  } catch {
    return null;
  }
}

/** ¿Alguna de las claves está bloqueada ahora? */
export async function isLoginBlocked(ids: string[], now = Date.now()): Promise<ThrottleCheck> {
  let maxRetry = 0;
  let remaining = MAX_FAILURES;
  for (const id of ids) {
    const row = await prisma.appSetting.findUnique({ where: { key: settingKey(id) } });
    if (!row) continue;
    const st = parseState(row.value);
    if (!st) continue;
    if (st.lockedUntil > now) {
      maxRetry = Math.max(maxRetry, Math.ceil((st.lockedUntil - now) / 1000));
      remaining = 0;
    } else if (now - st.firstAt <= WINDOW_MS) {
      remaining = Math.min(remaining, Math.max(0, MAX_FAILURES - st.failures));
    }
  }
  return { blocked: maxRetry > 0, retryAfterSec: maxRetry, remainingAttempts: remaining };
}

/** Registra un intento fallido en todas las claves (usuario e IP). */
export async function recordLoginFailure(ids: string[], now = Date.now()): Promise<ThrottleState> {
  let last: ThrottleState = { failures: 0, firstAt: now, lockedUntil: 0 };
  for (const id of ids) {
    const key = settingKey(id);
    const row = await prisma.appSetting.findUnique({ where: { key } });
    let st = row ? parseState(row.value) : null;
    if (!st || now - st.firstAt > WINDOW_MS) {
      st = { failures: 0, firstAt: now, lockedUntil: 0 };
    }
    st.failures += 1;
    if (st.failures >= MAX_FAILURES) {
      st.lockedUntil = now + LOCK_MS;
    }
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value: JSON.stringify(st) },
      update: { value: JSON.stringify(st) },
    });
    last = st;
  }
  return last;
}

/** Limpia los contadores tras un login correcto. */
export async function clearLoginFailures(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.appSetting.deleteMany({ where: { key: { in: ids.map(settingKey) } } });
}
