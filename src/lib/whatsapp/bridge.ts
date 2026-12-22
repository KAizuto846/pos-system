// Lado POS del puente de WhatsApp (§5.3): lanza el proceso hijo (Baileys) y le
// habla por localhost. Si el puente no está o falla, TODO lo demás sigue
// funcionando: los envíos devuelven { ok:false, skipped:true } y no bloquean.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

interface BridgeState {
 proc: ChildProcess | null;
 port: number;
 token: string;
 starting: Promise<void> | null;
 lastError: string;
 startedAt: number;
 /** Tras un fallo no se reintenta el spawn hasta este instante (evita
  *  relanzar el hijo cada 6 s y el parpadeo de consola en Windows). */
 failUntil: number;
}

const g = globalThis as unknown as { __posWhatsAppBridge?: BridgeState };

function state(): BridgeState {
 if (!g.__posWhatsAppBridge) {
 g.__posWhatsAppBridge = { proc: null, port: 0, token: "", starting: null, lastError: "", startedAt: 0, failUntil: 0 };
 }
 return g.__posWhatsAppBridge;
}

function sessionDir(): string {
  const explicit = process.env.WA_SESSION_DIR;
  if (explicit) return explicit;
  return path.join(os.homedir(), ".pos-system", "whatsapp-session");
}

function findBridgeScript(): string | null {
  if (process.env.WA_BRIDGE_SCRIPT && fs.existsSync(process.env.WA_BRIDGE_SCRIPT)) return process.env.WA_BRIDGE_SCRIPT;
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, "whatsapp-bridge", "server.mjs"),
    path.join(cwd, "..", "whatsapp-bridge", "server.mjs"),
    path.join(cwd, "..", "..", "whatsapp-bridge", "server.mjs"),
    path.join(cwd, "..", "..", "..", "whatsapp-bridge", "server.mjs"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

async function start(): Promise<void> {
 const s = state();
 if (s.proc && s.port) return;
 if (s.failUntil > Date.now() && !s.proc) {
 throw new Error(s.lastError || "puente no disponible");
 }
 const script = findBridgeScript();
 if (!script) {
 s.lastError = "No se encontró whatsapp-bridge/server.mjs";
 s.failUntil = Date.now() + 5 * 60_000;
 throw new Error(s.lastError);
 }
  s.token = randomUUID();
  s.lastError = "";
  s.port = 0;

  const child = spawn(process.execPath, [script], {
    cwd: path.dirname(script),
    env: {
      ...process.env,
      // Cuando el POS corre dentro de Electron, process.execPath es el .exe de
      // Electron: con esto se comporta como Node para el puente.
      ELECTRON_RUN_AS_NODE: "1",
      BRIDGE_HOST: "127.0.0.1",
      BRIDGE_PORT: "0",
      BRIDGE_TOKEN: s.token,
      SESSION_DIR: sessionDir(),
    },
    stdio: ["ignore", "pipe", "pipe"],
    // Windows: el hijo no debe abrir una ventana de consola encima del POS.
    windowsHide: true,
    });
  s.proc = child;
  s.startedAt = Date.now();

  let buffer = "";
  let portResolved = false;
  child.stdout?.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    const m = /BRIDGE_PORT=(\d+)/.exec(buffer);
    if (m && !portResolved) {
      s.port = Number(m[1]);
      portResolved = true;
    }
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    s.lastError = chunk.toString().slice(0, 300);
  });
  child.on("exit", (code) => {
  s.proc = null;
  if (!portResolved) s.lastError = `El puente salió con código ${code}`;
  else s.port = 0;
  // Si se cae, no relanzarlo inmediatamente (bucle de spawns en Windows).
  s.failUntil = Date.now() + 30_000;
  });

  // Esperar a que anuncie el puerto (máx. 15 s).
  const deadline = Date.now() + 15_000;
  while (s.port === 0 && Date.now() < deadline) {
    if (!s.proc) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (s.port === 0) {
  s.lastError = s.lastError || "El puente no anunció su puerto";
  s.failUntil = Date.now() + 60_000;
  throw new Error(s.lastError);
  }
}

export async function ensureBridge(): Promise<number> {
  const s = state();
  if (s.port && s.proc) return s.port;
  if (!s.starting) {
    s.starting = start().finally(() => {
      s.starting = null;
    });
  }
  await s.starting;
  return s.port;
}

async function call<T>(pathname: string, init?: { method?: string; body?: unknown; timeoutMs?: number }): Promise<T> {
  const s = state();
  const port = await ensureBridge();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? 8000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
      method: init?.method ?? "GET",
      headers: { "x-bridge-token": s.token, "Content-Type": "application/json" },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export interface BridgeStatus {
  connected: boolean;
  user: string | null;
  name: string | null;
  lastError: string | null;
  hasQr: boolean;
  pending: number;
  port: number;
}

export async function bridgeStatus(): Promise<BridgeStatus | { connected: false; error: string }> {
  try {
    const st = await call<Omit<BridgeStatus, "port">>("/status", { timeoutMs: 5000 });
    return { ...st, port: state().port };
  } catch (e) {
    return { connected: false, error: e instanceof Error ? e.message : "puente no disponible" };
  }
}

export async function bridgeQr(): Promise<{ qr: string | null; png: string | null }> {
  return call<{ qr: string | null; png: string | null }>("/qr", { timeoutMs: 5000 });
}

export async function bridgeSend(
 to: string,
 text: string,
 media?: { base64: string; mime?: string }
): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
 try {
 const body = media?.base64 ? { to, text, imageBase64: media.base64, mime: media.mime || "image/png" } : { to, text };
 await call("/send", { method: "POST", body, timeoutMs: 15_000 });
 return { ok: true };
 } catch (e) {
    return { ok: false, skipped: true, error: e instanceof Error ? e.message : "no se pudo enviar" };
  }
}

export async function bridgeUnlink(): Promise<{ ok: boolean; error?: string }> {
  try {
    await call("/unlink", { method: "POST", body: {}, timeoutMs: 10_000 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "no se pudo desvincular" };
  }
}

export async function bridgeIncoming(since: number): Promise<{ messages: Array<{ cursor: number; from: string; jid: string; pushName: string; text: string; at: string }>; cursor: number }> {
  try {
    return await call("/incoming?since=" + since, { timeoutMs: 4000 });
  } catch {
    return { messages: [], cursor: since };
  }
}

export function bridgePort(): number {
  return state().port;
}
