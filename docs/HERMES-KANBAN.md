# Tablero Kanban — Helios producción

Este backlog es autónomo. Cada tarjeta puede entregarse a un agente Hermes sin acceso a la conversación original. Antes de ejecutarla, el agente debe leer `PLAN.md` y `AGENTS.md` del checkout.

## Perfiles necesarios: 7

| Código | Perfil | Responsabilidad |
|---|---|---|
| ARCH | Arquitecto/orquestador | Contratos, ADR, dependencias, alcance, revisión técnica y puertas humanas. No implementa cambios fuera de tarjetas asignadas. |
| QA | QA / fiabilidad | Harness Vitest, pruebas de caracterización, propiedades y E2E; mantiene pruebas independientes de implementación. |
| POS | Dominio POS | Ventas, precios, descuentos, impuestos, caja, FEFO, devoluciones y stock dentro del equipo. |
| SYNC | Sistemas distribuidos | P2P, relay, outbox, IDs, cursores, ACK, idempotencia y recuperación tras desconexión. |
| DATA | Datos / persistencia | Prisma, migraciones, inicialización de BD, respaldo, restauración y compatibilidad de versiones. |
| SEC | Seguridad / Electron | Auth, API sync, CSP, IPC, hardening Electron, secretos y revisión de amenazas. |
| REL | CI/CD y distribución | Workflows, build Windows/Linux, artefactos, release checklist, manuales de operación y verificación de instalador. |

**Modelo de revisión:** el agente asignado implementa; un segundo agente de otro perfil revisa el PR. ARCH administra dependencias y escalaciones. Ningún autor se autoaprueba.

## Política de paralelismo

- `BOOT-01` debe integrarse antes de ejecutar las tres tareas `TEST-*`.
- `TEST-SALES-01`, `TEST-STOCK-01` y `TEST-SYNC-01` pueden ejecutarse en paralelo porque escriben carpetas distintas.
- `ADR-01` puede ejecutarse en paralelo con las pruebas: solo modifica `docs/adr/`.
- `DB-01` requiere ADR aprobado y autorización humana. Debe concluir antes de `SYNC-01`.
- `SYNC-01` debe concluir antes de `POS-01`, porque POS necesita el contrato de outbox/eventos aprobado.
- `PRICE-01` y `AUTH-01` modifican `src/lib/validations.ts` y `src/app/api/sales/route.ts` en momentos distintos; nunca en paralelo.
- `ELECTRON-01` toca `package.json` después de `BOOT-01`; `CI-01` solo toca workflows. No paralelizar tarjetas con archivos compartidos.
- `WEBSEC-01`, `BACKUP-01` y `ELECTRON-01` pueden ejecutarse en paralelo una vez cerrada la línea base si sus ramas no comparten archivos.
- Una tarea con dependencia bloqueada no se adelanta alterando contratos ni inventando datos.

---

## Tarjetas

### BOOT-01 — Habilitar runner de pruebas reproducible

- **Perfil:** QA
- **Estado inicial:** Ready
- **Dependencias:** ninguna
- **Contexto necesario:** `package.json` declara Vitest, pero no ofrece script `test`. CI actual no ejecuta pruebas. Mantener npm/package-lock.
- **Archivos que puede modificar:** `package.json`, `vitest.config.ts` (nuevo), configuración de test de Vitest estrictamente necesaria. No modificar `src/`, rutas API, schema ni workflows.
- **Pasos:**
  1. Registrar Node/npm y revisar si ya existen tests/config ignorados o no obvios.
  2. Configurar Vitest con alias `@` de `tsconfig`, entorno Node por defecto y setup mínimo.
  3. Añadir scripts `test` (run no-watch) y `test:watch`.
  4. Ejecutar suite existente sin reescribir tests ni lógica.
  5. Documentar limitaciones de tests que dependan de SQLite/Electron.
