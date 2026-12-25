# ADR-0001 — Contrato de consistencia distribuida para Helios

- **Estado:** Aceptado para implementación (2026-12-25). Decisiones de negocio
  tomadas por el propietario en `docs/DECISIONES.md`; las que siguen pendientes
  de confirmación explícita están marcadas como tales.
- **Perfil autor:** ARCH (revisión SYNC + POS + DATA).
- **Alcanceado por:** `PLAN.md` §4 (modelo objetivo), riesgos P0-SYNC-01 a
  P0-SYNC-05, P1-SYNC-06, P1-SYNC-07, P0-SALE-02.
- **No cambia:** la arquitectura local-first (una SQLite por equipo, LAN P2P +
  relay opcional) ni los IDs enteros autocontables del esquema (ver §5).

## 1. Contexto

La auditoría verificó estos hechos en la versión 0.9.74:

1. Una venta local descuenta `Product.stock`, consume lotes y crea `CashEntry`,
   pero el evento de sync es un `sale` parcial escrito **después del commit**
   y sin esperar el resultado (`void logChange`). El receptor crea la venta y
   sus líneas; **no** reproduce stock, lotes ni caja (P0-SYNC-01, P0-SALE-02).
2. `logChangesBulk` asigna el mismo `syncVersion = Date.now()` a todas las
   filas; el relay tiene índice único `(device_id, sync_version)` e
   `INSERT OR IGNORE`, y el cliente avanza el cursor al máximo version del
   lote aunque el relay haya descartado filas (P0-SYNC-02).
3. `applyChanges` resuelve conflictos por LWW de timestamp y hace `upsert` de
   `Product` incluyendo `stock` (P0-SYNC-03).
4. El receptor busca entidades por el `id` numérico remoto y marca como
   `synced` filas locales cuyo `id` coincide con el `id` del evento remoto
   (P0-SYNC-04, P1-SYNC-07).
5. `isSyncAuthorized()` devuelve `true` si `SYNC_SECRET` no existe
   (P0-SYNC-05).
6. No hay contrato para `productbatch` ni `stockmovement` (P1-SYNC-06).

## 2. Decisión

El sync transporta **eventos de negocio idempotentes**, no "filas copiadas".
El contrato tiene cinco piezas: identidad de evento, versión monotónica por
dispositivo, receptor idempotente con mapa de IDs, ACK por evento y un
agregado atómico para ventas.

### 2.1 Sobre del evento (`SyncLog`)

Cada fila de `sync_log` es un evento con:

| Campo | Tipo | Regla |
|---|---|---|
| `id` | Int autoincrement | Identidad **local** de la fila; nunca se usa como identidad remota. |
| `event_id` | TEXT (UUID v4) único | Identidad **global** del evento. Generada en origen. Nula solo en filas históricas/legacy (clave derivada, §2.7). |
| `device_id` | TEXT | Dispositivo origen. |
| `sync_version` | BIGINT | **Único y monotónico por dispositivo**: `max(sync_version) + 1` del mismo `device_id`, asignado dentro de la transacción que crea el evento. |
| `entity`, `operation`, `entity_id` | TEXT/TEXT/Int | Tipo de agregado/entidad, op y **ID local del origen**. |
| `data` | TEXT JSON | Payload versionado (`payloadVersion` en el JSON cuando aplica). |
| `timestamp` | DateTime | Hora del origen; solo informativa/auditoría, **no** se usa para ordenar ni para LWW de operaciones. |
| `synced` (local) / estado (receptor) | Boolean | Local: el evento ya fue recogido por todos los peers conocidos. |

Reglas:

- `logChange()` / `logChangesBulk()` aceptan un `tx` opcional para escribir el
  evento **en la misma transacción de negocio**. El `eventId` puede ser
  determinista (`idempotencyKey`) para que un reintento no cree dos eventos.
- Las consultas de pull ordenan por `sync_version ASC` (no por `timestamp`) y
  filtran `sync_version > since`.
