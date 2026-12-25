// Helios - Relay de sincronizacion central
// Buzon durable de eventos: los dispositivos hacen push/pull de su cola
// cuando no estan en la misma red local (ADR-0001 §2.8).
//
// Endpoints:
// GET /health -> { ok, time, storedChanges } (para el boton "Probar conexion")
// POST /api/sync/pull -> { deviceId, since, limit } => cambios de OTROS devices
// POST /api/sync/push -> { deviceId, changes } => almacena eventos
//
// Seguridad: header "x-sync-secret" obligatorio (mismo valor en todos los
// dispositivos y en el relay). Ejecutar detras de Caddy/nginx con TLS.

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const Database = require('better-sqlite3');

const PORT = parseInt(process.env.PORT || '8080', 10);
const SYNC_SECRET = process.env.SYNC_SECRET || '';
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'relay.db');
const LOG_PATH = process.env.LOG_PATH || path.join(__dirname, 'relay.log');
const RETENTION_DAYS = Math.max(1, parseInt(process.env.RELAY_RETENTION_DAYS || '30', 10) || 30);
const MAX_CHANGES_PER_PUSH = 500;
const MAX_PULL_LIMIT = 500;
const MAX_DATA_BYTES = 2 * 1024 * 1024;

if (!SYNC_SECRET) {
  console.error('[relay] ERROR: variable de entorno SYNC_SECRET requerida (misma que en los dispositivos).');
  process.exit(1);
}

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try { fs.appendFileSync(LOG_PATH, line + '\n'); } catch (e) {}
}

// ─── DB ──────────────────────────────────────────────────────
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS sync_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    data TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    sync_version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS device_cursors (
    device_id TEXT PRIMARY KEY,
    last_version INTEGER NOT NULL DEFAULT 0
  );
