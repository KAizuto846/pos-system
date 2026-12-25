# Helios — Plan de estabilización para producción

**Versión del documento:** 1.0  
**Fecha de auditoría documental:** 2026-12-25  
**Repositorio:** `https://github.com/KAizuto846/pos-system`  
**Rama observada:** `main`  
**Versión declarada:** `0.9.74` (`package.json`)  
**Objetivo:** alcanzar una versión de producción que preserve la integridad de ventas, inventario, caja y datos entre equipos; funcione de forma predecible sin Internet; pueda actualizarse y recuperarse sin pérdida de datos.

> Este documento sustituye el orden de implementación del `PLAN.md` anterior. No autoriza por sí mismo migraciones, cambios destructivos, cambios de secretos, releases ni despliegues. Esas acciones requieren aprobación humana explícita.

---

## 1. Resumen ejecutivo

**Recomendación: evolucionar el stack actual; no reescribirlo.** Mantener Next.js 16 + React 19 + Prisma + SQLite + Electron y la arquitectura local-first. El principal bloqueo para producción no es la interfaz ni la falta de módulos comerciales: es demostrar y garantizar la consistencia distribuida de ventas, stock y caja.

La prioridad debe ser:

1. Crear pruebas de caracterización de ventas, FEFO/stock y sincronización antes de refactorizar.
2. Definir formalmente el modelo de consistencia P2P y la política comercial de ventas offline.
3. Corregir la sincronización y hacer que los eventos críticos sean durables, idempotentes y completos.
4. Endurecer ventas, precios, impuestos, caja y FEFO en el servidor.
5. Proteger migraciones, respaldos y restauraciones.
6. Endurecer autenticación, API de sync, Electron y distribución.
7. Establecer CI, pruebas E2E y gates de release reproducibles en Windows y Linux.

**No declarar Helios listo para producción ni publicar una versión estable** hasta superar las puertas de salida de la sección 10.

## 2. Alcance y confianza de la auditoría

### 2.1 Archivos y superficies revisados

Se consultaron directamente desde el repositorio público:

- `package.json` y configuración de empaquetado Electron.
- `prisma/schema.prisma`.
- `src/app/api/sales/route.ts` y `src/lib/validations.ts`.
- `src/lib/stock.ts`, `src/lib/stock-movements.ts`, `src/lib/pricing.ts`, `src/lib/tax-rule.ts`, `src/lib/tax-pricing.ts`.
- `src/lib/sync-engine.ts`, `src/lib/sync-utils.ts`, `src/lib/sync-request.ts`, `src/lib/relay-sync.ts`.
- `src/app/api/sync/pull/route.ts` y `src/app/api/sync/push/route.ts`.
- `relay/server.js`.
- `electron/main.js`, `electron/preload.js`, `electron/updater.js`, `electron/init-db.js`.
- `src/lib/backup.ts` y `src/app/api/backup/route.ts`.
- `next.config.ts`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`.
- `PLAN.md`, `AGENTS.md`, `README.md`, `server.js`, `install.ps1`, `install.bat`.
- Issues abiertas de GitHub: `#4 Instalacion`.

Las conclusiones etiquetadas como **verificadas** proceden de esos archivos. Las conclusiones **inferidas** son riesgos que deben convertirse en pruebas reproducibles antes de una corrección.

### 2.2 Limitaciones explícitas