- **Aceptación:** `npm ci` y `npm test` funcionan; Vitest descubre tests existentes; ejecución termina con exit code correcto; no hay cambios en lógica de negocio ni migraciones.
- **Verificación:** `npm ci`; `npx prisma generate`; `npm test`; `npm run lint`.
- **Bloquear si:** la versión actual de Node no satisface el engine efectivo, el runner requiere cambiar dependencias mayores o las pruebas existentes no son compatibles sin tocar código de producto.

### TEST-SALES-01 — Caracterización de integridad de ventas

- **Perfil:** QA
- **Estado inicial:** Blocked por BOOT-01
- **Dependencias:** BOOT-01
- **Contexto necesario:** `src/app/api/sales/route.ts`, `src/lib/validations.ts`, `src/lib/pricing.ts`, `src/lib/tax-pricing.ts`. La ruta confirma venta, líneas, caja y auditoría; los precios llegan en payload.
- **Archivos que puede modificar:** `tests/characterization/sales/**` exclusivamente.
- **Pasos:**
  1. Crear fixtures sintéticos y DB temporal aislada.
  2. Caracterizar venta de una/múltiples líneas, duplicado de request, descuento, impuesto, efectivo/cambio, pago no efectivo y producto inactivo.
  3. Agregar caso negativo con precio distinto al catálogo y registrar el comportamiento actual sin corregirlo.
  4. Caracterizar fallo de proceso/evento posterior al commit si el harness permite simularlo.
  5. Separar comportamiento actual de invariantes esperados; etiquetar defectos conocidos, no esconderlos.
- **Aceptación:** tests reproducibles; no se muta DB de desarrollo; cada caso enlaza a un riesgo de `PLAN.md`; no se cambió código de producto.
- **Verificación:** `npm test -- tests/characterization/sales`; `npm test`.
- **Bloquear si:** no se puede crear DB de prueba o la ruta necesita un seam de producto no aprobado.

### TEST-STOCK-01 — Caracterización de stock, lotes y FEFO

- **Perfil:** QA
- **Estado inicial:** Blocked por BOOT-01
- **Dependencias:** BOOT-01
- **Contexto necesario:** `src/lib/stock.ts`, `src/lib/stock-movements.ts`, `src/app/api/sales/route.ts`, modelos `Product`, `ProductBatch`, `StockMovement`.
- **Archivos que puede modificar:** `tests/characterization/stock/**` exclusivamente.
- **Pasos:**
  1. Preparar DB aislada con productos, lotes fechados y stock libre.
  2. Probar orden FEFO, igualdad de fechas, lotes sin caducidad, caducidad pasada y consumo parcial.
  3. Probar dos ventas concurrentes contra stock final 1.
  4. Probar stock insuficiente/negativo, apertura de caja a piezas y devolución si el endpoint lo permite.
  5. Comparar `Product.stock`, suma de lotes y `StockMovement`.
- **Aceptación:** cada discrepancia queda reproducida; tests no alteran fuentes; no se asume política de caducidad/stock negativo sin decisión D-01/D-04.
- **Verificación:** `npm test -- tests/characterization/stock`; `npm test`.
- **Bloquear si:** para probar debe ejecutar migraciones sobre BD no desechable o no se puede aislar concurrencia.

### TEST-SYNC-01 — Caracterización P2P y relay

- **Perfil:** QA
- **Estado inicial:** Blocked por BOOT-01
- **Dependencias:** BOOT-01
- **Contexto necesario:** `src/lib/sync-engine.ts`, `src/lib/relay-sync.ts`, `src/lib/sync-request.ts`, endpoints `src/app/api/sync/**`, `relay/server.js`.
- **Archivos que puede modificar:** `tests/characterization/sync/**` exclusivamente.
- **Pasos:**
  1. Crear dos DB aisladas A/B y relay temporal.
  2. Reproducir push/pull simple y reconexión tras desconectar un peer.
  3. Reproducir lote con múltiples operaciones que compartan `syncVersion`.
  4. Reproducir dos eventos con IDs autoincrementales coincidentes.
  5. Verificar venta, stock, lotes, `CashEntry`, ACK y cursores tras sincronizar.
  6. Probar payload duplicado, cursor paginado y secreto ausente.