- `sync_version` deja de ser `Date.now()`; el reloj de pared no participa en
  el orden.

### 2.2 Receptor idempotente

Nueva tabla `sync_applied_events`:

| Campo | Tipo | Notas |
|---|---|---|
| `event_id` | TEXT PK | Si existe, el evento ya fue aplicado: se responde `skipped` sin re-ejecutar. |
| `device_id` | TEXT | Origen. |
| `entity`, `entity_id` | TEXT/Int | Referencia informativa. |
| `result` | TEXT | `applied` / `legacy` / `rejected:<motivo>`. |
| `applied_at` | DateTime | — |

`applyChanges()`:

1. Ignora eventos con `deviceId === myDeviceId`.
2. Si `event_id` está en `sync_applied_events` → `skipped`.
3. Aplica el evento en **una transacción** (agregado de negocio) o en un upsert
   idempotente (metadatos). Al finalizar inserta la fila en
   `sync_applied_events`.
4. Devuelve `{ applied: eventIds[], skipped: eventIds[], failed: [{eventId, error}] }`.
   Los eventos fallidos **no** se marcan como aplicados ni como synced: quedan
   visibles y reintentables.
5. Ya no se marca `sync_log` local por el `id` del evento remoto; el ACK local
   del emisor se hace por `event_id` (ruta `/api/sync/ack`).

### 2.3 Mapa de identidades (`sync_entity_map`)

El esquema conserva IDs enteros autocontables por base local. Para evitar que
dos equipos colisionen, el receptor traduce IDs del origen a IDs locales:

```
sync_entity_map(
  id INTEGER PK AUTOINCREMENT,
  entity TEXT NOT NULL,
  origin_device_id TEXT NOT NULL,
  origin_id INTEGER NOT NULL,
  local_id INTEGER NOT NULL,
  created_at DATETIME,
  UNIQUE(entity, origin_device_id, origin_id)
)
```

- `resolveLocalId(tx, entity, originDeviceId, originId)`:
  1. Si existe mapa → `local_id`.
  2. Si la entidad es un catálogo compartido (product, department, supplier,
     paymentMethod, user, customer, taxRule) y existe localmente una fila con
     ese id → se adopta ese id y se registra el mapa.
  3. Si no existe → error `missing-dependency`; el evento queda `failed` y se
     reintenta cuando llegue la dependencia (no se inventa una fila vacía).
- `recordLocalId(tx, entity, originDeviceId, originId, localId)` registra el
  mapa al crear una entidad recibida (ventas, reembolsos, movimientos, cajas).
- Un evento remoto **nunca** busca por id sin pasar por el mapa.

**Alternativa evaluada y no adoptada ahora:** migrar todas las PK a UUID
(D-03). Resuelve el problema en origen pero exige reescribir FKs, rutas y UI,
y una migración masiva de datos históricos. Se recomienda como fase posterior
con aprobación explícita; el mapa de IDs es compatible con ambos mundos y
puede coexistir con una futura migración a UUID. Ver §6 (rollback).

### 2.4 Agregado de venta (`entity: "sale"`, `operation: "CREATE"`, payload v2)

El evento se crea **dentro de la transacción de la venta** con `eventId`
determinista (`sale:<idempotencyKey>` si el cliente envía key; si no,
`crypto.randomUUID()`). El payload contiene todo lo necesario para reproducir
el hecho de negocio:

