import { describe, it, expect } from "vitest";
import nextConfig from "../../../next.config";

// WEBSEC-01: cabeceras y CSP sin orígenes personales.

describe("WEBSEC-01: cabeceras HTTP y CSP", () => {
  it("aplica cabeceras de seguridad a todas las rutas", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    expect(rules.length).toBeGreaterThan(0);
    const rule = rules.find((r) => r.source === "/(.*)");
    expect(rule).toBeTruthy();
    const map = new Map(rule!.headers.map((h) => [h.key.toLowerCase(), h.value]));
    expect(map.get("x-content-type-options")).toBe("nosniff");
    expect(map.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(map.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(map.get("permissions-policy")).toContain("camera=(self)");
    expect(map.get("permissions-policy")).toContain("geolocation=()");

    const csp = map.get("content-security-policy")!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).not.toContain("unsafe-eval"); // NODE_ENV de test = production-like
    expect(csp).not.toContain("*");
  });

  it("no expone orígenes de desarrollo personales en la configuración de producción", () => {
    const serialized = JSON.stringify(nextConfig);
    expect(serialized).not.toContain("tail0820b4");
    expect(serialized).not.toContain("192.168.");
    // En producción la clave no se define.
    expect(nextConfig.allowedDevOrigins ?? []).toEqual([]);
  });
});