- No fue posible clonar el repositorio ni ejecutar `npm ci`, pruebas, build, instalador o migraciones desde este entorno: la conexión directa a GitHub desde el entorno de ejecución falló por resolución DNS. La revisión se hizo leyendo archivos publicados en GitHub.
- No se ejecutó el programa contra una base de datos de producción ni contra copias de bases de datos históricas.
- No se obtuvo una inspección completa de todos los archivos bajo `src/`, de todos los SQL históricos de `prisma/migrations/` ni del `package-lock.json` resuelto. Las rutas mencionadas en los hallazgos son las examinadas directamente; el primer agente debe completar el inventario con un checkout local.
- La página del repositorio muestra una sola issue abierta (#4). El issue describe un error de `Show-Banner` en `install.ps1`; el archivo actual sí declara esa función, por lo que el reporte podría estar parcialmente resuelto, pero no se considera cerrado hasta probar el instalador y actualizar/cerrar el issue.
- No se presume que los números de modelos o recuentos de pruebas del README o de documentos anteriores representen el estado real. El README declara 18 modelos, mientras el esquema visible es sustancialmente más amplio; el inventario exacto debe generarse localmente.

### 2.3 Estado verificado del repositorio

| Área | Estado observado | Fuente principal |
|---|---|---|
| Aplicación | Next.js 16.2.6, React 19.2.4, App Router, salida standalone | `package.json`, `next.config.ts` |
| Persistencia | Prisma 5.22.x declarado, SQLite, modelos de ventas, lotes, caja, auditoría, sincronización y movimientos de stock | `package.json`, `prisma/schema.prisma` |
| Desktop | Electron declarado `^35.6.1`, electron-builder, NSIS/Windows y AppImage/deb/Linux | `package.json`, `electron/main.js` |
| Sync | Motor de log de operaciones con LWW, endpoints pull/push, discovery LAN y relay Express + better-sqlite3 | `src/lib/sync-engine.ts`, `src/app/api/sync/`, `relay/server.js` |
| Ventas | Transacción Prisma con decremento condicional de stock, venta, artículos, actualización de lealtad y `CashEntry` | `src/app/api/sales/route.ts` |
| FEFO | `consumeBatch()` consume primero lotes con vencimiento más próximo y luego lotes sin fecha | `src/lib/stock.ts` |
| Ledger de stock | Existe `StockMovement` y `applyStockMovements()`, pero la ruta de venta revisada todavía hace decrementos SQL directos | `prisma/schema.prisma`, `src/lib/stock-movements.ts`, `src/app/api/sales/route.ts` |
| Backups | Exportación JSON, retención configurable, copia opcional a carpeta sincronizada y restauración transaccional | `src/lib/backup.ts`, `src/app/api/backup/route.ts` |
| CI | Instala, genera Prisma, comprueba drift y construye Next.js | `.github/workflows/ci.yml` |
| Tests | Vitest está declarado como dependencia; `package.json` no declara `test`/`test:run` | `package.json` |
| Release | Workflow de Windows, creación automática de GitHub Release; no se ve firma Authenticode configurada | `.github/workflows/release.yml`, `package.json` |
| Documentación de agentes | `AGENTS.md` contiene instrucciones Next.js útiles, pero su estado funcional está desactualizado | `AGENTS.md`, `PLAN.md`, código actual |

---

## 3. Riesgos por severidad

### P0 — Bloquean producción

| ID | Riesgo y evidencia | Consecuencia | Respuesta requerida |
|---|---|---|---|
| P0-SYNC-01 | La venta local descuenta `Product.stock` y consume lotes dentro de una transacción (`src/app/api/sales/route.ts:156-249`), crea venta y `CashEntry` (`:366-461`), pero después registra principalmente un evento `sale` en `SyncLog` (`:507-518`). En el receptor, el caso `sale` crea la venta y sus líneas, no reproduce el decremento de stock, lotes ni el `CashEntry` (`src/lib/sync-engine.ts:183-196`). | Los pares pueden mostrar stock y caja distintos tras sincronizar una venta. | Prueba de dos y tres equipos; definir un evento de negocio/outbox que replique ventas, movimientos de stock, lotes, cobros y reversos como una unidad idempotente. |
| P0-SYNC-02 | `logChangesBulk()` asigna el mismo `syncVersion = BigInt(Date.now())` a todos los elementos de un lote (`src/lib/sync-engine.ts:48-63`). El relay crea un índice único `(device_id, sync_version)` y hace `INSERT OR IGNORE` (`relay/server.js:48-50, 115-135`). `relay-sync.ts` avanza el cursor al máximo `syncVersion` consultado, aunque no todos los elementos hayan sido insertados (`src/lib/relay-sync.ts:193-201`). | Los cambios masivos con una versión repetida pueden descartarse silenciosamente y quedar fuera de sincronizaciones futuras. | Crear identidad única de evento y cursor estable; confirmar ACK por evento, no solo por timestamp/máximo global. Prueba de lotes >1 y >500. |
| P0-SYNC-03 | `applyChanges()` aplica LWW por timestamp sobre entidades y el caso `product` hace `upsert` de campos de producto (`src/lib/sync-engine.ts:132-149, 171-181`). La estrategia de reloj de pared no representa causalidad. | Un cambio atrasado o simultáneo puede sobrescribir datos de inventario con una versión incompatible. | No usar LWW para stock, ventas, caja ni movimientos. Definir resolución por dominio: eventos inmutables e idempotentes para operaciones; LWW solo para configuración/metadatos donde sea aceptable. |
| P0-SYNC-04 | El esquema usa muchos IDs enteros autoincrementales por base local (`prisma/schema.prisma`, por ejemplo `Product`, `Sale`, `SaleItem`). Cada equipo conserva su propia SQLite. `applyEntityChange()` busca y actualiza por el ID numérico remoto; `sale` omite la creación si ya existe ese ID (`src/lib/sync-engine.ts:183-195`). | Dos equipos pueden asignar el mismo ID a entidades distintas; pueden producirse sobrescrituras, omisiones o relaciones cruzadas. Riesgo inferido por el diseño distribuido. | Prueba de colisión con dos bases nuevas. Proponer IDs globalmente únicos o claves compuestas por dispositivo/entidad; el cambio de esquema requiere aprobación humana. |
| P0-SYNC-05 | `isSyncAuthorized()` retorna `true` cuando `SYNC_SECRET` no existe (`src/lib/sync-request.ts:6-8`). | Si una instalación omite la variable, los endpoints de sync aceptan requests sin autenticación. | Fallar cerrado en producción; validar secreto por instalación; rotación documentada; pruebas sin secreto/con secreto inválido/válido. |
| P0-SALE-01 | `saleSchema` acepta `price` enviado por el cliente (`src/lib/validations.ts:90-107`). Cuando no hay impuesto activo, `POST /api/sales` construye el carrito con `item.price` recibido; el precio persistido también puede provenir del cliente (`src/app/api/sales/route.ts:261-268, 326-335, 390-402`). | Un cliente manipulado o request alterado puede intentar vender por debajo del precio del catálogo. Puede existir una excepción operativa legítima, pero no se valida en el fragmento revisado. | Precio de catálogo como fuente de verdad; sobreprecio/precio manual solo con permiso y motivo auditado. Probar request adulterado, venta normal y override autorizado. |
| P0-SALE-02 | `logChange()` escribe en `SyncLog` después de confirmar la venta y captura errores sin propagarlos (`src/app/api/sales/route.ts:507-518`; `src/lib/sync-engine.ts:17-38`). | Una venta puede confirmarse localmente pero no entrar en la cola de sincronización tras un fallo o cierre entre el commit y el log. | Outbox persistente dentro de la misma transacción de negocio, con reintento y ACK durable. |
| P0-DB-01 | `electron/init-db.js` ejecuta migraciones históricas con un parser propio que separa SQL por `;`, y aplica una ruta distinta para BD nueva y existente (`electron/init-db.js:34-47, 112-149`). El archivo declara como regla evitar DROP/DELETE en BD existente, pero no se ha probado con todas las bases históricas. | Una actualización puede dejar una BD parcialmente migrada o con diferencias entre instalaciones. | Pruebas automatizadas con copias anonimizadas de versiones soportadas; snapshot previo; checksum y reporte de migración; ningún cambio de esquema sin aprobación. |
| P0-REC-01 | `restoreFromBackup()` elimina todos los registros en orden inverso y después restaura dentro de una transacción (`src/lib/backup.ts:221-224, 266-299`). La API exige confirmación textual `RESTAURAR` (`src/app/api/backup/route.ts:60-69`). | Una restauración seleccionada incorrectamente reemplaza todos los datos actuales. | Confirmación de doble paso, pre-restore backup obligatorio, preview de fecha/negocio/versión/conteos y prueba de restauración en copia. Nunca ejecutar restore sobre producción sin aprobación humana. |

### P1 — Riesgos altos que deben resolverse antes del piloto controlado

| ID | Riesgo y evidencia | Consecuencia | Respuesta requerida |
|---|---|---|---|
| P1-STOCK-01 | Si el descuento condicional no encuentra stock, la venta permite continuar y descuenta sin condición (`src/app/api/sales/route.ts:222-245`). | Se permite stock negativo y se crea alerta. Puede ser política intencional, pero no está formalizada. | Aprobación humana de política: permitir venta sin stock con alerta o bloquearla. Documentar alcance por rol y por modo offline. |
| P1-FEFO-01 | `consumeBatch()` ordena lotes con fecha ascendente y luego lotes sin fecha, pero no excluye lotes cuya caducidad ya pasó (`src/lib/stock.ts:20-38`). | Un producto caducado podría consumirse primero. | Decidir si el sistema bloquea vencidos, requiere override autorizado o solo alerta. Probar fechas iguales, expirados, sin fecha y stock libre. |
| P1-STOCK-02 | El esquema describe `StockMovement` como ledger append-only y a `Product.stock` como caché (`prisma/schema.prisma:755-774`). Existe `applyStockMovements()` (`src/lib/stock-movements.ts:39-91`), pero la ruta de venta revisada escribe el stock directamente y no usa el helper. | Dos modelos de verdad de stock pueden divergir. | Auditar todos los escritores de stock; elegir un único escritor canónico y migrar en tareas secuenciadas. |
| P1-SYNC-06 | El dispatcher de `src/lib/sync-engine.ts` no contiene casos `productbatch` ni `stockmovement` (el esquema sí tiene esos modelos). | Lotes y ledger no tienen un contrato de replicación demostrado. | Añadir soporte solo tras aprobar el protocolo, con idempotencia, relaciones e invariantes. |
| P1-SYNC-07 | `applyChanges()` marca cambios aplicados usando los `id` entrantes (`src/lib/sync-engine.ts:155-157`), pero cada SQLite/relay genera IDs locales. | Riesgo inferido de marcar por accidente otro registro local con el mismo ID o no marcar el registro correcto. | Distinguir `sourceEventId` de `localSyncLogId`; ACK por identidad global de evento. |
| P1-MONEY-01 | Los importes de producto/venta/impuesto/caja están definidos principalmente como `Float` en `prisma/schema.prisma`; la lógica aplica redondeos en diferentes lugares (`src/lib/pricing.ts`, `src/lib/tax-pricing.ts`, `src/app/api/sales/route.ts`). | Errores de redondeo acumulados o discrepancias entre línea, total, impuesto, ticket y corte. | Pruebas de propiedad con centavos, descuentos encadenados, varios impuestos y cambios. No convertir el esquema a Decimal/integer sin ADR y aprobación de migración. |
| P1-CASH-01 | Cada venta crea `CashEntry` dentro de la transacción, pero la sincronización de venta no lo reproduce automáticamente (`src/app/api/sales/route.ts:447-460`; `src/lib/sync-engine.ts:183-196`). | Los reportes de caja pueden divergir por equipo. | Reconciliar por evento de cobro; probar métodos con `affectsCash`, retiros, devoluciones, anulaciones y ventas offline. |
| P1-BACKUP-01 | El backup exporta tablas a JSON en texto plano; incluye usuarios, cuentas/sesiones y tokens de verificación en el orden de volcado, y omite deliberadamente `SyncLog` (`src/lib/backup.ts:62-80, 147-159`). | Exposición de datos personales/tokens si alguien copia una carpeta de respaldo; restauración no restaura el historial de sync. | Cifrado autenticado en reposo y en copia externa; política de tablas sensibles; versionado del formato; definir cómo se reanuda sync tras restore. |
| P1-BACKUP-02 | El volcado lee modelos secuencialmente (`src/lib/backup.ts:82-104`) y la copia en carpeta cloud es best-effort, registrando error como nota (`:161-173`). | El JSON podría no ser un snapshot consistente con escrituras concurrentes; la copia externa puede fallar sin alarma operativa. | Captura consistente, checksum, verificación de copia y alerta visible. Probar restore real, no solo creación del archivo. |
| P1-AUTH-01 | Auth usa JWT y bcrypt, sin rate limiting/bloqueo visible en `src/lib/auth.ts`; `session` solo configura `strategy: "jwt"` y no define `maxAge` explícito (`src/lib/auth.ts:7-12`). Validaciones aceptan contraseñas de 6 caracteres (`src/lib/validations.ts:12-14, 19-24`). | Fuerza bruta local/LAN y política de contraseña débil. | Rate limit persistente por usuario/IP con backoff, auditoría, invalidación de sesiones y política aprobada. |
| P1-WEBSEC-01 | `next.config.ts` no declara cabeceras/CSP; incluye `allowedDevOrigins` con IPs y hostname Tailscale específicos (`next.config.ts:1-18`). | Configuración de seguridad incompleta y acoplamiento a entorno personal. | CSP/cabeceras probadas con cámara, lectura de código, imágenes y conexiones locales; retirar orígenes de desarrollo del artefacto de producción. |
| P1-ELECTRON-01 | Ventanas de `electron/main.js` establecen `contextIsolation:true` y `nodeIntegration:false`, pero no `sandbox:true`; no se encontró handler `will-navigate`. El preload expone muchas funciones IPC (`electron/main.js:47-63, 765-777, 913-923`; `electron/preload.js:0-63`). | Superficie de IPC/navegación mayor de la necesaria. | Sandbox, allowlist de navegación/protocolos, validar argumentos IPC en main, limitar API del preload y probar comportamiento empaquetado. |
| P1-RELEASE-01 | `package.json` declara `win.sign: null` y `verifyUpdateCodeSignature: false` (`package.json`, bloque `build.win`). El workflow de release no muestra un paso de firma. | Instalador y actualizaciones sin confianza Authenticode configurada. | Firma solo tras aprobación humana y gestión segura de secretos; validar certificado y firma en VM limpia. |
| P1-CI-01 | CI no ejecuta `npm test`, lint ni audit (`.github/workflows/ci.yml`). El workflow de release establece `NEXT_DISABLE_TYPE_CHECK: true` (`.github/workflows/release.yml:41-48`). | Pull requests y releases pueden pasar sin validación suficiente. | Gates de tests, lint, typecheck, drift, audit y build. No desactivar typecheck para publicar. |
| P1-RELEASE-02 | Release workflow intenta `npm ci --prefix whatsapp-bridge` (`.github/workflows/release.yml:33-34`), pero `whatsapp-bridge` no aparece en el listado de raíz inspeccionado. | El flujo de release puede fallar antes del build si el directorio no existe o quedó obsoleto. | Verificar árbol completo; eliminar paso obsoleto o restaurar subproyecto de forma intencional. No asumir que el paso funciona. |
| P1-API-01 | `server.js` contiene un secreto de sesión fijo y cookies no seguras (`server.js:24-28`). El `PLAN.md` anterior lo identifica como LEGACY y dice que no debe modificarse; los scripts actuales apuntan a Next/Electron. | Riesgo si se ejecuta accidentalmente o se incluye como servidor alternativo. | Mantenerlo fuera del runtime y del instalador; comprobar referencias de arranque/deploy. No borrarlo sin aprobación. |

### P2 — Importante, pero no bloquea el primer piloto técnico

| ID | Riesgo y evidencia | Respuesta |
|---|---|---|
| P2-DOC-01 | `README.md`, `PLAN.md` y `AGENTS.md` no están sincronizados. `AGENTS.md` afirma que no hay sync real/offline, mientras el repositorio ya contiene engine P2P y relay. `PLAN.md` marca fases anteriores como completadas, pero conserva instrucciones de implementación anteriores y notas LWW/vector clocks. | Actualizar documentación después de caracterizar y estabilizar; no tomar estados antiguos como verdad. |
| P2-ISSUE-01 | Issue #4 `Instalacion` continúa abierta; su síntoma menciona `Show-Banner` no reconocido. El archivo actual sí contiene la función. | Reproducir en Windows limpio, registrar resultado y cerrar/actualizar issue si está corregida. |
| P2-LEGACY-01 | `server.js` raíz parece pertenecer al backend Express heredado; el flujo normal de la app es Next standalone + Electron. | Aislarlo y documentar que no es entrypoint. |
| P2-COMM-01 | El HTML comercial plantea CFDI, ESC/POS, firma, licencias, legal y landing. Son objetivos comerciales distintos de la estabilización del núcleo. | Mantenerlos en backlog comercial. CFDI/ESC-POS solo son P0 si el mercado/piloto los declara requisito contractual. |

---

## 4. Modelo objetivo de consistencia

La sincronización no debe tratarse como “copiar filas entre bases”. Debe transportar hechos de negocio verificables.

### 4.1 Invariantes obligatorios

1. Una venta confirmada es inmutable; correcciones y devoluciones son eventos compensatorios auditables, no ediciones silenciosas del pasado.
2. El commit local que confirma una venta debe persistir en una misma transacción: venta, líneas, descuentos/impuestos snapshot, movimiento(s) de inventario, lote(s) afectados, movimiento de caja y outbox de sincronización.
3. Cada evento tiene identidad global y clave idempotente estable. Reintentar un push/pull no duplica venta, stock ni caja.
4. Una respuesta ACK solo confirma eventos identificados de forma inequívoca. No se avanzan cursores por timestamp máximo cuando hay eventos no confirmados.
5. `Product.stock` no puede tener varios escritores independientes. Si se adopta `StockMovement` como ledger, el stock cacheado debe derivarse o actualizarse exclusivamente desde el ledger.
6. LWW solo puede usarse para campos declarados no críticos (por ejemplo, nombre/color de una categoría), nunca para operaciones de stock, venta, devolución o caja.
7. Un equipo debe poder estar desconectado y conservar sus operaciones locales. Al reconectar, los conflictos deben tener una política explícita y medible.
8. Una sincronización parcial nunca se reporta como exitosa si dejó errores o eventos omitidos; el estado pendiente/error debe quedar visible y reintentable.

### 4.2 Propuesta técnica a validar mediante ADR

- Evento con `eventId` global (UUID), `sourceDeviceId`, secuencia/cursor monotónico por origen, `entityType`, `aggregateId`, `operation`, `payloadVersion`, `createdAt`, `payload`, `checksum` y estado/ACK por destino.
- IDs globales para entidades que se crean offline en varios equipos; evaluar UUID o clave compuesta compatible con la base y los datos históricos.
- Stock como eventos append-only con `idempotencyKey`; lotes también tienen que participar en el contrato de sync.
- Venta como agregado/evento inmutable que transporta las referencias/snapshots y cobros necesarios; las entidades dependientes se aplican atómicamente.
- Relay como buzón durable: insertar de forma transaccional, no deduplicar por timestamp, autenticar por instalación/dispositivo y confirmar por ID de evento.
- Pull con cursor compuesto/orden total y paginación estable; no depender de relojes sincronizados entre equipos.

Esta propuesta no autoriza todavía una migración. El agente de arquitectura debe presentar un ADR con alternativas, compatibilidad con bases 0.9.x, estrategia de transición y rollback. El usuario debe aprobar la opción antes de modificar `schema.prisma` o migraciones.

---

## 5. Decisiones funcionales que requieren aprobación humana

| ID | Decisión | Opciones que deben presentarse | Bloquea |
|---|---|---|---|
| D-01 | Venta sin stock | A) permitir stock negativo con alerta y autorización; B) bloquear; C) política por producto/rol. | Cambio de lógica stock/venta |
| D-02 | Conflicto de stock entre equipos offline | A) aceptar suma de ventas y alertar faltante al reconciliar; B) asignar autoridad/reservas por equipo; C) permitir offline solo con stock local y aceptar reconciliación manual. | Nuevo protocolo y despliegue multi-equipo |
| D-03 | Identidad de registros distribuidos | UUID global, clave compuesta o servidor de IDs; plan de migración de IDs enteros actuales. | Cualquier cambio de esquema/modelos |
| D-04 | Lotes caducados | Bloquear lote vencido, alertar y permitir override, o consumirlo bajo política particular. | FEFO y venta |
| D-05 | Precio manual | Precio siempre desde catálogo o override permitido por rol, límite y motivo auditado. | Endpoint de venta y permisos |
| D-06 | Impuestos | Zona horaria comercial, horario de aplicación, base antes/después de descuentos, acumulación/orden, redondeo y tratamiento de centavos. | Motor de impuestos |
| D-07 | Caja y pagos | Qué métodos afectan efectivo disponible; cómo tratar pago con tarjeta, transferencia, apartados, devolución, cancelación y retiros. | Reporte/corte y sincronización |
| D-08 | Moneda y representación | Mantener Float con política de redondeo o migrar a centavos enteros/Decimal. | Esquema y cálculo financiero |
| D-09 | Backup | Cifrado/clave, datos incluidos, retención, ubicación nube, inclusión o reconstrucción del outbox/cursor, RPO/RTO. | Cambios de backup/restauración |
| D-10 | Compatibilidad | Versiones Windows/Linux soportadas, Node/Electron objetivo, versión mínima de cliente y política de actualización. | Actualización de runtime/release |
| D-11 | Relay | TLS obligatorio, administración de secreto, identidad de dispositivo y retención de eventos. | Despliegue de relay |
| D-12 | Comercial | CFDI, ESC/POS, firma Authenticode, licencia comercial y privacidad pueden pertenecer a una versión comercial separada. | Alcance de 1.0 y compra de servicios |