```json
{
  "payloadVersion": 2,
  "sale": { "id": 123, "total": 20, "discountTotal": 0, "taxAmount": 0,
            "taxPercentage": 0, "cashReceived": 50, "change": 30,
            "paymentMethodId": 1, "userId": 1, "customerId": null,
            "couponCode": null, "customerTier": null,
            "createdAt": "2026-12-25T15:00:00.000Z",
            "items": [ { "productId": 10, "quantity": 2, "price": 10,
                         "unitCost": 6, "productName": "Producto",
                         "productBarcode": "750...", "discountAmount": 0 } ] },
  "stockDeltas": [ { "productId": 10, "delta": -2 } ],
  "batchConsumption": [ { "productId": 10, "quantity": 2 } ],
  "cashEntry": { "id": 55, "type": "INCOME", "category": "sales",
                 "amount": 20, "paymentMethodId": 1, "userId": 1 },
  "stockAlerts": [ { "id": 3, "productId": 10, "productName": "...",
                     "quantitySold": 2, "stockBefore": 1, "stockAfter": -1,
                     "shortage": 1 } ],
  "openedPieces": [ { "boxId": 4, "pieceId": 5, "pieces": 10 } ]
}
```

Recepción (una transacción):

1. Si `eventId` ya está en `sync_applied_events` → `skipped`.
2. Resolver `sale` (mapear o crear con ID local nuevo), `userId`,
   `paymentMethodId`, `customerId` y cada `productId` con `resolveLocalId`.
3. Crear `Sale` + `SaleItem` con snapshot de nombre/código/costo.
4. Aplicar `stockDeltas` por producto: `StockMovement` con
   `idempotencyKey = "sync:<eventId>:<productId>:<n>"` y actualización de la
   caché `Product.stock` en la misma transacción (ADR-0002).
5. Consumir lotes por la cantidad total indicada en `batchConsumption`
   (`consumeBatch`, FEFO; los IDs de lote son locales y no viajan).
6. Crear `CashEntry` enlazada a la **venta local** y registrar el mapa
   `cashentry` si trae id de origen.
7. Crear `StockAlert` para faltantes, mapeando producto y venta local.
8. Insertar `sync_applied_events` y devolver `applied`.

**Doble protección contra duplicados:** `Sale.idempotencyKey` único (§2.6) en
el origen y `sync_applied_events` en el receptor. Un reintento del mismo evento
no duplica venta, stock, lote ni caja.

Los eventos legacy de venta (`payloadVersion` ausente, sin `stockDeltas`) se
aceptan con el comportamiento anterior (venta + líneas) y se registran en
`sync_applied_events.result = "legacy"` para que quede visible que ese equipo
no replicó stock/caja. Al actualizar todos los equipos, desaparecen.

### 2.5 Entidades críticas sin LWW

| Entidad | Estrategia |
|---|---|
| `sale` | Agregado idempotente §2.4. Nunca LWW. |
| `refund` | CREATE idempotente (mapeo de IDs + movimiento de stock + caja si aplica). Nunca LWW. |
| `cashentry` | CREATE idempotente con mapa de IDs. Nunca LWW. |
| `stockmovement` | CREATE idempotente por `idempotencyKey` (mapa productId). Aplica delta a la caché. Nunca LWW. |
| `productbatch` | CREATE/UPDATE idempotente por mapa/`idempotencyKey`; ajusta cantidad del lote sin tocar `Product.stock` (el stock va por movimientos). |
| `stockalert` | CREATE/UPDATE idempotente con mapa. |
| `product` | LWW **solo metadatos**: se excluye `stock` del `update`; un `CREATE` incluye stock inicial y registra un movimiento de apertura con `idempotencyKey = "sync-product:<eventId>"`. |
| Configuración/metadatos (`department`, `supplier`, `customer`, `user`, `paymentMethod`, `order`, `coupon`, etc.) | LWW por `timestamp` como hasta ahora (aceptable: no son operaciones contables). |

`applyChanges` ya no compara contra un `syncLog` local con el mismo
`entity/entityId` para entidades críticas; el orden de llegada no importa
porque la operación es idempotente.

### 2.6 Idempotencia del checkout (P0-SALE-02/POS-01)

- `Sale.idempotencyKey` TEXT NULL UNIQUE (migración aditiva).
- `saleSchema` acepta `idempotencyKey?: string` (máx. 80 chars). El POS lo
  genera una vez por intento de cobro (`crypto.randomUUID()`), lo reutiliza si
  el request se reintenta por timeout, y lo descarta tras éxito.
