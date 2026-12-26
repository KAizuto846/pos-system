# Decisiones funcionales y técnicas (D-01 a D-12)

Registro de las decisiones necesarias para implementar `PLAN.md`. El
propietario delegó la ejecución completa del plan (instrucción del
2026-12-25: "terminar el plan a detalle" en el repositorio nuevo `helios-pos`).
Cuando el plan pedía elegir entre alternativas, se tomó la opción que
**conserva el comportamiento actual** siempre que fuera seguro, y se dejó
abierta la confirmación explícita cuando cambiaba una política de negocio.

| ID | Decisión | Valor tomado en esta implementación | Estado |
|---|---|---|---|
| D-01 | Venta sin stock | **Actualizada en POLISH-01 por instrucción del propietario: el inventario NO puede ser negativo.** El servidor rechaza la venta completa con error 400 (`Stock insuficiente para <producto>: disponible X, solicitado Y`); el POS bloquea añadir o subir cantidad por encima del stock. Los datos existentes con stock < 0 se normalizan a 0 mediante la migración `20261227000000_nonnegative_stock` (registra un ajuste en `stock_movements` y deja la caché en 0; idempotente). | Confirmado por el propietario. |
| D-02 | Conflicto de stock entre equipos offline | Cada venta viaja como agregado idempotente (ADR-0001 §2.4). En el receptor el stock nunca queda negativo: si no alcanza la existencia, el delta se recorta a lo disponible (`clampDeltaToAvailable`), el libro registra el delta real y se crea una `StockAlert` con el faltante. | Actualizado en POLISH-01 (coherente con D-01). |
| D-03 | Identidad de registros distribuidos | **Mapa de IDs** (`sync_entity_map`) + `event_id` global, sin migrar las PK a UUID. La migración a UUID queda como fase posterior documentada en ADR-0001 §6. | Implementado; UUID global pendiente de aprobación si se desea. |
| D-04 | Lotes caducados | Se **bloquea** el consumo de lotes con `expiresAt < now` en FEFO; los caducados quedan para ajuste manual con motivo. | Tomado. |
| D-05 | Precio manual | Precio de catálogo como fuente de verdad en el servidor. Override solo para `ADMIN` con motivo auditado (`priceOverrideReason` por línea en el payload) y límite razonable (0 < precio ≤ 10× catálogo). El cajero no puede alterar precio. | Tomado. |
| D-06 | Impuestos | Zona horaria: se usa la hora local del servidor del equipo (comportamiento actual documentado; el negocio opera en una sola zona). Base antes de descuentos; acumulación por orden de `sortOrder`; redondeo `ceil` al entero salvo `roundAmount=false` (2 decimales). | Conservado y documentado. |
| D-07 | Caja y pagos | `CashEntry` se crea solo cuando el método `affectsCash = true`; ventas con tarjeta/transferencia no entran al corte de efectivo pero sí a ventas y reportes. Retiros/ingresos manuales ya no afectan `affectsCash` (no cambia). Devoluciones: `Refund` + `CashEntry` negativo cuando el método original afecta caja (misma ruta actual). | Tomado (cambia comportamiento: antes tarjeta sí creaba CashEntry). |
| D-08 | Moneda | Se mantiene `Float` en el esquema; se centraliza la aritmética en centavos con `src/lib/money.ts` y se redondea una sola vez por importe. Migrar a `Decimal`/centavos enteros exige migración aprobada (G-DB). | Conservado; seguimiento documentado. |
| D-09 | Backup | Formato v2: checksum SHA-256 + cifrado AES-256-GCM con clave de entorno `BACKUP_ENCRYPTION_KEY` (scrypt). Sin clave, el backup se guarda en claro **sin** tablas de sesión/tokens. Retención y carpeta actuales. Restore exige preview + backup previo automático + `RESTAURAR` + `createdAt` esperado. `sync_log`, `sync_applied_events` y `sync_entity_map` no se restauran (se conservan). | Implementado. |
| D-10 | Compatibilidad | Windows 10/11 x64 y Linux (AppImage/deb); Node 22 para desarrollo/CI (el proyecto declara Node 20 en workflows; se alinea a 22 porque el entorno actual y Next 16 lo requieren). Cliente mínimo con protocolo nuevo: 0.9.75. | Tomado. |
| D-11 | Relay | TLS obligatorio en producción (documentado; el relay no sirve TLS, va detrás de proxy); `SYNC_SECRET` obligatorio; retención por antigüedad (30 días por defecto, `RELAY_RETENTION_DAYS`); identidad por `event_id`. | Tomado. |
| D-12 | Comercial | CFDI/PAC, ESC/POS, firma Authenticode, licencias y landing quedan fuera de la estabilización (backlog comercial `docs/PLAN-COMERCIAL-HELIOS.html`). No se firmó ningún artefacto ni se publicó release. | Aprobado como fuera de alcance. |

## Decisiones técnicas de apoyo (registradas para trazabilidad)