Si el propietario no ha aprobado una decisión necesaria, el agente debe detener la tarea y entregar las alternativas, impactos y preguntas concretas. No debe elegir una política por intuición.

---

## 6. Estrategia de pruebas antes de refactorizar

Las pruebas de ventas, stock y sincronización son requisito previo a cualquier cambio de arquitectura o refactor.

### 6.1 Caracterización inicial

- **Ventas:** una venta simple, múltiples líneas del mismo producto, descuento, cupón, impuesto, pago en efectivo/tarjeta, cambio, usuario inactivo, producto dado de baja, request con precio adulterado, fallo entre commit y publicación de evento.
- **Stock:** dos ventas simultáneas sobre la última existencia; recepción; ajuste; venta con stock insuficiente; producto caja/pieza; lote con/sin caducidad; lotes vencidos; lote agotado; devolución; cancelación.
- **Sync LAN:** 2 y 3 equipos; pull/push simultáneo; desconexión y reconexión; evento repetido; conflicto de mismo producto; IDs coincidentes; cambio masivo >1 y >500; errores parciales; cursor/ACK; reordenación y diferencia de reloj.
- **Sync relay:** push duplicado, lote masivo, relay reiniciado, caída antes/después de persistir, pull paginado, dispositivo inactivo durante días, rotación de secreto, relay sin TLS o sin configuración.
- **Caja:** venta, pago no efectivo, retiro/ingreso manual, devolución, corte concurrente y sincronización entre equipos.
- **FEFO:** caducado, vence hoy, vence mañana, misma fecha, sin fecha, cantidad de lote insuficiente y stock libre.