- **Aceptación:** pruebas de reproducción y reporte con estado actual de cada modelo; no se cambió motor ni relay.
- **Verificación:** `npm test -- tests/characterization/sync`; `npm test`.
- **Bloquear si:** no hay forma aislada de arrancar más de una instancia o el test requiere un secreto real.

### ADR-01 — Diseñar contrato de consistencia distribuida

- **Perfil:** ARCH (revisión por SYNC + POS + DATA)
- **Estado inicial:** Ready
- **Dependencias:** puede iniciar junto con TEST-*
- **Contexto necesario:** riesgos P0-SYNC-01 a P0-SYNC-07 de `PLAN.md`; no proponer LWW para operaciones.
- **Archivos que puede modificar:** `docs/adr/0001-sync-consistency.md` nuevo y `docs/adr/0002-stock-ledger.md` nuevo. No modificar código/schema.
- **Pasos:**
  1. Evaluar IDs globales, eventId, cursor compuesto, outbox, ACK y paginación.
  2. Definir el agregado de venta y la propagación atómica de stock/lotes/caja/devoluciones.
  3. Definir comportamiento al vender offline en dos equipos simultáneos.
  4. Comparar migración desde IDs enteros actuales y fallback/rollback.
  5. Presentar decisiones D-01 a D-11 al propietario; registrar explícitamente qué falta aprobar.
- **Aceptación:** ADR con diagramas de flujo, invariantes, payload de ejemplo, escenarios de fallo, compatibilidad y rollback; el ADR no se marca Approved sin aprobación humana.
- **Verificación:** revisión documental por perfiles SYNC, POS y DATA; comprobar que cada riesgo P0 tiene mitigación trazable.
- **Bloquear si:** no hay política de conflicto o no existe aceptación de compatibilidad/migración.

### DB-01 — Preparar migración compatible de identidad/outbox

- **Perfil:** DATA
- **Estado inicial:** Blocked por ADR-01 y aprobación humana
- **Dependencias:** ADR-01 aprobado; TEST-SYNC-01 integrado; autorización humana al diff exacto
- **Contexto necesario:** `prisma/schema.prisma`, migraciones históricas, `electron/init-db.js`, `scripts/check-schema-drift.sh`. No migrar directamente una DB cliente.
- **Archivos que puede modificar:** `prisma/schema.prisma`, `prisma/migrations/**`, `electron/init-db.js`, `scripts/check-schema-drift.sh`, `tests/migrations/**`.
- **Pasos:**
  1. Inventariar migraciones completas y versiones de DB soportadas.
  2. Generar matriz de migración: DB nueva y cada snapshot histórica aprobada.
  3. Preparar migración solo para los IDs/eventos/campos aprobados en ADR.
  4. Hacer backup de cada fixture, ejecutar migración sobre copias y validar conteos/relaciones/índices.
  5. Probar reejecución y fallo a mitad de migración; no aplicar a clientes.
- **Aceptación:** migración idempotente y compatible en toda la matriz; ningún DROP inesperado; schema y migraciones sin drift; reporte de rollback.
- **Verificación:** `npx prisma generate`; `bash scripts/check-schema-drift.sh`; `npm test -- tests/migrations`; comparación SQL/conteos previa y posterior.
- **Bloquear si:** aparece DROP/rename no aprobado, falta una BD histórica, el runner no puede reproducir exactamente la transición o no hay aprobación humana escrita.

### SYNC-01 — Corregir protocolo LAN/relay, ACK y outbox receiver

