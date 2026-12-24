// Puente de WhatsApp del Helios (DISENO-MEJORAS-13 §5.3).
// Proceso independiente con Baileys que escucha SOLO en 127.0.0.1.
//
// Variables de entorno:
//   BRIDGE_PORT     puerto (0 = aleatorio; se imprime en la primera línea "BRIDGE_PORT=...")
//   BRIDGE_TOKEN    token que debe venir en el header x-bridge-token (si está definido)
//   BRIDGE_HOST     por defecto 127.0.0.1
//   SESSION_DIR     carpeta de sesión (fuera del repo: %APPDATA%/Helios/whatsapp-session)
//
// Endpoints:
//   GET  /status    { connected, user, lastError, hasQr }
//   GET  /qr        { qr: <string> | null, png: <dataURL> | null }
//   POST /send      { to, text } → { ok, id? , error? }
//   GET  /incoming?since=<n> → { messages: [...], cursor }
//   POST /unlink    cierra sesión y borra la carpeta de sesión.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "baileys";
import QRCode from "qrcode";

const HOST = process.env.BRIDGE_HOST || "127.0.0.1";
const PORT = Number(process.env.BRIDGE_PORT || 0);
const TOKEN = process.env.BRIDGE_TOKEN || "";
const SESSION_DIR =
  process.env.SESSION_DIR || path.join(process.cwd(), ".whatsapp-session");

let sock = null;
let connected = false;
let me = null;
let lastQr = null;
let lastQrPng = null;
let lastError = "";
let reconnecting = false;
const incoming = []; // { cursor, from, pushName, text, at }
let cursor = 0;

function log(...a) {
  console.log(new Date().toISOString(), ...a);
}

function extractText(msg) {
  const m = msg?.message;
  if (!m) return "";
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ""
  );
}

async function startSocket() {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    browser: ["Helios", "Chrome", "1.0"],
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (u) => {
    if (u.connection === "open") {
      connected = true;
      me = sock.user || null;
      lastQr = null;
      lastQrPng = null;
      lastError = "";
      log("whatsapp conectado como", me?.id || "?");
    }
    if (u.connection === "close") {
      connected = false;
      const code = u.lastDisconnect?.error?.output?.statusCode;
      lastError = String(u.lastDisconnect?.error?.message || code || "desconectado");
      log("whatsapp cerrado:", code, lastError);
      if (code === DisconnectReason.loggedOut) {
        me = null;
        lastQr = null;
        return; // sesión cerrada: hace falta re-vincular
      }
      if (!reconnecting) {
        reconnecting = true;
        setTimeout(() => {
          reconnecting = false;
          startSocket().catch((e) => {
            lastError = String(e?.message || e);
            log("error reconectando:", lastError);
          });
        }, 3000);
      }
    }
    if (u.qr) {
      lastQr = u.qr;
      try {
        lastQrPng = await QRCode.toDataURL(u.qr, { margin: 1, width: 280 });
      } catch {
        lastQrPng = null;
      }
      log("nuevo QR generado");
    }
  });

  sock.ev.on("messages.upsert", (ev) => {
    if (ev.type !== "notify") return;
    for (const msg of ev.messages || []) {
      if (!msg.message || msg.key?.fromMe) continue;
      const jid = msg.key.remoteJid || "";
      if (jid.endsWith("@g.us") || jid === "status@broadcast") continue; // grupos y estados: ignorar
      const text = extractText(msg);
      if (!text) continue;
      cursor += 1;
      incoming.push({
        cursor,
        from: jid.split("@")[0],
        jid,
        pushName: msg.pushName || "",
        text: text.slice(0, 2000),
        at: new Date().toISOString(),
      });
      if (incoming.length > 200) incoming.shift();
    }
  });

  log("socket iniciado");
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function authorized(req) {
  if (!TOKEN) return true;
  return req.headers["x-bridge-token"] === TOKEN;
}

function jidFor(to) {
  const clean = String(to || "").replace(/[^\d]/g, "");
  if (!clean) return "";
  return `${clean}@s.whatsapp.net`;
}

const server = http.createServer(async (req, res) => {
  if (!authorized(req)) return sendJson(res, 401, { error: "token inválido" });
  const url = new URL(req.url, `http://${HOST}`);

  if (req.method === "GET" && url.pathname === "/status") {
    return sendJson(res, 200, {
      connected,
      user: me?.id || null,
      name: me?.name || null,
      lastError: lastError || null,
      hasQr: Boolean(lastQr),
      pending: incoming.length,
    });
  }

  if (req.method === "GET" && url.pathname === "/qr") {
    return sendJson(res, 200, { qr: lastQr, png: lastQrPng });
  }

  if (req.method === "GET" && url.pathname === "/incoming") {
    const since = Number(url.searchParams.get("since") || 0);
    return sendJson(res, 200, { messages: incoming.filter((m) => m.cursor > since), cursor });
  }

  if (req.method === "POST" && url.pathname === "/send") {
    let body = "";
    for await (const c of req) body += c;
    let data = {};
    try {
      data = JSON.parse(body || "{}");
    } catch {
      return sendJson(res, 400, { error: "JSON inválido" });
    }
    if (!connected || !sock) return sendJson(res, 503, { error: "WhatsApp no conectado" });
    const jid = jidFor(data.to);
    const text = String(data.text || "").slice(0, 4000);
    if (!jid || !text) return sendJson(res, 400, { error: "Indica destinatario y texto" });
    try {
      const imgB64 = typeof data.imageBase64 === "string" && data.imageBase64 ? data.imageBase64 : "";
 const payload = imgB64
 ? { image: Buffer.from(imgB64, "base64"), caption: text, mimetype: typeof data.mime === "string" && data.mime ? data.mime : "image/png" }
 : { text };
 const sent = await sock.sendMessage(jid, payload);
      return sendJson(res, 200, { ok: true, id: sent?.key?.id || null });
    } catch (e) {
      return sendJson(res, 500, { error: String(e?.message || e) });
    }
  }

  if (req.method === "POST" && url.pathname === "/unlink") {
    try {
      if (sock) {
        try {
          await sock.logout();
        } catch {
          /* puede no estar vinculado */
        }
        try {
          sock.end?.();
        } catch {
          /* ignorar */
        }
      }
      sock = null;
      connected = false;
      me = null;
      lastQr = null;
      lastQrPng = null;
      fs.rmSync(SESSION_DIR, { recursive: true, force: true });
      setTimeout(() => {
        startSocket().catch((e) => log("error tras desvincular:", e?.message || e));
      }, 800);
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 500, { error: String(e?.message || e) });
    }
  }

  return sendJson(res, 404, { error: "no encontrado" });
});

server.listen(PORT, HOST, () => {
  const p = server.address().port;
  // Primera línea que lee el POS para saber en qué puerto quedó.
  console.log(`BRIDGE_PORT=${p}`);
  log(`puente escuchando en http://${HOST}:${p}`);
  startSocket().catch((e) => {
    lastError = String(e?.message || e);
    log("error iniciando socket:", lastError);
  });
});