### 6.2 Cómo manejar defectos de la versión actual

Las pruebas iniciales deben separar:

- `characterization`: documentan el comportamiento que hoy tiene el código y deben ser reproducibles.
- `production-invariants`: expresan el comportamiento requerido para producción. Si fallan en la versión actual, quedan registradas explícitamente como defectos conocidos (`test.fails`/equivalente soportado por Vitest, o suite de aceptación no bloqueante separada) y se convierten a aserciones normales al corregirse.

No ocultar fallos con `skip`, `only`, mocks que eviten la ruta real o cambios al comportamiento esperado para hacer verde CI. Cada defecto debe enlazar al ID de riesgo y tener una prueba de regresión.

---

## 7. Fases de desarrollo

Las fases son secuenciales en los componentes críticos. Solo pueden ejecutarse en paralelo las tareas con carpetas/archivos de propiedad distintos indicados en `HERMES-KANBAN.md`.

### Fase 0 — Congelar línea base y habilitar pruebas

**Objetivo:** saber qué versión se está evaluando y tener un comando determinista para probarla.

- Checkout limpio de `main`; registrar commit SHA, versión de Node/npm, `npm ls --depth=0`, estructura de tests y variables necesarias sin imprimir secretos.
- Configurar Vitest con comandos `npm test` y `npm run test:watch` sin cambiar lógica de negocio.
- Ejecutar lint/build/drift y publicar resultados de baseline.
- Crear pruebas separadas para ventas, stock/FEFO y sync/relay.