- **Perfil:** SYNC
- **Estado inicial:** Blocked por DB-01 y ADR-01
- **Dependencias:** DB-01 aprobada e integrada; TEST-SYNC-01; ADR-01 aprobado
- **Contexto necesario:** `src/lib/sync-engine.ts`, `src/lib/relay-sync.ts`, endpoints sync, `relay/server.js`, `src/lib/sync-utils.ts`. Nunca usar LWW para ledger, venta o caja.
- **Archivos que puede modificar:** `src/lib/sync-engine.ts`, `src/lib/relay-sync.ts`, `src/lib/sync-utils.ts`, `src/lib/sync-request.ts`, `src/app/api/sync/**`, `relay/server.js`. No modificar `schema.prisma` ni `src/app/api/sales/route.ts`.
- **Pasos:**
  1. Aplicar el contrato de evento aprobado.
  2. Sustituir deduplicación `(device_id, sync_version)` por identidad de evento, según ADR.
  3. Corregir cursor paginado y ACK; avanzar solo por eventos confirmados.
  4. Implementar fail-closed si falta `SYNC_SECRET`; validar payload/tamaño/operación/tipo de entidad.
  5. Implementar receptor atómico/idempotente de agregados definidos en ADR.
  6. Reportar errores parciales sin marcar esos eventos como completados.
  7. Ejecutar pruebas LAN y relay con interrupciones/reintentos.
- **Aceptación:** ningún cambio se omite por compartir timestamp; eventos repetidos no se aplican dos veces; no se marca un ID remoto contra una fila local diferente; secretos ausentes/incorrectos reciben 401; cursores solo avanzan con ACK válido.
- **Verificación:** `npm test -- tests/characterization/sync`; `npm test`; smoke test de endpoints con secreto válido, inválido y ausente; relay temporal.
- **Bloquear si:** se necesita modificar schema, contrato o política no aprobada; no modificar las pruebas para ocultar fallos.

### POS-01 — Hacer transaccional venta, stock y outbox local

- **Perfil:** POS
- **Estado inicial:** Blocked por SYNC-01, DB-01 y decisiones D-01/D-02/D-04
- **Dependencias:** SYNC-01; TEST-SALES-01; TEST-STOCK-01; ADR-01; DB-01
- **Contexto necesario:** `src/app/api/sales/route.ts`, `src/lib/stock.ts`, `src/lib/stock-movements.ts`, modelos de venta/lote/movimiento y contrato SYNC aprobado.
- **Archivos que puede modificar:** `src/app/api/sales/route.ts`, `src/lib/stock.ts`, `src/lib/stock-movements.ts`. No modificar `sync-engine.ts`, schema ni migrations.
- **Pasos:**
  1. Inventariar todos los escritores de `Product.stock`, `ProductBatch.quantity` y `StockMovement` antes de cambiar.
  2. Alinear venta con el escritor único de stock aprobado.
  3. Persistir venta, líneas, lotes/movimientos, `CashEntry` y outbox dentro de la misma transacción o patrón durable aprobado.
  4. Hacer el checkout idempotente ante doble click/reintento.
  5. Preservar snapshots históricos y auditoría.
  6. Ejecutar tests de concurrencia, error transaccional y crash/reintento.
- **Aceptación:** toda venta confirmada tiene todos sus registros de dominio y outbox; una venta abortada no deja stock/caja parcial; no hay escrituras paralelas al ledger; idempotencia demostrada.
- **Verificación:** `npm test -- tests/characterization/sales`; `npm test -- tests/characterization/stock`; `npm test`; `npm run lint`.
- **Bloquear si:** se encuentra un escritor de stock no inventariado, hay una discrepancia de política o la tarea exige archivos fuera de la tarjeta.

### PRICE-01 — Autoridad de precio, impuestos, efectivo y redondeo

- **Perfil:** POS
- **Estado inicial:** Blocked por POS-01 y decisiones D-05 a D-08
- **Dependencias:** POS-01; ADR aprobado; TEST-SALES-01
- **Contexto necesario:** `src/app/api/sales/route.ts`, `src/lib/validations.ts`, `src/lib/pricing.ts`, `src/lib/tax-rule.ts`, `src/lib/tax-pricing.ts`.
- **Archivos que puede modificar:** `src/app/api/sales/route.ts`, `src/lib/validations.ts`, `src/lib/pricing.ts`, `src/lib/tax-rule.ts`, `src/lib/tax-pricing.ts`. No modificar `auth.ts`.
- **Pasos:**
  1. Derivar precio base del catálogo en servidor; implementar override solo según política aprobada.
  2. Calcular total/impuestos/descuentos en un solo motor de servidor con snapshots reproducibles.
  3. Normalizar zona horaria de tienda y ventanas que cruzan medianoche.
  4. Aplicar redondeo de dinero aprobado; no cambiar tipo de dato DB sin nueva migración aprobada.
  5. Recalcular cambio desde el monto recibido y total final, o validar explícitamente la política aprobada.
  6. Probar métodos `affectsCash`, venta con varias reglas y refunds.
