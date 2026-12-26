# Reporte de QA y estado de la estabilización

Fecha: 2026-12-26. Repositorio de trabajo: `helios-pos` (copia de
`pos-system@main e9f7934`, versión declarada 0.9.74). El repositorio original
no fue modificado.

## Resumen ejecutivo

Todas las tarjetas del tablero con dependencias resueltas están implementadas,
probadas y en `main` local con rama y commit propios. Complementos añadidos
durante la ejecución: actualización de dependencias críticas (`next` 16.5.3,
`next-auth` 5.0.0-beta.32) y PRICE-01 implementado junto a POS-01.

Verificación global: **32 archivos de prueba, 215 pruebas Vitest en verde** +
**3 pruebas E2E de Playwright** contra el build standalone (login real,
cabeceras CSP, fail-closed de sync), `npm run lint` 0 errores (avisos del
compilador de React), `tsc --noEmit` limpio, `next build` OK,
`check-schema-drift.sh` OK.

## Tarjetas

| Tarjeta | Estado | Evidencia / pruebas |
|---|---|---|
| BOOT-01 | Hecho | `vitest.config.mts`, scripts `test`, `test:watch`, `typecheck`; `tests/helpers/*`; `docs/BASELINE.md`. |
| TEST-SALES-01 | Hecho | `tests/characterization/sales/sales.test.ts` (11 pruebas; los defectos P0 se convirtieron en regresiones al corregirse). |
| TEST-STOCK-01 | Hecho | `tests/characterization/stock/stock.test.ts` (8). |
| TEST-SYNC-01 | Hecho | `tests/characterization/sync/sync.test.ts` (8). |
| ADR-01 | Hecho | `docs/adr/0001-sync-consistency.md`, `0002-stock-ledger.md`, `docs/DECISIONES.md` (D-01…D-12, DEC-01…DEC-16). |
| DB-01 | Hecho | Migración `20261226000000_sync_event_identity`; `tests/migrations/sync-identity.test.ts` (base legacy → migración → datos conservados, event_id único, reejecución idempotente). |
| SYNC-01 | Hecho | Evento con `eventId`, `syncVersion` monotónico, ACK por evento, mapa de IDs, relay por `event_id` y retención por antigüedad, fail-closed; `tests/contract/sync-protocol.test.ts` (9), `tests/contract/relay.test.ts` (5), `tests/contract/sales-sync.test.ts` (5). |
| POS-01 | Hecho | Venta atómica con outbox, libro de stock, caja en la tx, idempotencia de checkout (`idempotencyKey`); pruebas de venta y sync de 2 equipos. |
| PRICE-01 | Hecho | Precio de catálogo, override solo ADMIN con motivo auditado, descuentos con tope, cambio recalculado, redondeo en centavos; `tests/contract/money.test.ts` (6). |
| AUTH-01 | Hecho | `src/lib/login-throttle.ts`, sesión 8 h, contraseña ≥ 8; `tests/security/auth/auth.test.ts` (8). |
| WEBSEC-01 | Hecho | CSP y cabeceras en `next.config.ts`; `tests/security/headers/headers.test.ts` (2). |
| ELECTRON-01 | Hecho | Sandbox, navegación, IPC saneado, DevTools empaquetado; `tests/electron/security.test.ts` (6). Fuses pendientes (DEC-11). |
| BACKUP-01 | Hecho | Formato v2, AES-256-GCM, checksum, preview, respaldo previo; `tests/contract/backup.test.ts` (5). |
| CI-01 | Hecho | `ci.yml` con lint/typecheck/test/drift/build/audit crítico; `release.yml` como borrador con gates y SHA256SUMS; `dependabot.yml`. |
| INSTALL-01 | Parcial (sin VM Windows) | Revisión estática de `install.ps1`/`install.bat`; `Show-Banner` existe y no se reproduce la issue #4. Falta prueba en VM limpia. Documentado en `docs/INSTALL-WINDOWS.md`. |
| E2E-01 | Hecho (humo) | `playwright.config.ts`, `scripts/e2e-prepare.mjs`, `tests/e2e/smoke.spec.ts` (3): login con NextAuth real contra standalone, CSP activa y sync 401 sin secreto. Job `e2e` en CI. Pendiente ampliar a venta/cobro/corte/backup y dos equipos LAN/relay. |
| DOCS-01 | Hecho | `README.md`, `docs/BACKUP.md`, `docs/INSTALL-WINDOWS.md`, `docs/SECURITY-AUDIT.md`, `docs/RELEASE.md`, este reporte; `PLAN.md`/`AGENTS.md` nuevos y `docs/HERMES-KANBAN.md`. |
| POLISH-01 | Hecho | D-01 actualizada: venta sin stock rechazada (400), sin inventario negativo; migración `20261227000000_nonnegative_stock` normaliza negativos a 0 con ajuste en el libro (`tests/migrations/nonnegative-stock.test.ts`); receptor de sync recorta a 0 y alerta; POS redondea impuesto según `roundAmount` (`src/lib/tax-math.ts`, `tests/contract/tax-rounding.test.ts`); botones menos redondeados (tokens `--radius-*`, `Button`, pill-tabs, POS); colores hardcodeados centralizados en `src/lib/palette.ts`. |
| RELEASE-01 | Pendiente de aprobación humana | `docs/RELEASE.md` listo; sin tag, versión, firma ni publicación. |

## Defectos corregidos (trazabilidad)