- Si el servidor encuentra una venta con esa key, responde la venta existente
  (200) sin crear nada ni volver a loguear el evento.
- El `eventId` del `sale` se deriva de la key: `sale:<key>`.

### 2.7 Compatibilidad con eventos legacy y ACK

- **Evento sin `eventId`** (cliente ≤ 0.9.74): clave derivada
  `legacy:<deviceId>:<syncVersion>:<entity>:<entityId>:<operation>`. Se acepta
  pero el relay lo deduplica igual que antes; el emisor nuevo no genera legacy.
- **ACK**: `POST /api/sync/push` responde
  `{ success, appliedEventIds, skippedEventIds, failed: [{eventId, error}] }`.
  `applyChanges` devuelve esas listas. El emisor avanza su cursor por peer a la
  `syncVersion` del **último evento aplicado o saltado contiguo**; si un evento
  falla, el cursor se detiene antes de él y se reintenta en el siguiente ciclo.
  Nunca se avanza por `max(syncVersion)` del lote.
- **Pull paginado**: `POST /api/sync/pull` devuelve `changes` ordenados por
  `sync_version` y `hasMore` (`count === limit`). El cliente repite páginas
  hasta `hasMore = false`, aplicando y avanzando el cursor por ACK.
- **Fail-closed**: si `SYNC_SECRET` no está definido o está vacío, todos los
  endpoints `/api/sync/*` (excepto `/api/sync/stats`, solo lectura local)
  responden 401. La comparación usa `crypto.timingSafeEqual`. `lan-sync` y
  `relay-sync` envían el header en todas sus llamadas (incluidas las locales).
  `relay/server.js` ya exige el secreto (se mantiene).
- **Secret vacío en relay**: el relay sale con error al arrancar (ya lo hace).

### 2.8 Relay

- Tabla `sync_log` del relay: columna `event_id TEXT`, índice único parcial
  `WHERE event_id IS NOT NULL`; `INSERT OR IGNORE` por `event_id` (los legacy
  usan su clave derivada). Se elimina el índice único `(device_id, sync_version)`
  para no descartar lotes legítimos con versión compartida de clientes viejos.
- Pull: `ORDER BY sync_version ASC, id ASC LIMIT 500`; devuelve `hasMore`.
- Limpieza: por **antigüedad** (`RELAY_RETENTION_DAYS`, por defecto 30) y no
  por `MIN(device_cursors)`. Un equipo apagado semanas no provoca borrado de
  eventos que aún no recibió.
- No se confía en el cursor del relay para deduplicar; la idempotencia vive en
  el receptor (`sync_applied_events`).

## 3. Invariantes verificables

1. Toda venta confirmada tiene exactamente un evento `sale` con el mismo
   `eventId` determinista que el commit local.
2. Aplicar un evento dos veces no cambia `Sale`, `SaleItem`, `Product.stock`,
   `ProductBatch.quantity`, `CashEntry` ni `StockMovement`.
3. Aplicar una venta de A en B deja `Product.stock` de B igual a antes menos
   `sum(stockDeltas)` (por producto mapeado).
4. `getMyUnsyncedChanges` devuelve eventos con `syncVersion` estrictamente
   crecientes y únicos por dispositivo.
5. Un push parcial (un evento falla) no avanza el cursor más allá del último
   evento confirmado y mantiene el fallido en el siguiente pull.
6. Sin `SYNC_SECRET`, cualquier request a `/api/sync/push|pull|ack` devuelve 401.
7. Dos equipos que crean ventas con el mismo id local no se pisan: en B la
   venta de A recibe un `local_id` propio en `sync_entity_map`.
8. Un evento `product` de A nunca modifica `Product.stock` de B.

## 4. Escenarios de fallo