- **Aceptación:** request adulterado no reduce precio sin permiso; ticket/venta/impuesto/caja/corte coinciden al centavo; reglas horarias reproducibles; audit trail para override.
- **Verificación:** `npm test -- tests/characterization/sales`; `npm test`; `npm run lint`.
- **Bloquear si:** D-05/D-06/D-07/D-08 no están aprobadas o aparece necesidad de migración de dinero no aprobada.

### AUTH-01 — Endurecer login, sesiones y contraseñas

- **Perfil:** SEC
- **Estado inicial:** Blocked por PRICE-01 (evitar solapar `validations.ts`)
- **Dependencias:** PRICE-01; definición de política de cuenta aprobada
- **Contexto necesario:** `src/lib/auth.ts`, `src/lib/validations.ts`; NextAuth versión actualmente declarada; roles y auditoría existentes.
- **Archivos que puede modificar:** `src/lib/auth.ts`, `src/lib/validations.ts`, `src/lib/login-throttle.ts` (nuevo), tests propios en `tests/security/auth/**`.
- **Pasos:**
  1. Definir límite/ventana/backoff y persistencia compatible con multi-equipo.
  2. Aplicar rate limit a login con respuestas no reveladoras y auditoría de intentos.
  3. Definir/validar expiración de sesión, invalidación de sesión al cambiar credenciales y recuperación.
  4. Aplicar política de password aprobada sin romper usuarios existentes de forma silenciosa.
  5. Pruebas de fuerza bruta, usuarios inexistentes, inactivos y resets expirados.
- **Aceptación:** intentos excedentes limitados; logs no revelan si existe usuario; sesión tiene duración explícita; compatibilidad documentada.
- **Verificación:** `npm test -- tests/security/auth`; `npm test`; `npm run lint`.
- **Bloquear si:** la política no está aprobada o la tarea requeriría migración de usuarios sin consentimiento.

### WEBSEC-01 — Cabeceras HTTP, CSP y orígenes

- **Perfil:** SEC
- **Estado inicial:** Ready tras baseline
- **Dependencias:** BOOT-01; TEST-SALES-01 y smoke test POS como referencias
- **Contexto necesario:** `next.config.ts` contiene lista de `allowedDevOrigins` específica de una máquina y no muestra headers/CSP.
- **Archivos que puede modificar:** `next.config.ts`, `src/middleware.ts` o `src/proxy.ts` solo después de comprobar el patrón soportado por Next.js 16; tests propios `tests/security/headers/**`.
- **Pasos:**
  1. Leer docs instaladas de Next.js 16 para middleware/proxy y headers.
  2. Definir cabeceras y CSP con mínimo privilegio.
  3. Separar orígenes de desarrollo de producción.
  4. Verificar cámara/lector, QR, SSE, relay, imágenes y rutas locales.
- **Aceptación:** cabeceras activas en rutas aplicables; CSP sin `unsafe-eval`/comodines innecesarios; ninguna función esencial rota; no queda hostname personal en producción.
- **Verificación:** `npm run build`; `npm run lint`; `npm test -- tests/security/headers`; smoke test navegador.
- **Bloquear si:** Next.js 16 requiere otro entrypoint o una cabecera rompe flujo de venta y no existe excepción aprobada.

### ELECTRON-01 — Hardening del shell e IPC