| ID | Corrección |
|---|---|
| P0-SYNC-01 | Agregado `sale` v2 con venta, líneas, stock, lotes, caja, alertas; receptor atómico. |
| P0-SYNC-02 | `syncVersion` único (max+1) en `logChange`/`logChangesBulk`; relay sin índice (device, version). |
| P0-SYNC-03 | LWW solo en metadatos; `product` UPDATE excluye `stock`; entidades críticas sin LWW. |
| P0-SYNC-04 | `sync_entity_map`; ventas entrantes con id local nuevo; referencias mapeadas. |
| P0-SYNC-05 | `isSyncAuthorized` fail-closed + comparación en tiempo constante. |
| P0-SALE-01 | Precio de catálogo; override ADMIN con motivo y rango. |
| P0-SALE-02 | Outbox dentro de la transacción de venta. |
| P0-DB-01 | Migración aditiva probada en base legacy; drift OK. |
| P0-REC-01 | Preview + checksum + respaldo previo automático + `RESTAURAR`. |
| P1-STOCK-01 | Política D-01 conservada (venta con stock negativo + alerta), documentada. |
| P1-FEFO-01 | Lotes caducados excluidos del consumo (D-04). |
| P1-STOCK-02 | Venta, devolución, ajuste y recepción escriben `StockMovement`; caché derivada. |
| P1-SYNC-06 | Handlers `productbatch`, `stockmovement`; `cashentry`/`refund`/`stockalert` idempotentes. |
| P1-SYNC-07 | ACK por `eventId`; nunca se marcan filas locales por id remoto. |
| P1-MONEY-01 | `src/lib/money.ts`: aritmética en centavos, una conversión; pruebas de propiedad. |
| P1-CASH-01 | Caja viaja en el agregado; `CashEntry` solo si `affectsCash` (D-07). |
| P1-BACKUP-01/02 | Cifrado, checksum, snapshot transaccional, sin sesiones/tokens, copia nube verificada. |
| P1-AUTH-01 | Throttle persistente, auditoría, `maxAge`, política de contraseña. |
| P1-WEBSEC-01 | CSP/cabeceras; orígenes personales retirados. |
| P1-ELECTRON-01 | Sandbox, navegación, IPC, DevTools. |
| P1-RELEASE-01 | Workflow con gates y borrador; firma pendiente. |
| P1-RELEASE-02 | `whatsapp-bridge` existe; paso de release conservado y verificado en repo. |
| P1-CI-01 | CI con lint/typecheck/test/drift/build/audit crítico; release sin `NEXT_DISABLE_TYPE_CHECK`. |
| P1-API-01 | `server.js` raíz intacto (legacy, fuera de runtime). |

## Pendientes y decisiones abiertas

1. **E2E-01 (ampliación)**: añadir a Playwright venta completa con cobro, corte
   de caja, backup/restore y dos instancias con LAN/relay.
2. **INSTALL-01**: VM Windows 10/11 limpia; verificar issue #4 y cerrarla.
3. **Firma Authenticode** (G-RELEASE) y **fuses** de Electron (DEC-11).
4. **Dependencias altas**: `xlsx` (sin fix; evaluar `exceljs`), `nodemailer` 11
   (cambio mayor), `@auth/core` (línea beta). Ver `docs/SECURITY-AUDIT.md`.
5. **D-01/D-02/D-07**: el propietario debería confirmar las políticas
   aplicadas (stock negativo, conflicto offline, caja solo efectivo).
6. **D-03**: migración completa a UUID (fase posterior).
7. **G-DATA**: probar restore sobre copia de BD real anonimizada y conciliación
   `sum(stock_movements) == stock` en bases históricas (reporte de conciliación).
8. **Piloto** de 2–3 negocios y métricas operativas (Fase 9).
9. **Release**: subir versión a 0.9.75, tag y publicación tras aprobación.

## Cierre de release

- **v0.9.75** publicada en `KAizuto846/pos-system` el 2026-12-26 (tag `v0.9.75`, commit `96b6698`). Assets verificados: `Helios-Setup-0.9.75.exe` (231 MB), `.blockmap`, `latest.yml`, `SHA256SUMS.txt`. CI en verde. Instalador sin firma Authenticode.
- Setup: corrección de validación de contraseña (8+) y errores visibles en el paso final.
| FEAT-01/02 | Ticket de compra (imagen/nube/nota) en la recepción de pedidos; tablas a 1/3 con filtros combinables (AND); ventanas de recibir y subir precios arrastrables/redimensionables; 227 pruebas/34 archivos, lint 0 errores, build OK; release 0.9.76. |
| FEAT-03/04/05 | Tablas y ventana POS ajustadas a la pantalla (auto-alto); dialogos centrados y acotados al viewport; botones con textos cortos; POS permite agregar sin stock con cobro bloqueado hasta tener existencias; desplegable de busqueda translucido; venta en espera sin desbordes; alta rapida de productos en pedidos (auto-agrega con coincidencia unica, inline); automatizaciones solo por ventas (sin stock minimo). 227 pruebas, build OK, release 0.9.77. |
| FIX-0978 | Dialogos centrados (Tailwind v4 usa la propiedad translate; se elimina el doble desplazamiento y se acota el alto por defecto); tablas con alto estable medido contra el scroller de la pagina (sin listener de scroll). Verificado con Playwright en 1366x768: desvio 0 px, tabla estable, POS a la medida. Release 0.9.78. |
