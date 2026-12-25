import { describe, it, expect } from "vitest";
import path from "node:path";
import { createRequire } from "node:module";

// ELECTRON-01: helpers puros de endurecimiento del shell.
const require = createRequire(import.meta.url);
const sec = require("../../electron/security.js");

describe("ELECTRON-01: validación de navegación, IPC y configuración", () => {
  const appDir = path.resolve(__dirname, "..", "..", "electron");

  it("solo abre externamente URLs http(s)", () => {
    expect(sec.isSafeExternalUrl("https://example.com/x")).toBe(true);
    expect(sec.isSafeExternalUrl("http://example.com")).toBe(true);
    expect(sec.isSafeExternalUrl("file:///etc/passwd")).toBe(false);
    expect(sec.isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(sec.isSafeExternalUrl("smb://host/share")).toBe(false);
    expect(sec.isSafeExternalUrl("no-es-url")).toBe(false);
  });

  it("rechaza peerUrl con esquema, rutas o caracteres raros", () => {
    expect(sec.isSafePeerUrl("192.168.1.20:3000")).toBe(true);
    expect(sec.isSafePeerUrl("pos-equipo.local:3000")).toBe(true);
    expect(sec.isSafePeerUrl("[::1]:3000")).toBe(true);
    expect(sec.isSafePeerUrl("http://192.168.1.20:3000")).toBe(false);
    expect(sec.isSafePeerUrl("192.168.1.20:3000/../../x")).toBe(false);
    expect(sec.isSafePeerUrl("127.0.0.1:3000@evil.com")).toBe(false);
    expect(sec.isSafePeerUrl("")).toBe(false);
  });

  it("permite navegar solo dentro de la app, data:text/html y loopback en los puertos locales", () => {
    const opts = { appDir, ports: [3000, 3001] };
    expect(sec.isAllowedNavigation(`file://${path.join(appDir, "loading.html")}`, opts)).toBe(true);
    expect(sec.isAllowedNavigation(`file://${path.join(appDir, "..", "..", "etc", "passwd")}`, opts)).toBe(false);
    expect(sec.isAllowedNavigation("data:text/html,<h1>x</h1>", opts)).toBe(true);
    expect(sec.isAllowedNavigation("http://127.0.0.1:3000/pos", opts)).toBe(true);
    expect(sec.isAllowedNavigation("http://localhost:3001/login", opts)).toBe(true);
    expect(sec.isAllowedNavigation("http://127.0.0.1:4444/pos", opts)).toBe(false);
    expect(sec.isAllowedNavigation("http://169.254.169.254/latest/meta-data", opts)).toBe(false);
    expect(sec.isAllowedNavigation("https://evil.example.com", opts)).toBe(false);
    expect(sec.isAllowedNavigation("javascript:alert(1)", opts)).toBe(false);
  });

  it("limita set-config a una allowlist con valores saneados", () => {
    expect(sec.isAllowedConfigKey("ticketPrinter")).toBe(true);
    expect(sec.isAllowedConfigKey("__proto__")).toBe(false);
    expect(sec.isAllowedConfigKey("anything")).toBe(false);

    expect(sec.sanitizeConfigValue("serverPort", "3000")).toBe(3000);
    expect(sec.sanitizeConfigValue("serverPort", 22)).toBeNull(); // puerto privilegiado
    expect(sec.sanitizeConfigValue("serverPort", "abc")).toBeNull();
    expect(sec.sanitizeConfigValue("ticketWidth", 80)).toBe(80);
    expect(sec.sanitizeConfigValue("ticketWidth", 9999)).toBeNull();
    expect(sec.sanitizeConfigValue("mode", "server")).toBe("server");
    expect(sec.sanitizeConfigValue("mode", "root")).toBeNull();
    expect(sec.sanitizeConfigValue("deviceName", "x".repeat(1000))?.length).toBe(500);
    expect(sec.sanitizeConfigValue("keyInyectada", "x")).toBeNull();
    expect(sec.sanitizeConfigValue("ticketPrinter", { evil: true })).toBeNull();
  });

  it("sanea el payload de impresión (texto y nombre de impresora)", () => {
    expect(sec.sanitizePrintPayload({ text: "hola", printerName: "POS-80" })).toEqual({ text: "hola", printerName: "POS-80" });
    expect(sec.sanitizePrintPayload({ text: "", printerName: "POS-80" })).toBeNull();
    expect(sec.sanitizePrintPayload({ text: "hola", printerName: "" })).toBeNull();
    expect(sec.sanitizePrintPayload({ text: "x".repeat(70000), printerName: "P" })).toBeNull();
    expect(sec.sanitizePrintPayload(null)).toBeNull();
    expect(sec.sanitizePrintPayload({ text: 123, printerName: "P" })).toBeNull();
  });

  it("sanea opciones de Tailscale y del wizard inicial", () => {
    expect(sec.sanitizeTailscaleOpts({ authkey: " tskey-abc ", funnel: 1 })).toEqual({ authkey: "tskey-abc", funnel: true });
    expect(sec.sanitizeTailscaleOpts(null)).toEqual({ authkey: "", funnel: false });

    const first = sec.sanitizeFirstRunArgs("server", "https://relay.example.com", "secreto", { authkey: "k", funnel: false });
    expect(first.mode).toBe("server");
    expect(first.relayUrl).toBe("https://relay.example.com");

    const evil = sec.sanitizeFirstRunArgs("root", "javascript:alert(1)", null, null);
    expect(evil.mode).toBe("server");
    expect(evil.relayUrl).toBe("");
    expect(evil.relaySecret).toBe("");
  });
});