- **Perfil:** SEC (revisión REL)
- **Estado inicial:** Ready tras BOOT-01 y baseline
- **Dependencias:** BOOT-01; baseline de instalación Windows/Linux; autorización D-10
- **Contexto necesario:** `electron/main.js`, `electron/preload.js`, `electron/updater.js`, `package.json`. Actualmente hay `contextIsolation` y `nodeIntegration:false`, sin `sandbox:true` visible; el preload expone una API amplia.
- **Archivos que puede modificar:** `electron/main.js`, `electron/preload.js`, `electron/updater.js`, `package.json`, `tests/electron/**`.
- **Pasos:**
  1. Inspeccionar cada BrowserWindow y cada handler IPC antes de modificar.
  2. Activar sandbox y fuses compatibles con el runtime validado.
  3. Bloquear navegación fuera del origen local permitido y protocolos aprobados.
  4. Validar tipos/longitudes/allowlist de argumentos IPC en main; minimizar el preload.
  5. Limitar DevTools/diagnóstico a desarrollo o modo autorizado.
  6. Revisar updater, firma de código y manejo de error sin publicar un release.
- **Aceptación:** todas las ventanas cumplen configuración endurecida; argumentos IPC inválidos se rechazan; navegación externa solo abre shell bajo allowlist; desktop sigue arrancando y cerrando correctamente.
- **Verificación:** `npm run lint`; `npm run build`; `npm run electron:build` en Windows; smoke test de IPC y arranque.
- **Bloquear si:** el fuse/sandbox rompe módulos nativos o requiere cambiar Electron sin D-10 aprobado.

### BACKUP-01 — Backup cifrado, verificado y restauración segura

- **Perfil:** DATA
- **Estado inicial:** Ready tras baseline
- **Dependencias:** BOOT-01; decisión D-09 aprobada
- **Contexto necesario:** `src/lib/backup.ts` exporta JSON, omite `SyncLog`, copia cloud best-effort; restore reemplaza tablas en una transacción.
- **Archivos que puede modificar:** `src/lib/backup.ts`, `src/app/api/backup/route.ts`, `tests/backup/**`, documentación `docs/BACKUP.md`.
- **Pasos:**
  1. Definir snapshot consistente y contenido permitido (usuarios/sesiones/tokens/sync state).
  2. Añadir cifrado autenticado y versionado del formato conforme a D-09.
  3. Añadir checksum y verificación post-escritura/copia externa.
  4. En restauración mostrar preview y exigir backup de seguridad previo; confirmar en doble paso.
  5. Restaurar solo en DB aislada en tests y validar que puede iniciar y sincronizar.
  6. Probar pérdida de acceso a carpeta configurada y recuperación en carpeta fallback sin ocultar la falla.
- **Aceptación:** backup no se guarda en claro; cualquier corrupción/clave incorrecta se detecta; copia cloud verificada; restore no toca DB real; estado de sync tiene semántica aprobada.
- **Verificación:** `npm test -- tests/backup`; `npm test`; `npm run lint`; comparación de conteos/relaciones en DB temporal.
- **Bloquear si:** D-09 no define clave, datos incluidos o recuperación de clave; no usar secretos de producción para pruebas.

### CI-01 — Convertir CI en gate de calidad

- **Perfil:** REL
- **Estado inicial:** Ready tras BOOT-01
- **Dependencias:** BOOT-01; Node compatible documentado; no requiere tocar producto
- **Contexto necesario:** `.github/workflows/ci.yml` hoy corre install, prisma generate, drift y build; release desactiva typecheck.
- **Archivos que puede modificar:** `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml` (nuevo). No modificar `package.json`.
- **Pasos:**
  1. Añadir `npm test`, lint y typecheck explícito; conservar schema drift y build.
  2. Añadir audit/dependency review con severidad de bloqueo acordada.
  3. Verificar si `whatsapp-bridge` existe realmente; eliminar paso obsoleto o justificar su origen.
  4. Quitar `NEXT_DISABLE_TYPE_CHECK: true` del release y garantizar que las variables CI son ficticias.
  5. Evitar que workflow_dispatch cree release pública sin revisión humana; usar draft/manual gate.