**Salida:** informe de baseline, pruebas ejecutables y lista de fallos reproducibles. Ninguna refactorización de ventas/stock/sync en esta fase.

### Fase 1 — Decisiones de dominio y ADR de sincronización

**Objetivo:** acordar el contrato de negocio y de datos distribuidos.

- Aprobar D-01 a D-11 según funcionalidades que sí se usarán en los pilotos.
- Diseñar identidad global de evento/entidad, cursor, ACK, idempotencia, reconexión y política de conflicto.
- Definir invariantes de ventas, devoluciones, lotes, caja y precios.
- Preparar plan de migración desde 0.9.x y rollback; no ejecutar cambios en BD real.

**Salida:** ADR aprobado y plan de migración revisado por el propietario.

### Fase 2 — Migraciones y compatibilidad de datos

**Objetivo:** que los cambios de estructura sean repetibles y no destructivos.

- Probar `electron/init-db.js` contra una BD nueva y copias de las BD históricas soportadas.
- Comparar SQL de `prisma/migrations` con `schema.prisma` y el runner propio.
- Definir respaldos previos, verificación posterior, interrupción segura y recuperación.
- Ejecutar migraciones únicamente después de aprobación humana del diff exacto y de la matriz de compatibilidad.

**Salida:** migración idempotente verificada sobre fixtures/copias; no hay pérdida de filas ni relaciones.

