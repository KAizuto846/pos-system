import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { createTestDb, type TestDb } from "../../helpers/test-db";

const h = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.client;
  },
  initializePrisma: async () => {},
}));

import {
  clearLoginFailures,
  isLoginBlocked,
  MAX_FAILURES,
  recordLoginFailure,
  throttleIds,
  WINDOW_MS,
  LOCK_MS,
} from "@/lib/login-throttle";
import { registerSchema, resetPasswordSchema, userSchema } from "@/lib/validations";

// AUTH-01: limitación de intentos persistente + política de contraseñas.

describe("AUTH-01: login throttle persistente", () => {
  let db: TestDb;

  beforeAll(async () => {
    db = createTestDb("helios-auth");
    h.client = db.prisma;
  });

  afterAll(async () => {
    await db.cleanup();
  });

  beforeEach(async () => {
    await db.prisma.appSetting.deleteMany();
  });

  it("bloquea tras 5 fallos durante 15 minutos y reporta reintento", async () => {
    const ids = throttleIds("Cajero", "192.168.1.50");
    const t0 = 1_700_000_000_000;

    expect((await isLoginBlocked(ids, t0)).blocked).toBe(false);

    for (let i = 1; i < MAX_FAILURES; i++) {
      await recordLoginFailure(ids, t0 + i);
      const check = await isLoginBlocked(ids, t0 + i);
      expect(check.blocked).toBe(false);
      expect(check.remainingAttempts).toBe(MAX_FAILURES - i);
    }

    await recordLoginFailure(ids, t0 + MAX_FAILURES);
    const blocked = await isLoginBlocked(ids, t0 + MAX_FAILURES);
    expect(blocked.blocked).toBe(true);
    expect(blocked.retryAfterSec).toBe(Math.ceil(LOCK_MS / 1000));

    // Pasado el bloqueo se permite de nuevo.
    const later = t0 + MAX_FAILURES + LOCK_MS + 1;
    expect((await isLoginBlocked(ids, later)).blocked).toBe(false);
  });

  it("la ventana de 15 minutos reinicia el contador", async () => {
    const ids = throttleIds("cajero2", "10.0.0.5");
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < MAX_FAILURES - 1; i++) await recordLoginFailure(ids, t0 + i);
    // Pasada la ventana, el siguiente fallo empieza de cero.
    const after = t0 + WINDOW_MS + 1000;
    const st = await recordLoginFailure(ids, after);
    expect(st.failures).toBe(1);
    expect((await isLoginBlocked(ids, after)).blocked).toBe(false);
  });

  it("el bloqueo por IP afecta a cualquier usuario desde esa IP", async () => {
    const ip = "192.168.1.99";
    const attacker = throttleIds("admin", ip);
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < MAX_FAILURES; i++) await recordLoginFailure(attacker, t0 + i);

    const otherUserSameIp = throttleIds("otro-usuario", ip);
    expect((await isLoginBlocked(otherUserSameIp, t0 + MAX_FAILURES)).blocked).toBe(true);

    // Otro usuario desde otra IP no está bloqueado.
    const otherIp = throttleIds("otro-usuario", "192.168.1.100");
    expect((await isLoginBlocked(otherIp, t0 + MAX_FAILURES)).blocked).toBe(false);
  });

  it("un login correcto limpia los contadores del usuario y la IP", async () => {
    const ids = throttleIds("cajero3", "10.0.0.7");
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < MAX_FAILURES; i++) await recordLoginFailure(ids, t0 + i);
    expect((await isLoginBlocked(ids, t0 + MAX_FAILURES)).blocked).toBe(true);

    await clearLoginFailures(ids);
    expect((await isLoginBlocked(ids, t0 + MAX_FAILURES)).blocked).toBe(false);
    expect(await db.prisma.appSetting.count()).toBe(0);
  });

  it("normaliza el usuario (mayúsculas/espacios) para que no se evade el límite", async () => {
    const t0 = 1_700_000_000_000;
    const lower = throttleIds("cajero4", null);
    const upper = throttleIds("  CAJERO4  ", null);
    for (let i = 0; i < MAX_FAILURES; i++) await recordLoginFailure(lower, t0 + i);
    expect((await isLoginBlocked(upper, t0 + MAX_FAILURES)).blocked).toBe(true);
  });
});

describe("AUTH-01: política de contraseñas (altas y cambios)", () => {
  it("registerSchema rechaza contraseñas de menos de 8 caracteres", () => {
    const base = { username: "nuevo", name: "Nuevo", role: "CASHIER" as const };
    expect(registerSchema.safeParse({ ...base, password: "123456" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "1234567" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: "12345678" }).success).toBe(true);
  });

  it("resetPasswordSchema exige 8+ caracteres", () => {
    expect(resetPasswordSchema.safeParse({ token: "0123456789", password: "abcdef" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: "0123456789", password: "abcdefgh" }).success).toBe(true);
  });

  it("userSchema exige 8+ si se define contraseña, pero permite actualizar sin cambiarla", () => {
    const base = { username: "usuario", name: "U", role: "CASHIER" as const };
    expect(userSchema.safeParse({ ...base, password: "corta" }).success).toBe(false);
    expect(userSchema.safeParse({ ...base, password: "suficiente" }).success).toBe(true);
    expect(userSchema.safeParse(base).success).toBe(true);
  });
});