- **Aceptación:** PR falla ante tests/lint/typecheck/drift/build fallidos; no hay valores secretos reales; release no se publica automáticamente sin aprobación.
- **Verificación:** ejecutar workflow en rama; `npm test`; `npm run lint`; `npm run build`; `bash scripts/check-schema-drift.sh`.
- **Bloquear si:** el runner Node no es compatible o el workflow necesita permiso de publicación sin decisión humana.

### E2E-01 — Automatizar flujos críticos de usuario y dos equipos

- **Perfil:** QA
- **Estado inicial:** Blocked por Fases 3–7
- **Dependencias:** SYNC-01, POS-01, PRICE-01, AUTH-01, BACKUP-01, WEBSEC-01
- **Contexto necesario:** suite de caracterización estable; flujo real de login, alta de producto, venta, caja, backup/restore y sync LAN.
- **Archivos que puede modificar:** `playwright.config.ts` (nuevo), `tests/e2e/**`, scripts E2E dedicados; modificar `package.json` solo en una PR coordinada/serial aprobada por BOOT-01.
- **Pasos:**
  1. Configurar datos sintéticos, aislamiento y limpieza.
  2. Automatizar login/roles, producto, venta, devolución/caja y restauración.
  3. Automatizar dos instancias con sync LAN y pérdida de red; relay como suite separada.
  4. Capturar logs y artefactos sin información personal.
  5. Enlazar suite a CI con límites de tiempo y reporte.
- **Aceptación:** los flujos críticos corren headless de forma repetible y no dependen de internet/servicios personales; evidencia de fallo disponible; CI conserva trazas seguras.
- **Verificación:** `npm run test:e2e` (script se agrega en esta tarea o en PR coordinada); ejecución local aislada y workflow CI.
- **Bloquear si:** el entorno no puede arrancar dos instancias aisladas o requiere exponer puertos/secretos de producción.

### INSTALL-01 — Revalidar instalador y resolver issue #4

- **Perfil:** REL
- **Estado inicial:** Ready tras ELECTRON-01
- **Dependencias:** ELECTRON-01; CI-01
- **Contexto necesario:** issue #4 reporta `Show-Banner` no reconocido; `install.ps1` actual declara esa función, así que probar versión vigente y no asumir el fallo sigue presente.
- **Archivos que puede modificar:** `install.ps1`, `install.bat`, scripts de empaquetado dedicados y `docs/INSTALL-WINDOWS.md`. No tocar updater ni package build config si ELECTRON-01 no terminó.
- **Pasos:**
  1. Probar instalación en VM limpia Windows 10/11 con perfil de usuario estándar y administrador.
  2. Probar modo per-user/per-machine, silencioso si aplica, cancelación y desinstalación conservando datos.
  3. Comprobar rutas con espacios, PowerShell disponible/no disponible y encoding.
  4. Corregir solo el fallo reproducido; actualizar el issue con evidencia.
- **Aceptación:** instalación, primera ejecución, actualización y desinstalación completan con logs; datos de usuario se conservan; issue actualizado/cerrado con reproducción.
- **Verificación:** smoke tests en VM Windows; `npm run electron:build`; scripts de instalación con flags aprobados.
- **Bloquear si:** el cambio elimina datos, cambia ámbito de instalación o requiere elevar privilegios sin consentimiento.

### DOCS-01 — Sincronizar documentación técnica de operación

- **Perfil:** REL (revisión ARCH)
- **Estado inicial:** Blocked por estabilización de código
- **Dependencias:** SYNC-01, POS-01, BACKUP-01, ELECTRON-01, CI-01
- **Contexto necesario:** README/PLAN/AGENTS actuales contienen estados contradictorios. Documentar comportamiento probado, no promesas.
- **Archivos que puede modificar:** `README.md`, `docs/**`, `AGENTS.md`, `PLAN.md`. No modificar código.
- **Pasos:**
  1. Reescribir instalación, primer arranque, LAN/relay, permisos/firewall, backup/restore y troubleshooting con pasos reales.
  2. Documentar versión soportada, requisitos de SO/Node, datos locales y rollback.
  3. Actualizar `AGENTS.md` conservando la regla local de Next.js 16 y lectura previa de PLAN.
  4. Asegurar que `PLAN.md` refleja estados/decisiones actuales.
