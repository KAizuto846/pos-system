import { test, expect } from "@playwright/test";

// E2E-01: humo de navegador. Login real (NextAuth Credentials), carga del POS
// y verificación del fail-closed del API de sync sin secreto.

test("login con usuario sembrado y carga de la pantalla de venta", async ({ page }) => {
  await page.goto("/login");
  const usuario = page.getByPlaceholder("Usuario");
  await expect(usuario).toBeVisible();
  await usuario.fill("e2e-admin");
  await page.getByPlaceholder("Contraseña").fill("e2e-password-123");
  await page.getByRole("button", { name: /Iniciar Sesión/i }).click();

  await page.waitForURL((u) => u.pathname === "/", { timeout: 30_000 });
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto("/pos");
  await expect(page.getByText(/Cobrar/i).first()).toBeVisible({ timeout: 30_000 });
});

test("cabeceras de seguridad activas en la respuesta", async ({ request }) => {
  const res = await request.get("/login");
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["content-security-policy"]).not.toContain("unsafe-eval");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["permissions-policy"]).toContain("camera=(self)");
});

test("API de sync sin x-sync-secret responde 401 (fail-closed)", async ({ request }) => {
  const res = await request.post("/api/sync/pull", { data: { deviceId: "e2e", since: 0 } });
  expect(res.status()).toBe(401);
});