| Escenario | Comportamiento |
|---|---|
| Crash entre commit de venta y log (imposible en el nuevo diseño: mismo tx) | No hay venta sin outbox; si el tx falla, no hay venta. |
| Push llega dos veces (timeout del cliente) | Receptor `skipped`; emisor reintenta y avanza. |
| Lote de 600 cambios | Se pagina; cada evento tiene versión única; nada se descarta en el relay. |
| Relay reiniciado a mitad de push | Los eventos ya insertados se deduplican por `event_id`; los faltantes se reenvían desde el cursor confirmado. |
| Equipo offline 40 días | Relay retiene por antigüedad; al volver, pull paginado desde su cursor; si el relay ya purgó eventos, queda visible como `gap` (ver §7). |
| Evento con dependencia ausente (producto aún no sincronizado) | `failed` con `missing-dependency`; no se aplica ni ACK; se reintenta. |
| Dos ventas simultáneas del último stock | Cada una registra su movimiento y su delta; el stock puede quedar negativo y se genera `StockAlert` (política D-01 vigente). |
| Relojes desfasados | Irrelevante para orden y LWW de operaciones: `sync_version` es por dispositivo. |

## 5. Migración y rollback

Migración aditiva `prisma/migrations/20261226000000_sync_event_identity`:

- `ALTER TABLE sync_log ADD COLUMN event_id TEXT;`
- `UPDATE sync_log SET event_id = lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))) WHERE event_id IS NULL;`
- `CREATE UNIQUE INDEX sync_log_event_id_key ON sync_log(event_id);`
- `CREATE TABLE sync_applied_events (...); CREATE TABLE sync_entity_map (...);`
- `ALTER TABLE sales ADD COLUMN idempotency_key TEXT; CREATE UNIQUE INDEX sales_idempotency_key_key ON sales(idempotency_key);`

Compatibilidad: todas las columnas nuevas son nulables o tienen default; los
clientes 0.9.74 siguen insertando en `sync_log` sin `event_id` (la columna
acepta NULL). `electron/init-db.js` reconcilia la migración en BD existentes
solo con ADD COLUMN/CREATE TABLE/CREATE INDEX (no destructivo).

Rollback: dejar de usar los campos nuevos (las columnas/tablas permanecen),
revertir el código al commit previo; los eventos legacy siguen funcionando.
Antes de migrar una BD real: copia de seguridad y prueba en copia (ver
`docs/BACKUP.md`). No se ejecutó sobre ninguna BD de cliente.

## 6. Alternativas descartadas

| Alternativa | Motivo |
|---|---|
| UUID como PK en todas las tablas | Correcta a largo plazo; costo de migración/UI/API alto y no aprobada aún (D-03). Se deja como fase 2. |
| Vector clocks / CRDT para todo | Sobredimensionado para el tamaño del negocio y difícil de auditar; el evento idempotente + agregado atómico cubre el caso. |
| Servidor central de IDs | Contradice local-first/offline. |
| LWW con `version` en Product/Sale | No resuelve identidad distribuida ni caja/stock; descartado por el PLAN.md. |
| Snapshot completo al reconectar | Pierde eventos intermedios o duplica; no auditable. |

## 7. Limitaciones conocidas y seguimiento

- El relay puede purgar eventos antiguos si un equipo estuvo más de
  `RELAY_RETENTION_DAYS` sin sincronizar. Se documenta y se registra un aviso
  en el estado de sync cuando el primer evento recibido tiene versión mayor
  que el cursor + 1 de forma no explicable por lotes vacíos (gap detection
  básico en `relay-sync`).
- La migración completa a UUID (D-03) queda pendiente de aprobación.
- Los eventos legacy de venta (clientes ≤ 0.9.74) no replican stock/caja; el
  receptor lo marca en `sync_applied_events.result = "legacy"`.
- `productbatch` no transporta identidad global de lote: el receptor consume
  por cantidad FEFO. Si en el futuro se requiere trazabilidad exacta por lote,
  se añade `batchId` global (UUID) al lote.