- **Aceptación:** todo comando existe; capturas y ejemplos son sintéticos; no hay secretos/hosts personales; un tercero puede instalar y restaurar siguiendo la guía.
- **Verificación:** revisar comandos en entorno limpio; `npm run lint`; `npm run build`; revisión editorial externa.
- **Bloquear si:** falta evidencia de una funcionalidad o el comportamiento real aún cambia.

### RELEASE-01 — Preparar y autorizar release candidate

- **Perfil:** REL
- **Estado inicial:** Blocked hasta cerrar todas las puertas
- **Dependencias:** E2E-01, INSTALL-01, CI-01, DOCS-01; checklist de PLAN sección 10 completa
- **Contexto necesario:** no publicar automáticamente; un solo release a la vez; instalación real Windows/Linux según soporte declarado; rollback probado.
- **Archivos que puede modificar:** `docs/RELEASE.md`, changelog y metadatos de versión en `package.json` únicamente con aprobación humana. Ningún workflow/tag/release se publica sin aprobación.
- **Pasos:**
  1. Preparar reporte de QA, compatibilidad, migración, backup y seguridad.
  2. Verificar artefactos, hashes, firma (si aprobada), update metadata y rollback.
  3. Presentar versión/nota de release/impacto de DB para aprobación.
  4. Esperar aprobación humana explícita antes de tag, publicación o despliegue.
- **Aceptación:** release candidate aprobado, hashes verificados, guía de rollback y evidencia VM; sin despliegue ejecutado por la tarjeta hasta autorización posterior.
- **Verificación:** `npm test`; `npm run lint`; `npm run build`; `bash scripts/check-schema-drift.sh`; build Windows/Linux y pruebas en VM.
- **Bloquear si:** una puerta falla o falta aprobación humana.

---

## Puertas de aprobación humana obligatorias

| Gate | Se requiere antes de | Evidencia que debe presentar el agente |
|---|---|---|
| G-DB | Cualquier edición de `prisma/schema.prisma`, creación/aplicación de migraciones o cambio de identidad persistida | ADR, diff exacto, compatibilidad por versión, plan de backup/rollback y resultados en copias |
| G-DATA | Borrado, restore, limpieza de registros o cambios en retención/backup que eliminen datos | Preview de alcance, backup previo, prueba sobre copia, impacto y recuperación |
| G-SECRET | Crear/rotar/copiar/retirar secretos, llaves de cifrado o certificados | Inventario de variables sin valores, responsable, alcance y plan de rotación |
| G-RELEASE | Cambiar versión, firmar, crear tag/Release, subir binarios o publicar instalador | Checklist, hashes, firma, VM limpia, changelog, rollback y aprobación explícita |
| G-DEPLOY | Cambiar relay/infraestructura/configuración productiva | Plan de corte, backups, prueba, monitorización y rollback |
| G-BIZ | Cambiar stock negativo, caducidad, precio manual, impuestos o caja | Alternativas, impacto en operación y decisión escrita del propietario |

## Orden sugerido del tablero

1. `BOOT-01`.
2. En paralelo: `TEST-SALES-01`, `TEST-STOCK-01`, `TEST-SYNC-01`, `ADR-01`.
3. Revisar baseline y obtener aprobaciones `G-BIZ`/`G-DB`.
4. `DB-01`.
5. `SYNC-01`.
6. `POS-01`.
7. Secuencialmente: `PRICE-01` y después `AUTH-01` (ambas tocan validaciones/ruta de venta).
8. En paralelo después del baseline, con archivos independientes: `WEBSEC-01`, `BACKUP-01`, `ELECTRON-01`, `CI-01`.
9. `INSTALL-01`, `E2E-01`, `DOCS-01`.
10. `RELEASE-01` solo con todas las puertas aprobadas.

**Regla de bloqueo:** si una tarjeta falla un criterio, carece de evidencia o necesita una decisión pendiente, moverla a `BLOCKED`, documentar el motivo y no iniciar tareas dependientes.
