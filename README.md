# Helios — Punto de venta local-first

Sistema de punto de venta, inventario y caja para pymes. Cada equipo conserva
su propia base SQLite y puede operar sin Internet; los equipos se sincronizan
entre sí por LAN y, opcionalmente, a través de un relay central.

Stack: Next.js 16 (App Router, salida standalone), React 19, TypeScript,
Prisma 5 + SQLite, Electron 35. UI en español, código en inglés.

## Requisitos

- Node.js 22 y npm 10 (el proyecto usa `package-lock.json`; no cambiar a
  pnpm/yarn).
- Windows 10/11 x64 o Linux (AppImage/deb) para el instalador de escritorio.

## Instalación y desarrollo

```bash
npm ci
npx prisma generate
npx prisma migrate deploy      # crea/actualiza la BD local (SQLite)
npm run dev                    # http://localhost:3000
```

Copia `.env.example` a `.env` y define como mínimo `AUTH_SECRET` y
`DATABASE_URL` (`file:./dev.db` relativo al esquema). Para escritorio:
`npm run electron:dev`.

### Variables de entorno relevantes

| Variable | Obligatoria | Uso |
|---|---|---|
| `AUTH_SECRET` | Sí | Firma de sesiones JWT. |
| `DATABASE_URL` | Sí | Ruta SQLite (`file:./dev.db`). |
| `NEXT_PUBLIC_APP_URL` | No | URL local para llamadas internas (`http://localhost:3000`). |
| `SYNC_SECRET` | Sí para sincronizar | Secreto compartido entre equipos y relay. **Si falta, la sincronización responde 401** (fail-closed). |
| `BACKUP_ENCRYPTION_KEY` | Recomendada | Si se define, los respaldos se cifran con AES-256-GCM (scrypt). Sin ella se guardan en claro **sin** sesiones/tokens. |
| `RELAY_RETENTION_DAYS` | No (relay) | Retención de eventos en el relay (30 por defecto). |

## Comandos

```bash
npm run lint          # ESLint (0 errores; avisos del compilador de React permitidos)
npm run typecheck     # tsc --noEmit
npm test              # Vitest: unitarias, caracterización, contrato y migración
npm run test:watch
npm run test:e2e      # Playwright (requiere `npm run build` previo; BD E2E aislada)
npm run build         # Next standalone + postbuild
bash scripts/check-schema-drift.sh
npm run electron:build          # Windows (requiere entorno Windows)
npm run electron:build:linux    # Linux
```

Las pruebas usan una base SQLite plantilla creada con las migraciones reales y
una copia aislada por prueba (`tests/helpers/test-db.ts`); nunca tocan
`prisma/dev.db` ni datos reales.

## Sincronización (ADR-0001)

- Cada cambio de negocio se registra como evento con `eventId` global y
  `syncVersion` único y monotónico por dispositivo.
- El receptor es idempotente (`sync_applied_events`) y traduce IDs del origen a
  IDs locales (`sync_entity_map`); nunca pisa una venta local con la misma PK.
- Las ventas viajan como agregado atómico (venta + líneas + stock + lotes +
  caja + alertas) y no usan Last-Write-Wins.
- El ACK es por evento; los eventos fallidos quedan reintentables.
- `SYNC_SECRET` es obligatorio en todos los equipos y en el relay. El relay se
  despliega detrás de un proxy con TLS (`relay/server.js`, `relay/README`).
- El protocolo nuevo corresponde a la versión de cliente 0.9.75; un equipo
  ≤ 0.9.74 sincroniza sus ventas como eventos legacy (solo venta + líneas, sin
  stock/caja) y el receptor lo marca en `sync_applied_events.result = "legacy"`.

## Respaldos y restauración (ADR-0002 / `docs/BACKUP.md`)

- Formato v2 con checksum SHA-256 y cifrado opcional AES-256-GCM.
- `preview` obligatorio, `RESTAURAR` + checksum en el segundo paso y respaldo
  de seguridad automático antes de borrar.
- El estado de sincronización (outbox y mapa de IDs) se conserva tras un
  restore.

## Instalador Windows

Ver `docs/INSTALL-WINDOWS.md`. El workflow de release (`release.yml`) crea un
**borrador** con `SHA256SUMS.txt`; publicar requiere revisión humana
(`docs/RELEASE.md`).

## Estructura

```
prisma/schema.prisma          Esquema y migraciones
src/app/(dashboard)/          POS, productos, ventas, caja, sync, admin…
src/app/api/                  Route Handlers (ventas, sync, backup…)
src/lib/sync-engine.ts        Motor de eventos idempotente (ADR-0001)
src/lib/stock-movements.ts    Libro de movimientos de stock (ADR-0002)
src/lib/backup.ts             Respaldos v2, cifrado y restore
electron/                     Proceso principal, preload, init-db, updater
relay/server.js               Relay opcional (Express + better-sqlite3)
docs/                         ADR, decisiones, operación, QA, release
tests/                        Caracterización, contrato, seguridad, migración
```

## Estado

Versión en estabilización: `0.9.74`. El estado detallado de tareas, decisiones
y pendientes está en `docs/QA-REPORT.md`, `docs/DECISIONES.md` y
`docs/HERMES-KANBAN.md`. El alcance de producción está en `PLAN.md`.

## Licencia

MIT. Ver `LICENSE`.