| ID | Tema | Decisión |
|---|---|---|
| DEC-01 | `SYNC_SECRET` | Obligatorio (fail-closed). Los scripts de sync envían el header. `.env.example` y README lo documentan. |
| DEC-02 | `syncVersion` | Monotónica por dispositivo (`max+1` en transacción); nunca `Date.now()`. |
| DEC-03 | ACK | Por `eventId`; los errores parciales no ocultan eventos. |
| DEC-04 | Caja en sync | Viaja dentro del agregado `sale`; `cashentry` suelto se aplica idempotente con mapa. |
| DEC-05 | Lotes en sync | `productbatch` + `stockmovement` idempotentes; el agregado `sale` consume por cantidad FEFO. |
| DEC-06 | Restore | Preview obligatorio, backup previo automático, doble confirmación y verificación de checksum; nunca sobre la BD activa en pruebas. |
| DEC-07 | Backup en claro | Excluye `session`, `account`, `verificationToken`; si hay clave de cifrado, se cifra todo el documento. |
| DEC-08 | Auth | Rate limit persistente en `AppSetting` (`loginThrottle:<usuario>`): 5 fallos/15 min → bloqueo 15 min con backoff; mensajes genéricos; sesión JWT de 8 h; contraseña mínima 8 para altas/cambios (usuarios existentes siguen entrando). |
| DEC-09 | CSP | `script-src 'self' 'unsafe-inline'` (Next inyecta scripts inline), `style-src 'self' 'unsafe-inline'`, `connect-src 'self' http: https: ws: wss:` por relay/impresión en hosts configurables; sin `unsafe-eval` en producción. Orígenes de desarrollo retirados del build. |
| DEC-10 | Electron | `sandbox: true`, `app.enableSandbox()`, `will-navigate`/`setWindowOpenHandler` con allowlist, validación de argumentos IPC, `devTools` deshabilitadas empaquetado, `contextIsolation`/`nodeIntegration` ya correctos. |
| DEC-11 | Electron fuses | Pendiente: requiere añadir `@electron/fuses` y rebuild; se documenta en `docs/RELEASE.md` como seguimiento (no bloquea los controles de seguridad pedidos en P1-ELECTRON-01). |
| DEC-12 | Instalador | `install.ps1` ya declara `Show-Banner` (issue #4 no reproducible por lectura estática). Se documenta la prueba pendiente en VM Windows limpia (no hay VM Windows en este entorno). |
| DEC-13 | Release | Workflow con `draft: true`, sin `NEXT_DISABLE_TYPE_CHECK`, artefactos con hash; ningún tag/release publicado por el agente. |
| DEC-14 | Lint | Los errores reales se corrigieron (tipado `any` → `unknown`, entidades sin escapar). Las reglas del React Compiler (`set-state-in-effect`, `purity`, `immutability`, `refs`) quedan en aviso: marcan patrones heredados de UI que funcionan y quedan fuera de los P0/P1; los scripts Node/CJS tienen reglas de React/TS desactivadas. |
| DEC-15 | Node CI | Node 22 en CI y release (entorno actual y requisito de Next 16.2); `package.json` no declara engines: no se añadió para no romper instalaciones existentes. |

| DEC-16 | Dependencias | `next`/`eslint-config-next` 16.2.6 → **16.5.3** y `next-auth` 5.0.0-beta.31 → **beta.32** (+ `@auth/prisma-adapter` 2.11.3) para eliminar 4 vulnerabilidades críticas de `npm audit`. Verificado con tsc, lint, 211 pruebas y build. El CI bloquea críticas; las 5 altas restantes (xlsx sin fix, nodemailer mayor, línea beta de auth) quedan documentadas en `docs/SECURITY-AUDIT.md`. |
| DEC-17 | POLISH-01 | Inventario no negativo (servidor, POS, sync y migración de normalización); el redondeo de impuesto del POS usa la misma aritmética que el servidor (`src/lib/tax-math.ts`) respetando `roundAmount` por regla; radios de botones y tarjetas reducidos vía tokens (`--radius-*`) y `Button`/`pill-tabs`/controles del POS; colores hardcodeados fuera de `themes.ts` centralizados en `src/lib/palette.ts` (correo, SVGs, tickets, canvas, exportaciones). |
| DEC-18 | Release 0.9.75 | Publicada en `pos-system` (público) a pedido del propietario el 2026-12-26: cambios de helios-pos fusionados en `main` (fast-forward desde v0.9.74), versión 0.9.75, workflow de release con gates (Ubuntu) + build Windows, borrador revisado y publicado. Sin firma Authenticode. |
| DEC-19 | 0.9.76 | Ticket de compra en pedidos: imagen WebP en POS_USER_DATA (valida firma/8 MB), copia desde la carpeta de nube de Respaldos (rutas relativas validadas, solo imágenes) o nota de texto. Tablas a 1/3 de pantalla con scroll interno; filtros siempre AND en servidor/cliente. Diálogos arrastrables y redimensionables con tamaño persistido en localStorage. |
| DEC-20 | 0.9.77 | Alto de tablas y ventana POS calculado con las dimensiones de la ventana (nunca excede la pantalla); dialogos redimensionables acotados al viewport y centrados (tamano persistido recortado). POS: agregar sin stock permitido, cobro bloqueado hasta verificar stock real (GET /api/products/stock). Pedidos: alta inline por codigo/nombre con auto-agregado si la coincidencia es unica. Automatizaciones: cantidad = ceil(venta media diaria x cobertura - stock - en camino); sin piso de stock minimo y sin ventas no se pide. |
| DEC-21 | 0.9.78 | Los dialogos redimensionables se centran solo con transform inline (sin clases translate de Tailwind v4) y su tamano por defecto se limita a calc(100vw-16px) x calc(100dvh-16px). Table fitScreen mide contra el contenedor con scroll mas externo y no escucha el scroll: el alto es estable. |