### Fase 3 — Sync y outbox confiables

**Objetivo:** conseguir convergencia de datos operativos sin duplicaciones ni omisiones.

- Resolver IDs locales/globales y la identidad de cada evento.
- Sustituir cursor por `Date.now()`/deduplicación ambigua por identidad y orden estable.
- Corregir ACK y avance de cursor; hacer visibles los errores parciales.
- Añadir contrato para `sale`, `cashentry`, `refund`, `product`, `productbatch`, `stockmovement` y las demás entidades que el inventario local confirme necesarias.
- Integrar relay y LAN con el mismo protocolo; validar payload/identidad/limites.
- No usar LWW para operaciones contables o de inventario.

**Salida:** pruebas de 2–3 equipos, relay, reconexión, repetición y caída sin pérdida ni duplicado de eventos.

### Fase 4 — Integridad transaccional de POS

**Objetivo:** una venta debe ser atómica dentro del equipo y reconciliable entre equipos.

- Unificar todas las escrituras de stock bajo un único mecanismo; resolver transición de `Product.stock` a `StockMovement`.
- Alinear venta, líneas, descuentos/impuestos snapshot, lotes, inventario, caja, auditoría y outbox en la misma transacción o con un patrón durable equivalente.
- Hacer idempotentes los reintentos de checkout y cobros.
- Aplicar precio autorizado desde servidor; validar rol para override.
- Formalizar FEFO/caducidad, política de stock insuficiente y compensación de devoluciones.

