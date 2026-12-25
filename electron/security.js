// Helpers de seguridad del proceso principal de Electron (ELECTRON-01).
// Funciones puras y probables con Vitest (tests/electron/security.test.ts).
'use strict';

const path = require('path');

/** Solo http(s) pueden abrirse en el navegador del sistema. */
function isSafeExternalUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch (e) {
    return false;
  }
}

/** peerUrl = "host:puerto" (IPv4, hostname o [IPv6]); sin esquema ni rutas. */
function isSafePeerUrl(peerUrl) {
  if (typeof peerUrl !== 'string') return false;
  const s = peerUrl.trim();
  if (s.length === 0 || s.length > 255) return false;
  return /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9][a-zA-Z0-9.-]{0,253}):\d{2,5}$/.test(s);
}

/**
 * Navegación permitida dentro de una ventana:
 * - archivos dentro de appDir (loading.html, setup.html, etc.);
 * - data:text/html (pantallas de respaldo que genera el propio main);
 * - http(s) en loopback únicamente con los puertos del servidor local.
 */
function isAllowedNavigation(url, opts) {
  const appDir = (opts && opts.appDir) || '';
  const ports = ((opts && opts.ports) || []).map(String);
  try {
    const u = new URL(String(url));
    if (u.protocol === 'file:') {
      let filePath = decodeURIComponent(u.pathname);
      const norm = filePath.replace(/^\/([A-Za-z]:)/, '$1');
      const base = path.resolve(appDir);
      const target = path.resolve(norm);
      return target === base || target.startsWith(base + path.sep);
    }
    if (u.protocol === 'data:') return String(url).startsWith('data:text/html');
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const host = u.hostname;
      const port = u.port || (u.protocol === 'https:' ? '443' : '80');
      const localHost = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
      return localHost && ports.includes(String(port));
    }
    return false;
  } catch (e) {
    return false;
  }
}

const ALLOWED_CONFIG_KEYS = new Set([
  'mode',
  'serverPort',
  'serverIP',
  'businessName',
  'deviceName',
  'ticketPrinter',
  'ticketWidth',
  'printServerUrl',
  'printToken',
  'relayUrl',
  'relaySecret',
  'theme',
  'autoStart',
  'minimizeToTray',
]);

function isAllowedConfigKey(key) {
  return typeof key === 'string' && ALLOWED_CONFIG_KEYS.has(key);
}

/** Sanea el valor de configuración; null si es inválido (no se guarda). */
function sanitizeConfigValue(key, value) {
  if (!isAllowedConfigKey(key)) return null;
  if (key === 'serverPort') {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null;
  }
  if (key === 'ticketWidth') {
    const n = Number(value);
    return Number.isFinite(n) && n >= 20 && n <= 120 ? n : null;
  }
  if (key === 'mode') {
    return value === 'server' || value === 'client' || value === 'shared' ? value : null;
  }
  if (key === 'autoStart' || key === 'minimizeToTray') return Boolean(value);
  if (typeof value === 'string') {
    const max = key === 'printToken' || key === 'relaySecret' ? 512 : 500;
    return value.slice(0, max);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return null;
}

function sanitizePrintPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const text = typeof payload.text === 'string' ? payload.text : '';
  const printerName = typeof payload.printerName === 'string' ? payload.printerName.trim().slice(0, 200) : '';
  if (!printerName) return null;
  if (text.length === 0 || text.length > 60000) return null;
  return { text, printerName };
}

function sanitizeTailscaleOpts(opts) {
  if (!opts || typeof opts !== 'object') return { authkey: '', funnel: false };
  return {
    authkey: typeof opts.authkey === 'string' ? opts.authkey.trim().slice(0, 300) : '',
    funnel: Boolean(opts.funnel),
  };
}

function sanitizeFirstRunArgs(mode, relayUrl, relaySecret, tailscaleOpts) {
  return {
    mode: mode === 'client' || mode === 'server' || mode === 'shared' ? mode : 'server',
    relayUrl: typeof relayUrl === 'string' && /^https?:\/\//i.test(relayUrl.trim()) ? relayUrl.trim().slice(0, 500) : '',
    relaySecret: typeof relaySecret === 'string' ? relaySecret.slice(0, 512) : '',
    tailscaleOpts: sanitizeTailscaleOpts(tailscaleOpts),
  };
}

module.exports = {
  isSafeExternalUrl,
  isSafePeerUrl,
  isAllowedNavigation,
  isAllowedConfigKey,
  sanitizeConfigValue,
  sanitizePrintPayload,
  sanitizeTailscaleOpts,
  sanitizeFirstRunArgs,
};