`);

// Migracion aditiva del relay (ADR-0001 §2.8): event_id unico por evento y
// fuera el indice unico (device_id, sync_version) que descartaba lotes con
// version compartida de clientes <= 0.9.74.
function migrateRelaySchema() {
  const cols = db.prepare('PRAGMA table_info(sync_log)').all().map((c) => c.name);
  if (!cols.includes('event_id')) {
    db.exec('ALTER TABLE sync_log ADD COLUMN event_id TEXT');
    log('[migrate] sync_log.event_id agregado');
  }
  db.exec('DROP INDEX IF EXISTS idx_sync_log_device_version');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_log_event_id ON sync_log(event_id) WHERE event_id IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sync_log_order ON sync_log(sync_version, id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sync_log_device ON sync_log(device_id, sync_version)');
}
migrateRelaySchema();

// Limpieza: por ANTIGUEDAD, no por cursors de dispositivos (un equipo apagado
// semanas no provoca el borrado de eventos que aun no recibio).
function cleanupOldChanges() {
  try {
    const res = db.prepare(
      `DELETE FROM sync_log WHERE julianday(timestamp) < julianday('now', ?)`
    ).run(`-${RETENTION_DAYS} days`);
    if (res.changes > 0) log(`[cleanup] Eliminados ${res.changes} eventos con mas de ${RETENTION_DAYS} dias`);
  } catch (e) {
    log('[cleanup] Error: ' + e.message);
  }
}

setInterval(cleanupOldChanges, 60 * 60 * 1000); // Cada hora

// ─── Auth ────────────────────────────────────────────────────
function secretsEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function checkSecret(req, res, next) {
  const secret = req.headers['x-sync-secret'];
  if (!secret || !secretsEqual(secret, SYNC_SECRET)) {
    return res.status(401).json({ error: 'No autorizado: x-sync-secret invalido' });
  }
  next();
}

function legacyEventKey(deviceId, c) {
  return `legacy:${deviceId}:${Number(c.syncVersion) || 0}:${String(c.entity)}:${Number(c.entityId) || 0}:${String(c.operation || 'UPDATE')}`;
}

// ─── App ─────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '10mb' }));

app.get('/health', (req, res) => {
  const stats = db.prepare('SELECT COUNT(*) AS total FROM sync_log').get();
  res.json({ ok: true, time: new Date().toISOString(), storedChanges: stats.total });
});

app.post('/api/sync/pull', checkSecret, (req, res) => {
  try {
    const { deviceId, since = 0 } = req.body || {};
    if (!deviceId) return res.status(400).json({ error: 'deviceId requerido' });
    const limit = Math.min(MAX_PULL_LIMIT, Math.max(1, parseInt(req.body?.limit, 10) || MAX_PULL_LIMIT));
    const sinceNum = Math.max(0, Number(since) || 0);

    const changes = db.prepare(
      `SELECT id, device_id AS deviceId, operation, entity, entity_id AS entityId,
              data, timestamp, sync_version AS syncVersion, event_id AS eventId
       FROM sync_log
       WHERE device_id != ? AND sync_version > ?
       ORDER BY sync_version ASC, id ASC
       LIMIT ?`
    ).all(String(deviceId), sinceNum, limit);

    // Cursor observado (solo monitoreo; la limpieza es por antiguedad).
    const maxVersion = changes.length > 0
      ? Math.max(...changes.map((c) => Number(c.syncVersion) || 0))
      : sinceNum;
    db.prepare(
      `INSERT INTO device_cursors (device_id, last_version) VALUES (?, ?)
       ON CONFLICT(device_id) DO UPDATE SET last_version = MAX(last_version, excluded.last_version)`
    ).run(String(deviceId), maxVersion);

    res.json({ deviceId: 'relay', changes, hasMore: changes.length === limit });
  } catch (e) {
    log('[pull] Error: ' + e.message);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/sync/push', checkSecret, (req, res) => {
  try {
    const { deviceId, changes } = req.body || {};
    if (!deviceId) return res.status(400).json({ error: 'deviceId requerido' });
    if (!Array.isArray(changes)) return res.status(400).json({ error: 'changes debe ser un arreglo' });
    if (changes.length > MAX_CHANGES_PER_PUSH) return res.status(400).json({ error: `Maximo ${MAX_CHANGES_PER_PUSH} cambios por push` });

    const insertNew = db.prepare(
      `INSERT OR IGNORE INTO sync_log (device_id, operation, entity, entity_id, data, timestamp, sync_version, event_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const findLegacy = db.prepare(
      `SELECT id FROM sync_log WHERE device_id = ? AND sync_version = ? AND entity = ? AND entity_id = ? AND operation = ? LIMIT 1`
    );
    const insertLegacy = db.prepare(
      `INSERT INTO sync_log (device_id, operation, entity, entity_id, data, timestamp, sync_version, event_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
    );

    let inserted = 0;
    const acceptedEventIds = [];
    const tx = db.transaction((list) => {
      for (const c of list) {
        if (!c || typeof c !== 'object') continue;
        const entity = String(c.entity || '');
        const operation = ['CREATE', 'UPDATE', 'DELETE'].includes(String(c.operation)) ? String(c.operation) : 'UPDATE';
        const entityId = Number(c.entityId);
        const syncVersion = Number(c.syncVersion);
        const data = typeof c.data === 'string' ? c.data : JSON.stringify(c.data ?? {});
        if (!entity || !Number.isFinite(entityId) || !Number.isFinite(syncVersion)) continue;
        if (Buffer.byteLength(data) > MAX_DATA_BYTES) {
          throw new Error(`data demasiado grande para ${entity}#${entityId}`);
        }
        const ts = c.timestamp ? new Date(c.timestamp) : new Date();
        const tsIso = Number.isNaN(ts.getTime()) ? new Date().toISOString() : ts.toISOString();
        const eventId = c.eventId && typeof c.eventId === 'string' && c.eventId.length <= 120 ? c.eventId : null;
        const key = eventId || legacyEventKey(deviceId, { ...c, operation, entity, entityId, syncVersion });

        if (eventId) {
          const r = insertNew.run(String(deviceId), operation, entity, entityId, data, tsIso, syncVersion, eventId);
          if (r.changes > 0) inserted++;
          acceptedEventIds.push(key);
        } else {
          const exists = findLegacy.get(String(deviceId), syncVersion, entity, entityId, operation);
          if (!exists) {
            insertLegacy.run(String(deviceId), operation, entity, entityId, data, tsIso, syncVersion);
            inserted++;
          }
          acceptedEventIds.push(key);
        }
      }
    });
    tx(changes);

    log(`[push] ${deviceId} -> ${inserted} nuevos (${changes.length} recibidos)`);
    res.json({ ok: true, inserted, acceptedEventIds });
  } catch (e) {
    log('[push] Error: ' + e.message);
    res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  log(`[relay] Escuchando en :${PORT} (DB: ${DB_PATH}, retencion ${RETENTION_DAYS} dias)`);
});