**Salida:** suma de stock/movimientos consistente; tickets y caja conciliables; una repetición de request no duplica operación.

### Fase 5 — Impuestos, dinero y caja

**Objetivo:** reproducir exactamente el importe que se cobra, se imprime y se refleja en el corte.

- Matriz de casos con porcentajes, varias reglas, condiciones, horario, cruces de medianoche, zona horaria y descuentos.
- Verificar los importes con aritmética de centavos y reglas de redondeo decididas.
- Verificar que `Sale.total`, `SaleItem`, impuestos snapshot, `CashEntry`, efectivo recibido/cambio, métodos no efectivo y corte coinciden.
- Revisar devoluciones, cancelaciones, retiros e ingresos manuales.

**Salida:** conciliación sin diferencias en pruebas de propiedades y casos frontera.

### Fase 6 — Respaldo, restauración y migraciones operativas

**Objetivo:** recuperar un equipo sin depender de intervención manual del desarrollador.

- Snapshot consistente, cifrado, checksum, política de retención y copia externa verificada.
- Restauración con preview, pre-restore backup, doble confirmación y reporte.
- Probar restauración en una base aislada y arranque posterior de la app.
- Definir continuidad de outbox/cursor y re-sincronización después de restore.

**Salida:** restauración demostrada con datos, relaciones, ventas, lotes, caja y sync coherentes.

### Fase 7 — Seguridad de aplicación y Electron

**Objetivo:** cerrar controles mínimos de seguridad para equipos de negocio.

- Autenticación: límite de intentos, backoff, auditoría, sesiones y política de contraseñas aprobada.
- Sync: secreto obligatorio/fail-closed, TLS/pinning o autenticación criptográfica aprobada, validación de payload y límites.
- Next.js: cabeceras y CSP probadas con funciones reales; retirar orígenes de desarrollo personales.
- Electron: `sandbox`, controles `will-navigate`, IPC allowlist y validación, preload mínimo, fuses y DevTools desactivadas en producción.
- Secretos por instalación; no incluirlos en código, bundle, logs o artefactos.

**Salida:** checklist de seguridad documentada, pruebas negativas y revisión independiente.

### Fase 8 — CI, E2E y distribución

**Objetivo:** cada PR debe detectar una regresión antes de llegar al equipo del cliente.

- CI: Prisma generate, drift, Vitest, lint, typecheck, audit y Next build.
- E2E Playwright para login, producto, checkout, cobro, corte, backup/restore y dos equipos sincronizados.
- Build Windows y Linux en runners adecuados; prueba del instalador en VM limpia Windows 10/11 y prueba Linux en plataforma soportada.
- Releases secuenciales, artefactos verificables, firma si se aprueba, hash, canal beta, rollback y conservación de datos de usuario.

**Salida:** release candidate instalada y actualizada en máquinas limpias, con recuperación probada.

### Fase 9 — Piloto y salida estable

**Objetivo:** probar operación real sin exponer datos reales en QA.

- Piloto limitado de 2–3 negocios con consentimiento, respaldo previo y canal de soporte.
- Medir venta inicial, conciliación diaria, sync pendiente, discrepancias stock/caja, restauraciones y errores.
- No incorporar funciones nuevas durante la estabilización salvo correcciones bloqueantes.
- Publicar versión estable solo tras aprobación del propietario y revisión final independiente.

**Salida:** checklist de producción firmado, métricas dentro de objetivos y rollback disponible.

---

## 8. Política de trabajo de agentes

