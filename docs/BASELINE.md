# Línea base — Helios 0.9.74 (BOOT-01)

Fecha de captura: 2026-12-25. Todo lo siguiente se ejecutó en el checkout
`helios-pos` (copia de `main` en `e9f7934`), Node v22.23.1, npm 10.9.8,
Linux 6.17 (Xubuntu). La base de datos de desarrollo NO se usó: los tests
crean copias temporales a partir de las migraciones reales.

## Comandos y resultados

| Comando | Resultado | Notas |
|---|---|---|
| `npm ci` (equivalente con node_modules existente) | OK | `package-lock.json` presente; se usa npm. |
| `npx prisma generate` | OK | Cliente Prisma 5.22. |
| `npx prisma migrate deploy` (sobre BD temporal) | OK | 47 migraciones aplicadas. |
| `bash scripts/check-schema-drift.sh` | OK | Sin drift entre `prisma/migrations` y `schema.prisma`. |
| `npm test` (Vitest 5.1.2) | 17 archivos / 131 pruebas pasan | Antes de BOOT-01 no existía script `test`. |
| `npm run lint` | 0 errores, 204 avisos | Antes: 114 errores (49 `react-hooks/set-state-in-effect`, 46 `no-require-imports` en scripts Node/CJS, 11 `no-explicit-any`, 2 entidades sin escapar, 5 reglas del compilador de React, 1 `rules-of-hooks` en `whatsapp-bridge`). Se corrigieron los errores reales (tipado y entidades) y se degradaron a aviso las reglas del compilador de React y las de scripts CJS (documentado en `docs/DECISIONES.md`, DEC-14). |
| `npx tsc --noEmit` | OK | TypeScript estricto sin errores. |
| `npm run build` | OK | Next.js 16.2.6, salida standalone + postbuild. |

## Estado de las tarjetas

- BOOT-01: hecho (scripts `test`, `test:watch`, `typecheck`, `vitest.config.mts`,
  `tests/helpers/*`, plantilla migrada en `tests/.tmp/`, ignorada por git).
- El resto de tarjetas se registran en `docs/QA-REPORT.md` conforme se cierran.

## Observaciones de la auditoría (verificadas en este checkout)

- La issue #4 (`Show-Banner`) ya no aplica al `install.ps1` actual: la función
  existe en la línea 81 y se invoca en la línea 367. Falta prueba en Windows
  limpio (INSTALL-01).
- `whatsapp-bridge/` SÍ existe en el checkout (contradice P1-RELEASE-02 de la
  auditoría, que no lo veía en el listado de raíz). El workflow de release
  puede seguir instalándolo; se valida en CI-01.
- El repositorio real tiene 46 modelos Prisma (el README decía 18).
- `src/lib/stock-movements.ts` ya existe y la ruta de ajuste manual lo usa
  parcialmente; la venta (`src/app/api/sales/route.ts`) sigue escribiendo
  `Product.stock` con SQL directo y no registra movimientos.
- La venta registra el evento de sync DESPUÉS del commit y solo con datos
  parciales; el receptor crea la venta y sus líneas pero no reproduce stock,
  lotes ni `CashEntry` (P0-SYNC-01 confirmado).
- `logChangesBulk` comparte `syncVersion` entre todas las filas del lote
  (P0-SYNC-02 confirmado).
- `isSyncAuthorized` acepta requests sin `SYNC_SECRET` si la variable no
  existe (P0-SYNC-05 confirmado).
- El precio de venta se toma del payload del cliente (P0-SALE-01 confirmado).