- Cada tarea tiene una rama exclusiva `hermes/<ID>-<slug>`.
- No trabajar directamente sobre `main` ni compartir una rama entre agentes.
- Todo cambio requiere revisión por un agente distinto del autor antes de integrar.
- Las tareas paralelas no pueden modificar los mismos archivos. Las tareas con solapamiento explícito deben estar encadenadas por dependencia, nunca ejecutarse en paralelo.
- Ningún agente puede reescribir/modernizar todo un módulo como “limpieza” mientras atiende un defecto.
- No refactorizar ventas, stock o sync antes de que sus pruebas de caracterización estén integradas.
- No modificar `prisma/schema.prisma`, `prisma/migrations/`, ejecutar restore, borrar datos, gestionar secretos, firmar artefactos, publicar releases ni desplegar sin aprobación humana específica.
- Si el checkout, la documentación, la prueba o el entorno no coincide con este plan, detener la tarea y reportar la diferencia. No improvisar ni ampliar alcance.

---

## 9. Conservación y reemplazo del PLAN.md anterior

### Conservar

- El stack Next.js + React + Prisma + SQLite + Electron.
- La arquitectura local-first: cada equipo conserva su base SQLite y puede operar desconectado.
- La topología P2P LAN con descubrimiento UDP en `9876`, sincronización pull/push y relay opcional.
- El servidor Next standalone dentro del shell Electron.
- La intención de SSE para actualización de la interfaz, el wizard inicial, auto-update y empaquetado Windows/Linux, sujeto a pruebas actuales.
- Las convenciones de idioma (UI en español, identificadores de código en inglés), TypeScript, Zod, Tailwind y la necesidad de comprobar los dos clientes Prisma antes de cambiar imports.
- La nota de que `server.js` raíz es legacy y no es el entrypoint normal: no modificarlo sin una tarea explícita.

### Reemplazar o marcar como histórico

- Las fases antiguas que presentan SSE, sync, auto-update, instalador y wizard como tareas aún no implementadas. El repositorio actual ya contiene esas superficies.
- El estado que declara “sync real” ausente y offline futuro; contradice el README y el motor P2P actual.
- La afirmación de que LWW cubre las carreras de stock. LWW no es garantía aceptable para operaciones contables.
- La propuesta de añadir `version` a `Product`/`Sale` como solución suficiente: no resuelve IDs distribuidos ni semántica de eventos/outbox.
- Las instrucciones que presuponen que una actualización de `electron/updater.js` o un wizard NSIS aún debe construirse desde cero.
- El inventario de archivos, dependencias y comandos que no haya sido contrastado con el checkout real.

El `PLAN.md` anterior debe sustituirse por este documento y, si se desea conservar su detalle histórico, copiarse íntegro como `docs/archive/PLAN-legacy-implementation.md` en una tarea documental separada. No borrar historial ni archivos automáticamente.

## 10. Definición de “listo para producción”

Helios no se declara estable hasta que todos estos puntos estén demostrados:

- [ ] Una venta confirmada nunca se pierde al cerrar la app, reiniciar el equipo o perder red.
- [ ] Una venta sincronizada aparece una sola vez en todos los equipos y se concilia con líneas, descuentos, impuestos y método de pago.
- [ ] Stock total, lotes, FEFO, movimientos y alertas convergen o generan un conflicto visible y accionable.
- [ ] Los cortes de caja coinciden en todos los pares para los eventos recibidos; métodos no efectivo y devoluciones tienen política documentada.
- [ ] El precio que se cobra procede de una fuente autorizada; cualquier precio manual está restringido y auditado.
- [ ] Sync LAN y relay superan pruebas de pérdida de red, reintento, paginación, payload parcial, duplicados, relojes distintos e IDs coincidentes.
- [ ] Restaurar un backup en una copia aislada conserva relaciones y permite reanudar sync sin duplicaciones.
- [ ] Migrar cada versión soportada a la nueva no elimina datos ni deja tablas/índices divergentes.
- [ ] Requests no autenticadas no pueden iniciar sync; IPC y navegación Electron están limitados.
- [ ] CI ejecuta tests, lint, typecheck, drift y build; no desactiva typecheck en releases.
- [ ] Instalador/actualización funcionan en máquinas limpias en todos los SO declarados como soportados.
- [ ] Existe release rollback escrito, respaldo previo y aprobación humana del release.
- [ ] Existe piloto controlado y monitoreo operativo de errores, sync pendiente y backups fallidos.

**Regla final:** un solo fallo en integridad de venta, stock, caja, restauración o sincronización bloquea el release estable, aunque el build y la interfaz funcionen.

---

## 11. Relación con el plan comercial adjunto

`PLAN-COMERCIAL-HELIOS.html` es un documento de comercialización (CFDI/PAC, ESC/POS, firma de código, licencias, soporte, marca, landing y pilotos). Se conserva como backlog comercial independiente. Se reutilizan sus recomendaciones compatibles con estabilidad —seguridad, firma de instalador, manuales, pruebas de restauración y pilotos—, pero no se asume que su diagnóstico de código sea el estado actual ni se mezcla la implementación de CFDI/portal/planes con los arreglos P0 de consistencia.

El lanzamiento comercial debe tener su propia aprobación: requisitos fiscales, PAC, marca, licencias, firma, contratos, privacidad, costos y soporte no se resuelven mediante tareas técnicas automáticas.
