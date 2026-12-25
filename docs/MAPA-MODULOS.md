# POS System — Mapa técnico por módulo

> Documento de referencia para desarrollo. Última actualización: v0.8.5 (dic 2026).
> Stack: Next.js 16 (App Router, Turbopack) · React 19 · Prisma 5 + SQLite (WAL) · Electron · NextAuth (JWT) · Zustand · Tailwind + shadcn/ui. UI en español, tema oscuro.

---

## 0. Cómo leer este mapa

- **Ventana** = página dentro de `src/app/(dashboard)/`. Las 17 ventanas se listan en `src/components/layout/Sidebar.tsx` (4 arrays: `navLinks`, `adminLinks`, `extraLinks`, `syncLinks`).
- **API** = Route Handler en `src/app/api/<ruta>/route.ts`. Patrón estándar: `auth()` para sesión, `logAudit()` (`src/lib/audit.ts`) para trazabilidad, `Response.json()` para todo.
- **Roles** (`src/lib/roles.ts`): `ADMIN` (todo), `CASHIER` (operación diaria), `HELPER` (cajero sin inventario ni pedidos). El gate de rutas vive en `src/app/(dashboard)/layout.tsx` (redirect) y en cada API (403).
- **Arranque de servicios de fondo**: `src/instrumentation.ts` inicia relay-loop, backup-loop y (si no es Electron) LAN-discovery + LAN-sync.

---

## 1. Módulos del sidebar (ventanas)

### 1.1 Dashboard (`/` → `src/app/(dashboard)/page.tsx`)
- **Qué hace**: métricas en vivo (`/api/stats`): Total Users, Total Products, ventas del día, revenue del día, alertas de stock bajo (4520 en esta BD) con export `.txt`.
- **Influye en**: nada escribe; es read-only sobre `products`, `users`, `sales`, `stock_alerts`.
- **Modificar**: métricas nuevas → `/api/stats/route.ts`.

### 1.2 POS — Punto de Venta (`/pos` → `pos/page.tsx`, 1543 líneas)
- **Qué hace**: el módulo central de venta. Flujo: buscar producto (o escanear código con cámara `BarcodeScanner.tsx`, o huella F5) → carrito (Zustand `src/store/pos-store.ts`: `cart`, `addItem`, `updateQuantity`, `total`) → checkout dialog (`checkoutOpen`) → aplica impuesto por horario (`/api/tax/status` + `src/lib/tax-rule.ts`: recargo % si hora ≥ applyTime, precio redondeado hacia arriba) → descuento por fidelización del cliente (tiers, `src/lib/loyalty.ts`) → `POST /api/sales` (descuenta stock FEFO vía `src/lib/stock.ts` y `ProductBatch`) → imprime ticket (`/api/print/ticket`: ESC/POS a `/dev/usb/lp0` o cola CUPS `mini`) → broadcast SSE a otros clientes.
- **APIs que consume**: `/api/products?...`, `/api/customers/fingerprint`, `/api/tax/status`, `/api/sales` (POST), `/api/print/ticket`.
- **Influye en**: `sales`/`sale_items` (crea), `products.stock` (descuenta), `cash_entries` (movimiento de ingreso implícito en Finanzas), `stock_alerts` (dispara umbrales), SSE (tiempo real en Dashboard/Ventas).
- **Modificar**: flujo de cobro → bloque checkout de `pos/page.tsx`; lógica de stock → `src/lib/stock.ts` + `/api/sales/route.ts` (509 líneas: transacción venta).

### 1.3 Productos (`/products` → `products/page.tsx`, 1539 líneas)
- **Qué hace**: CRUD de productos + gestión de **cajas y piezas**. Un producto "Caja de X (CT/N)" se vende por pieza en el POS pero se pide al proveedor por caja. `src/lib/pieces.ts` detecta el patrón `CT/(N)` en el nombre y `ensurePieceForBox()` (en `/api/products/[id]`) crea/sincroniza el producto-hijo "Pieza de ..." (comparte código de barras con prefijo `S`, `piecesPerUnit` = N del padre). Gestión de **lotes** (`ProductBatch`) con FEFO y fecha de vencimiento (`MM/YYYY`). Stock por tienda vía `/api/products/[id]/stock`. Filtro "Piezas sueltas" (`pieces=only`). Export CSV (`/api/products/export`).
- **APIs**: `/api/products` (GET/POST), `/api/products/[id]` (GET/PUT/DELETE, 551 líneas), `/api/products/[id]/stock`, `/api/products/export`.
- **Influye en**: POS (catálogo y precios), Pedidos (pieza vs caja), Vencimientos (lotes), Alertas (umbrales).
- **Modificar**: sync de piezas → `src/lib/pieces.ts` + `products/[id]/route.ts` (las piezas se auto-generan: la página dice explícitamente "solo leyenda informativa, sin acciones manuales").

### 1.4 Clientes (`/customers` → `customers/page.tsx`, 626 líneas)
- **Qué hace**: CRUD de clientes + **fidelización** (tiers por gasto acumulado, `src/lib/loyalty.ts`) + **wishlist/receta** del cliente (para farmacias: lista de medicamentos, `CustomerWishlistItem`) + identificación por **huella** en el POS (`/api/customers/fingerprint`).
- **APIs**: `/api/customers`, `/api/customers/[id]`, `/api/customers/[id]/wishlist`, `/api/customers/fingerprint`.
- **Influye en**: POS (descuento por tier, cliente en el ticket).

### 1.5 Proveedores (`/suppliers` → `suppliers/page.tsx`)
- **Qué hace**: CRUD de proveedores (+ productos por proveedor) y **frecuencia de visita** para el calendario: `Cada X días` (con **fecha de inicio**/ancla configurable), `Fechas fijas del mes` (ej. 1,15) o `No definitivo`. El formulario muestra las **próximas visitas** calculadas para verificar el patrón antes de guardar.
- **Ajustes por visita**: adelantar/atrasar/cancelar una visita concreta se guarda como excepción (`SupplierVisitOverride`) sin alterar la recurrencia base; se gestionan desde `/calendar`.
- **APIs**: `/api/suppliers`, `/api/suppliers/[id]`, `/api/suppliers/[id]/products`, `/api/supplier-visits` (excepciones).
- **Lógica**: `src/lib/supplier-visits.ts` (ancla + expansión + aplicación de excepciones; fechas en UTC para no saltar de día).
- **Influye en**: Calendario (días de visita), Pedidos (el pedido pertenece a un proveedor), Impuestos (regla por proveedor opcional).

### 1.6 Departamentos (`/departments` → `departments/page.tsx`)
- **Qué hace**: CRUD de departamentos/clasificación de productos.
- **Influye en**: Productos, Reportes (agrupación), Importación Aspel (`departamentos_aspel.csv`).

### 1.7 Métodos de Pago (`/payment-methods` → `payment-methods/page.tsx`)
- **Qué hace**: CRUD de métodos (efectivo, tarjeta, transferencia...). El POS elige uno al cobrar.
- **Influye en**: POS (checkout), Reportes (desglose por método), Turno (corte por método).

### 1.8 Ventas (`/sales` → `sales/page.tsx`, 810 líneas)
- **Qué hace**: historial de tickets con detalle, **reimpresión de ticket** (`/api/print/ticket`), **devoluciones** (`/api/refunds` → revierte stock).
- **APIs**: `/api/sales`, `/api/sales/[id]`, `/api/refunds`, `/api/print/ticket`.
- **Influye en**: Finanzas (los reembolsos restan), Inventario (devolución re-ingresa stock).

### 1.9 Finanzas — solo ADMIN (`/finance` → `finance/page.tsx`, 1309 líneas)
- **Qué hace**: libro de ingresos/gastos manual + automático (las ventas caen como ingresos). Tabs: Resumen / Historial / Desglose de Productos. Export/import CSV (`/api/finance/csv`), verificación de cuadre paso a paso (`/api/finance/verify`), reset (`/api/finance/reset`). Las **aperturas de caja** se registran como `CashEntry` categoría `cash_opening` (v0.8.5).
- **APIs**: `/api/finance` (474 líneas), `/api/finance/csv|import|reset|verify`.
- **Influye en/recibe de**: Ventas (ingresos), Caja (aperturas y cortes), Pedidos (¿gasto?).
- **Modificar**: categorías → `/api/finance/route.ts`.

### 1.10 Usuarios — solo ADMIN (`/users` → `users/page.tsx`, 413 líneas)
- **Qué hace**: CRUD de usuarios con rol (ADMIN/CASHIER/HELPER), email de recuperación.
- **APIs**: `/api/users`, `/api/users/[id]`.
- **Influye en**: todo (roles filtran sidebar y rutas).

### 1.11 Impuestos — solo ADMIN (`/taxes` → `taxes/page.tsx`)
- **Qué hace**: **multi-impuesto**: N reglas independientes (ordenadas por `sort_order`), cada una con nombre, %, horario, alcance por producto (ALL/SUPPLIER/DEPARTMENT/MIN_PRICE) y condiciones propias (MIN_TOTAL, PAYMENT, HOUR_RANGE, DEPARTMENT, SUPPLIER). Una venta acumula todas las que cumplan (secuencial, ceil por paso); `POST /api/sales` devuelve `taxesApplied` por regla y persiste el total en `Sale.taxAmount`; el corte de turno (`ShiftReport.totalTax`) lo suma. Configura/guarda en lote (`PUT /api/tax/config` con `rules[]`, `DELETE ?id=`), acciones manuales por regla (`/api/tax/action` con `ruleId`), estado (`/api/tax/status` → `rules[]` + campos legacy de la primera activa). Log en `TaxLog`.
- **Influye en**: POS (preview y ticket detallan cada impuesto), cortes de turno y correo (columna Impuestos).

### 1.12 Auditoría — solo ADMIN (`/audit` → `audit/page.tsx`, 487 líneas)
- **Qué hace**: visor de `AuditLog` (quién hizo qué y cuándo). Retención 1 año (`src/lib/audit.ts`).
- **Escribe en**: todas las APIs con `logAudit()`.

### 1.12b Administración — solo ADMIN (`/admin` → `admin/page.tsx`)
- **Qué hace**: panel de configuración del sistema (tarjetas). Hoy: **Inicio de caja obligatorio** — configura las horas (1–720) entre aperturas via `PUT /api/cash-opening` (persistía en `AppSetting.cashOpenRequiredHours` desde v0.8.5 pero sin UI). Muestra valor actual, última apertura del admin y badge "Sin guardar" con cambios pendientes.
- **Extender**: nuevos ajustes globales sin hogar van aquí como tarjetas nuevas.
- **Gate**: `/admin` en el gate de rutas del layout (bloqueado a CASHIER/HELPER) + enlace en `adminLinks` del Sidebar.

### 1.13 Pedidos (`/orders` → `orders/page.tsx`, **2531 líneas — el archivo más grande**)
- **Qué hace**: ciclo completo de compras al proveedor: crear pedido (rango automático según último pedido del proveedor `/api/orders/last-range`, resumen de ventas `/api/orders/sales-summary`, items pendientes `/api/orders/pending-items`) → recibir pedido (`/api/orders/[id]/receive`, 632 líneas: actualiza stock/lotes, sincroniza piezas si la caja cambió) → reordenar faltantes (`/api/orders/[id]/reorder-missing`). Producto se pide como Caja (con N piezas) y se vende como Pieza.
- **Influye en**: Inventario (stock entra aquí), Finanzas (costo), Productos (piezas se re-sincronizan al recibir).

### 1.14 Reportes — solo ADMIN (`/reports` → `reports/page.tsx`, 668 líneas)
- **Qué hace**: **cortes de turno** (`/api/shift-reports`: el turno inicia donde terminó el último corte — las ventas NO se reinician a las 00:00; ver `src/lib/shift.ts`) + reportes por rango.
- **Relacionado**: el botón "Cerrar Turno" del Sidebar llama a esta API con `preview` y sin fechas.

### 1.15 Importar Datos — solo ADMIN (`/importar` → `importar/page.tsx`, 949 líneas)
- **Qué hace**: importa CSV de **Aspel SAE/CAJA** (vista previa `/api/import/preview` → ejecución `/api/import/execute`, 615 líneas; decodifica via `src/lib/import-decode.ts`). Botón de **borrado total** (`/api/products/delete-all`). Respaldo previo (`/api/backup`). CSVs de ejemplo en la raíz (`productos_aspel.csv`, etc.).
- **Peligro**: `delete-all` es destructivo — siempre va precedido de backup.

### 1.16 Sincronización — solo ADMIN (`/sync` → `sync/page.tsx`, 1031 líneas)
- **Qué hace**: panel de los 3 modos de sync:
  - **LAN (P2P)**: UDP discovery (puerto 9876) + pull/push HTTP cada 30 s (`src/lib/lan-discovery.ts`, `lan-sync.ts`, `sync-engine.ts` — log de operaciones con LWW).
  - **Relay (internet)**: buzón central en la nube (`relay/server.js`, Express + better-sqlite3, secreto `x-sync-secret`; loops en `relay-loop.ts`, cliente en `relay-sync.ts`).
  - **Copia completa**: `/api/sync/full-db`, `/api/sync/full-db-copy`, restore `/api/sync/restore-db` (lo llama Electron al restaurar).
- **Estado**: badges `SyncStatusBadge`, `/api/sync/stats`, `/api/tailscale/status`.

### ~~1.17 Vencimientos~~ → pendiente decidir
- **Qué hace**: resumen de lotes por vencer/vencidos (`/api/stock-batches/expiry-summary`), notificaciones (`/api/notifications`). FEFO = primero vence, primero sale.
- **⚠️ HUÉRFANA**: **no está en el sidebar ni enlazada desde ninguna UI** — accesible solo tecleando la URL. Decidir: agregar al sidebar o borrar.

---

## 2. Páginas fuera del dashboard

| Ruta | Archivo | Función |
|---|---|---|
| `/login` | `src/app/login/page.tsx` | Login (NextAuth credentials, JWT) |
| `/register`, `/forgot-password`, `/reset-password` | `src/app/` | Alta y recuperación (emails de recuperación en `users.recovery_email`) |
| `/settings` | `src/app/settings/page.tsx` (936 líneas) | Config: Negocio/Apariencia, Modo conexión, Sync, Dispositivo, **Impresora**, Teléfono, **Internet Relay**, Multi-dispositivo. Usa `/api/settings`, `/api/backup`, `/api/server-info`, `/api/tailscale/status`. **NOTA: aquí falta la sección de horas de apertura de caja** (el `PUT /api/cash-opening` existe sin UI) |
| `/setup` | `src/app/setup/page.tsx` (458 líneas) | Wizard de primera ejecución: Bienvenido → Negocio → Usuario admin → Red → Listo (`/api/setup/config`) |

---

## 3. Layout global y componentes transversales

- **`src/app/layout.tsx`**: HTML raíz; `SessionProvider` → `QueryProvider` (react-query) → `RealtimeProvider` (SSE listener global) → `UpdateNotification` (auto-update Electron) → `ThemeApplier`.
- **`(dashboard)/layout.tsx`**: protege rutas por rol + **puerta de inicio de caja** (`CashOpeningModal` + bloqueo del `<main>` con `pointer-events-none opacity-40`). Banners: `DeliveryNoticeBanner`, `StockAlertBanner`. Header + Sidebar.
- **`CashOpeningModal.tsx`**: inambrable (sin X/Esc/clic-fuera). `GET /api/cash-opening` → si `required`, muestra; POST registra (`CashEntry` INCOME `cash_opening` + `users.last_cash_opening`, transacción, 409 anti-duplicado). Horas configurables en `AppSetting.cashOpenRequiredHours` (default 12).
- **`Sidebar.tsx`** (482 líneas): los 4 arrays de enlaces + botón Cerrar Turno (preview → confirm → `ShiftReport`).
- **`BarcodeScanner.tsx`** (461 líneas): cámara → ZXing; usado por POS.

---

## 4. Electron (capa de escritorio)

| Archivo | Función |
|---|---|
| `electron/main.js` | Proceso principal: ventana, servidor Next embebido (standalone), UDP discovery (:9876), sync LAN, restore-db, impresión, SSH/tailscale (`tailscale.js`), arranque de backup. |
| `electron/preload.js` | Puente IPC seguro (contextBridge). |
| `electron/init-db.js` | Crea/actualiza la BD del instalador (usuarios: debe correr migraciones nuevas también — ver §7). |
| `electron/updater.js` | Auto-update: consulta GitHub Releases (`latest.yml`); al haber versión nueva abre el navegador (no instala en silencio — Fase 3 pendiente en PLAN.md). |
| `electron/nsis/installer.nsi` | Instalador Windows alternativo al electron-builder NSIS. |
| `scripts/build-electron.js` | Orquesta: `next build` → copiar `public/` + `.next/static` al standalone → electron-builder (`--win` requiere wine en Linux; el release oficial se construye en GH Actions `release.yml` con `windows-latest`). |

---

## 5. Librerías internas (`src/lib/`) — resumen de influencia

| Lib | Uso | La usan |
|---|---|---|
| `auth.ts` | NextAuth + roles en JWT | Todas las APIs |
| `audit.ts` | `logAudit()` + retención 1 año | APIs críticas |
| `stock.ts` | FEFO, parseo `MM/YYYY` | Ventas, Pedidos, Lotes |
| `pieces.ts` | Detección `CT/(N)`, sync pieza↔caja | Productos, Pedidos |
| `loyalty.ts` | Tiers y descuentos | POS, Clientes |
| `shift.ts` | Rango del turno actual | Reportes, Sidebar |
| `tax-rule.ts` | Recargo por horario | POS, Impuestos |
| `sync-engine.ts` | Log de operaciones + LWW | Sync LAN/Relay |
| `relay-sync.ts` / `relay-loop.ts` | Cliente/loop del relay | Sync, instrumentation |
| `lan-discovery.ts` / `lan-sync.ts` | UDP + malla HTTP 30 s | instrumentation, Electron |
| `backup.ts` / `backup-loop.ts` | Respaldos JSON programados | instrumentation, settings |
| `expiry-checker.ts` | Días para vencer | Vencimientos, alertas |
| `full-db.ts` | Dump completo para sync copy | `/api/sync/full-db*` |
| `import-decode.ts` | Decodificar CSVs Aspel | Importar |
| `validations.ts` | Schemas (zod) | Auth, formularios |

---

## 6. Limpieza ejecutada (dic 2026) — ya borrado

- Legacy Express: `server.js`, `database/init.js`, HTML/CSS/JS estáticos en `public/` (dashboard, reports, index, login, styles).
- Docker: `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `MIGRATE_TO_POSTGRES.md`, `.devcontainer/`.
- ESP32: `esp32cam-firmware/` completa + API `/api/stock-batches/scan-expiry`.
- APIs muertas: `/api/pieces`, `/api/pieces/generate`, `/api/pieces/revert`, `/api/products/import-file`.
- Otros: `libtommath1_...deb`, `scripts/diagnose_csv.mjs`.
- Verificado: `tsc --noEmit` limpio y sin referencias rotas en `src/` ni `electron/`.
- **NOTA**: las referencias a `server.js` en `electron/main.js`/`init-db.js` son las del build **standalone** (`.next/standalone/server.js`) — correctas, no tocar.

### Rutas API sin UI que las consuma (verificar antes de borrar)

Estas rutas existen pero el frontend no las llama directamente (algunas las llama Electron):

| Ruta | ¿Quién la usa? | Veredicto |
|---|---|---|
| `/api/stock-batches/check-expiry` | Nadie directo (cron interno posible) | Verificar |
| `/api/sync/restore-db` | `electron/main.js` | Conservar |
| `/api/notifications/[id]/read` | Solo `read-all` se usa desde vencimientos | Consolidar o dejar (barato) |
| `/api/suppliers/[id]/products` | No llamada desde UI | Verificar si orders la usa indirectamente |

---

## 7. Guía de rediseño: CSS, colores, tipografías y flexbox

El sistema está preparado para rediseños radicales sin tocar la lógica. Los 3 puntos de palanca:

### 7.1 Colores — DOS capas

**Capa base (tokens del tema)** — `src/app/globals.css`, bloque `@theme` (Tailwind v4):
```css
@theme {
  --color-canvas: #08090a;      /* fondo general */
  --color-surface: #0f1011;     /* tarjetas */
  --color-surface-2: #191a1b;   /* inputs */
  --color-fg: #f7f8f8;          /* texto principal */
  --color-fg-muted: #8a8f98;    /* texto secundario */
  --color-line: #26282d;        /* bordes */
  --color-brand: #10b981;       /* acento de marca */
  /* ... */
}
```
Cambiar estos valores cambia TODA la app (Tailwind v4 compila las utilidades como `var(--color-*)`). No hay `tailwind.config` — todo el tema vive en este bloque.

**Capa runtime (paletas elegibles)** — `src/lib/themes.ts`:
- `PALETTES`: array de paletas (`emerald`, `azul`, `violeta`...). Cada una define `--color-primary`, `--color-ring`, `--color-accent`. Agregar una paleta = agregar un objeto al array.
- `APP_FONTS`: fuentes del sistema sin descargas (`sistema`, `moderna`, `verdana`...). Agregar una = agregar `{ id, name, stack }`.
- El usuario elige paleta/fuente en Configuración → se guarda en `AppSetting` (BD) y `localStorage('pos-theme')`.
- `src/components/ThemeApplier.tsx` aplica las variables al `<html>` con `useLayoutEffect` **antes del primer paint** (evita flash e error de hidratación).

**Regla para rediseños**: los componentes NUNCA deben usar hexdirectos ni clases Tailwind de paleta cruda (`text-red-400`, `bg-slate-800`...). Se usa una familia semántica puente con shades, definida en `globals.css` dentro de `@theme`:

| Familia | Token | Era (hex exacto conservado) |
|---|---|---|
| Grises/neutros | `ink-50…950` | slate (y gray/zinc/stone/neutral → `ink-gy/z/st/n-*`) |
| Verde OK | `ok-…` | emerald (green→`ok-g`, teal→`ok-t`, lime→`ok-l`) |
| Rojo peligro | `danger-…` | red (rose→`danger-r`) |
| Ámbar aviso | `warn-…` | amber (orange→`warn-o`, yellow→`warn-y`) |
| Azul info | `info-…` | sky (blue→`info-b`, cyan→`info-c`) |
| Morado acento | `accent2-…` | purple (violet→`accent2-v`, fuchsia→`accent2-f`, pink→`accent2-p`) |

Ejemplos: `text-red-400` → `text-danger-400` · `bg-slate-800/50` → `bg-ink-800/50` · `text-amber-300` → `text-warn-300`. Las opacidades (`/50`) y prefijos (`hover:`, `lg:`) se conservan igual. Los hex son EXACTAMENTE los de la paleta Tailwind original (reemplazo 1:1, cero cambio visual verificado con capturas). La fuente minoritaria existe porque amber≠orange en el mismo shade — por eso `warn-400`=#fbbf24 (amber) pero `warn-o-400`=#fb923c (orange).

Para un rediseño brutal: cambia los hex de estas familias (o sus tokens base `canvas/surface/fg/line`) y toda la app se repinta. Las paletas elegibles (`PALETTES`) solo tocan `primary/ring/accent`; las familias cubren todo lo demás.

### 7.2 Tipografías

- Definidas SOLO en `APP_FONTS` (themes.ts) como `stack` de fuentes del sistema. No hay `@font-face` ni Google Fonts (offline primero).
- El `@theme` de globals.css puede definir `--font-sans` base; la fuente elegida la sobreescribe en runtime.

### 7.3 Responsividad / layout (flexbox)

- Framework: **Tailwind v4**, utility-first. Patrón del shell (`(dashboard)/layout.tsx`):
  ```html
  <div class="flex min-h-screen bg-slate-900">     ← fila: sidebar + contenido
    <Sidebar />                                     ← ancho fijo
    <div class="flex flex-1 flex-col">              ← columna: header + main
      <Header />
      <main class="flex-1 overflow-y-auto p-4 lg:p-6">  ← único scroll
  ```
- Convenciones del proyecto: `flex flex-wrap gap-4` para grids de tarjetas responsivas (se apilan solas), `items-center justify-between` en headers, `overflow-x-auto` para tablas, breakpoints `lg:` para pantallas grandes.
- Los componentes shadcn (`src/components/ui/`) ya son flex-safe; un rediseño brutal = reescribir clases de layout en las páginas, sin tocar APIs.

---

## 8. Formato del CSV de importación (Aspel)

Delimitador: **pipe `|`** (no coma). Header obligatorio en la primera línea. Codificación UTF-8. Se editan a mano sin miedo: el importador (`/api/import/preview` → `/api/import/execute`) valida y muestra vista previa antes de aplicar.

**`productos_aspel.csv`** (el principal):
```
nombre|codigo_barras|precio|costo|existencia|stock_minimo|departamento|linea
LARITOL D LORATADINA SOL 60 ML.|7502009741784|66.0|33.06|2|2|04|01
```
- `nombre`: texto libre (el patrón `CT/(N)` al final lo convierte en caja con N piezas — ver §1.3).
- `codigo_barras`: EAN/UPC o código interno (acepta alfanumérico, ej. `AZUCAR MEDIO K.`).
- `precio`/`costo`: decimales con punto. `existencia`/`stock_minimo`: enteros.
- `departamento`/`linea`: código (ej. `04`) — debe existir en los otros dos CSV.

**`departamentos_aspel.csv`** / **`lineas_aspel.csv`**:
```
codigo|nombre
01|NADRO
```
Los archivos viven en la raíz del repo como plantillas de ejemplo; la importación real se sube por la UI (Importar Datos) o corre por script con `scripts/import_aspel.mjs`.

---

## 9. Dónde tocar para cada tipo de cambio

| Quiero cambiar... | Voy a... |
|---|---|
| El flujo de cobro del POS | `pos/page.tsx` (checkout) + `/api/sales/route.ts` |
| Cómo se calcula stock | `src/lib/stock.ts` + `/api/products/[id]/stock` |
| La pieza/caja de un producto | `src/lib/pieces.ts` + `/api/products/[id]/route.ts` |
| Impuestos (multi-regla) | `src/lib/tax-rule.ts` + `/api/tax/*` + `taxes/page.tsx` (tarjetas colapsables) |
| La puerta de caja (horas, textos) | `CashOpeningModal.tsx` + `/api/cash-opening/route.ts` + **UI de horas en `/admin`** |
| Cortes de turno | `src/lib/shift.ts` + `/api/shift-reports/route.ts` + botón en `Sidebar.tsx` |
| Sync LAN | `src/lib/sync-engine.ts` + `lan-sync.ts` + `electron/main.js` |
| Sync por internet | `src/lib/relay-sync.ts` + `relay-loop.ts` + `relay/server.js` |
| Auto-update | `electron/updater.js` (Fase 3 de PLAN.md: hacerlo silencioso con electron-updater) |
| Roles/permisos | `src/lib/roles.ts` + gate en `(dashboard)/layout.tsx` + arrays del `Sidebar.tsx` |
| Apariencia/tokens | `src/app/globals.css` + `src/lib/themes.ts` + `settings/page.tsx` |
| Impresión de tickets | `/api/print/ticket/route.ts` (ESC/POS) + `settings/page.tsx` (sección Impresora) |
| Migraciones de BD | Crear `prisma/migrations/<fecha>_<nombre>/migration.sql` + `prisma migrate resolve --applied` en dev si el schema ya coincide |

---

## 12. Bitácora de rediseño (regla del proyecto: TODO cambio visual se registra aquí)

> **Regla permanente**: cada cambio de diseño/estilo/UI debe añadir una línea a esta bitácora con fecha y alcance. La skill `pos-workflow-checklist` lo recuerda en cada sesión.

### 2026-12-21 — Automatizaciones de pedidos: bucle con catch-up, continuidad de días y cajas correctas (en main; sin release)
**Qué**: `src/lib/automation-loop.ts` nuevo: revisa cada 10 min y al arrancar (catch-up) los disparadores `schedule` (día de semana + hora), `low_stock` (diario a hora) y `visit` (frecuencia + excepciones del calendario); idempotencia por `runKey = automationId:YYYY-MM-DD`; se inicia en `instrumentation.ts`. `order-automation.ts`: `orderQuantity` (cajas si el producto se pide por caja; antes se guardaba en PIEZAS y multiplicaba el pedido por `unitsPerBox`), `computeRangeContinuity` (si el último pedido es más viejo que la ventana de 30 días, la ventana se extiende hasta el instante exacto en que terminó: no se pierde ni un día), `nextScheduledRun`, `lastScheduledOccurrence`, `isScheduleDue`. `supplier-sales.ts` nuevo: la lógica de ventas/reembolsos/piezas/cajas del formulario manual, compartida con la automatización. `order-automation-server.ts`: ventas con `getSupplierSales`, "en camino" descuenta `receivedQuantity` de pedidos parciales, proveedor efectivo por línea primaria (no se caen líneas), al sumar a un pedido abierto hoy actualiza la línea existente en vez de duplicarla, `notify_only` sí notifica (`notify("order.suggested")`), actualiza `lastOrderRange_<sid>` al crear (continuidad manual↔automático) y registra auditoría. API de automatizaciones acepta `schedule.dayOfWeek/time`, `config.windowDays` y `catchUpOnBoot`; `orderautomation` viaja en `sync-engine`. Ventana `/automatizaciones`: día/hora, ventana de días, catch-up y propuesta con la ventana usada y cajas legibles.
**Verificado**: `tsc` limpio; 14 pruebas de `order-automation` (114 en total); E2E real: crear automatización semanal lunes 08:00 para proveedor 105, dry-run → 64 líneas, ventana 30 días desde 2026-11-22 (último pedido hace 12 días), ejecutar → Pedido #263 source automation con cajas en cantidad 1 (Electrolit 12 pzas), segundo intento hoy → skipped; `tick("boot")` sobre copia de la BD crea pedido y el siguiente tick no duplica.

### 2026-12-15 — Electron: acción «Reparar interfaz» en la bandeja y purga que incluye localStorage/IndexedDB (en main)
**Qué**: el menú de la bandeja gana «Reparar interfaz (borrar caché y sesión)», que llama a `clearCache()` + `clearStorageData({cachestorage, serviceworkers, shadercache, filesystem, localstorage, indexeddb, cookies})`, recarga la ventana y lo anota en `server.log` como `[reparar]`. La purga por cambio de versión (`purgeStaleCaches`) ahora también borra `localstorage` e `indexeddb` (antes solo cachés, así que un localStorage/IndexedDB viejo sobrevivía a la actualización); las cookies se siguen conservando ahí para no cerrar la sesión.
**Motivo**: reporte del usuario en Windows: la app falla al abrir en Electron y en su perfil habitual de Chrome, pero funciona en incógnito y en navegadores nuevos → estado del perfil de Chromium (caché/almacenes viejos). Esta acción lo limpia sin tocar `pos.db`.
**Verificado**: `node --check electron/main.js`. **Publicado**: release `v0.9.60` con `POS-System-Setup-0.9.60.exe` (206 MB) y `latest.yml`; CI de main en verde. El usuario confirmó que borrar cookies/caché en Chrome le devolvió el acceso, así que el diagnóstico de perfil de Chromium sucio se sostiene.

### 2026-12-15 — Verificación del contenido del instalador v0.9.59 publicado (en main)
**Qué**: se descargó el asset `POS-System-Setup-0.9.59.exe` (207 MB) y se abrió con 7z: el NSIS trae `$PLUGINSDIR/app-64.7z` y dentro está `resources/standalone/` **plano** (`server.js` en la raíz, `whatsapp-bridge/server.mjs`, `.next/static/chunks/*`), con `node_modules/@prisma/client-2c3a283f134fdcb6` y `.next/node_modules/@prisma/client-2c3a283f134fdcb6` **completos** (`package.json` + `index.js` dentro) y `resources/app.asar` (373 MB) que contiene `resolveServerDir`.
**Lectura**: el paquete de Windows quedó con el layout plano que el `SERVER_DIR` viejo ya encontraba, pero con los módulos `@prisma/client-<hash>` que antes faltaban; el arreglo de `resolveServerDir` queda en el binario para el caso con subcarpeta (que sí aparece en el build `--linux dir`). No se puede ejecutar aquí: falta la prueba en Windows.
**Comandos**: `gh release download v0.9.59 -p 'POS-System-Setup-0.9.59.exe' -D /tmp/rel`; `7z x ... '$PLUGINSDIR/app-64.7z'`; `7z l app-64.7z | grep standalone`.

### 2026-12-15 — Release v0.9.59: `release.yml` inválido impedía publicar (en main)
**Qué**: desde `fa3fd5d9` (puente Baileys) el paso nuevo de `release.yml` quedó con 1 espacio de indentación en vez de 6 → YAML inválido → el workflow «Build & Release POS System» fallaba en 0 s en cada push y ningún tag producía instalador. Se re-indentó el paso (`Install WhatsApp bridge dependencies`), se validó con `yaml.safe_load`, se borró y re-apuntó el tag `v0.9.59` al commit del arreglo.
**Verificado**: `Build & Release POS System` en `windows-latest` terminó en 5m38s con éxito; release v0.9.59 publicado con `POS-System-Setup-0.9.59.exe` (206 MB) y `latest.yml`; CI de `main` en verde.
**Falta**: probar ese `.exe` en Windows (el usuario); no se puede ejecutar aquí.

### 2026-12-15 — POS: selección de línea en el carrito, `Supr` quita y `+`/`−` cambian cantidad (idea 13, en main; sin release)
**Qué**: al pulsar una línea del carrito queda seleccionada (anillo del color de marca). Con una línea seleccionada y sin cobro/ticket abiertos: `Supr` la quita; `+` sube la cantidad (respeta el tope de stock igual que el botón) y `−` la baja o la quita si era 1. La barra de pistas añade `Supr quitar` y `+/− cantidad`.
**Verificado**: `tsc` limpio, build; humo con sesión `/pos`, `/products`, `/descuentos`, `/mensajes` → 200. **Verificado en navegador real** (Playwright + Chromium, `/tmp/pos_ui_keys.js` sobre el standalone en :3178): tras registrar el «Inicio de caja» que la app pide al primer uso del día, buscar «Jabon UI» y agregarlo deja 1 línea; `+` la sube de 1 a 2; `Supr` con la línea seleccionada la quita (0 líneas); la pista `Supr` está visible; sin errores JS.
**Observación de fricción (no es error)**: `/pos` bloquea la venta con el diálogo modal «Inicio de caja — Debes registrar la apertura para usar el sistema… Se te pedirá de nuevo cada 12 horas». Se comprobó en el historial (`fa975758 release: 0.8.5 — puerta de inicio de caja obligatoria`) que esa puerta ya existía antes de 0.8.9, así que **no** es fricción nueva de la última versión.
**Pendiente del doc**: `Ctrl+S`, `F8` (cierre de turno: falta ventana y API) y acciones de productos/clientes en la paleta.

### 2026-12-15 — Inventario: el chip de vista queda en la URL (`?vista=`) (idea 11, en main; sin release)
**Qué**: en `/products`, los chips llaman a `applyQuick(k)`, que aplica los filtros y escribe `?vista=all|active|inactive|low|out` con `history.replaceState`; al montar la página se lee ese parámetro y se aplican los mismos filtros, así que recargar o compartir el enlace conserva la vista.
**Pendiente del doc**: panel lateral por producto con pestañas, selección múltiple en la tabla y columna de rotación.
**Verificado**: `tsc` limpio, build; suite completa `222 passed` (222).

### 2026-12-15 — Inventario: chips de filtro con contador (idea 11, en main; sin release)
**Qué**: `GET /api/products/counts` devuelve `total`, `active`, `inactive`, `lowStock` (activos con `stock <= minStock`) y `outOfStock` (activos con `stock <= 0`). En `/products` hay una fila de chips Todos / Activos / Inactivos / Stock bajo / Sin stock con su contador, que ajustan los filtros existentes (`active`, `lowStock`, `stockMin=stockMax=0`) y recargan la lista.
**Pendiente del doc**: escribir el filtro en la URL (hoy solo estado local), panel lateral por producto con pestañas, selección múltiple y columna de rotación.
**Verificado**: `tsc` limpio, build; E2E con 5 productos (2 normales, 1 bajo, 1 sin stock, 1 inactivo): counts `{total:5,active:4,inactive:1,lowStock:2,outOfStock:1}`; `active=true`→4, `active=false`→1, `lowStock=true`→2 (`Bajo stock`, `Sin stock`), `stockMax=0&stockMin=0`→1 (`Sin stock`), `active=all`→5.

### 2026-12-15 — Causa raíz del «no abre» en la app empaquetada: el standalone viene en subcarpeta (en main; sin release)
**Qué**: `electron/main.js` asumía `SERVER_DIR = standalone/` con `server.js` directo. El build de Next 16 de este repo deja `.next/standalone/pos-system/server.js`, así que en el paquete `SERVER_SCRIPT` no existía: la app mostraba «Instalación incompleta: Falta el servidor (standalone/server.js)» y no arrancaba (o el hijo salía al instante). Se añadió `resolveServerDir(base)`: usa `base` si tiene `server.js` y, si no, el primer subdirectorio que lo tenga (sirve para `.next/standalone` y para `resources/standalone`).
**Verificado**: con `xvfb-run` y Electron reales, `electron . --user-data-dir=/tmp/edata2` → `[wait] Esperando servidor en http://127.0.0.1:3004`, `[db] [init-db] BD nueva · migraciones procesadas: 42 · errores: 0`, `LISTEN 0.0.0.0:3004`, `GET /login` → **200**, ventana conectada por SSE (`[SSE] Client connected`). Los únicos errores del log son de GPU de Xvfb (esperados sin GPU). Antes del arreglo, la misma prueba dejaba el puerto 3004 sin escuchar y el log sin servidor.
**Verificado en el paquete real**: `npx electron-builder --linux dir` → `dist-electron/linux-unpacked/resources/standalone/pos-system/` (misma forma que lleva el NSIS de Windows, con `node_modules/@prisma/client-2b073d25a559b8be` y `whatsapp-bridge`). Al ejecutar `dist-electron/linux-unpacked/pos-system-new --user-data-dir=/tmp/pkgdata`: `[integrity] OK`, `[db:out] [init-db] BD nueva · migraciones procesadas: 42 · errores: 0`, `[wait] Esperando servidor en http://127.0.0.1:3005`, `[load] OK`, `[SSE] Client connected`, `GET /login` → **200**; únicos errores del log: GPU de Xvfb.
**Pendiente**: abrir el `.exe` en Windows (no disponible aquí); el paquete de Windows lleva la misma carpeta `resources/standalone/pos-system` y el resolvedor la encuentra. No se probó el puente de WhatsApp dentro del paquete (sí su ruta: `resources/standalone/pos-system/whatsapp-bridge/server.mjs` existe).

### 2026-12-15 — Puente de WhatsApp: sin ventana de consola y sin bucle de relanzamientos (Windows, en main; sin release)
**Qué**: `spawn` del puente en `src/lib/whatsapp/bridge.ts` ahora lleva `windowsHide: true` (no debe abrir una consola encima del POS). Se añadió enfriamiento (`failUntil`): si no se encuentra `whatsapp-bridge/server.mjs` no se reintenta en 5 min; si el hijo no anuncia puerto, 60 s; si el hijo sale, 30 s. Antes el bucle de entrantes (cada 6 s) volvía a lanzar el hijo en cada tick cuando el canal estaba activo y el puente fallaba.
**Verificado**: `tsc` limpio, 148 pruebas, build; standalone copiado a `/tmp/t3` sin la carpeta del puente: `GET /api/whatsapp?qr=1` → `{'connected': False, 'error': 'No se encontró whatsapp-bridge/server.mjs'}` en 24 ms y la segunda llamada en 23 ms (antes habría intentado spawnear); sin errores en el log del servidor.

### 2026-12-15 — POS: `N` nueva venta y barra de pistas (idea 13, en main; sin release)
**Qué**: en `/pos`, `N` (fuera de campos de texto, sin cobro ni ticket abiertos) inicia una venta nueva con confirmación si hay carrito, o enfoca la búsqueda si está vacío. Al pie del POS se añadió la barra de pistas `F2 buscar · F3 cobrar · N nueva venta · Esc limpiar búsqueda`.
**Pendiente del doc**: `Ctrl+S`, `Del` (quitar línea seleccionada), `+`/`−` sobre la línea seleccionada y `F8` (cierre de turno: no existe aún la ventana/API de cierre en el repo); acciones de productos/clientes en la paleta.
**Verificado**: `tsc` limpio, build; humo con sesión: `/pos`, `/products`, `/descuentos`, `/mensajes` responden 200 y el log del servidor no trae errores.

### 2026-12-15 — Descuentos: casilla `cashierAllowed` y previo con rol (idea 9, en main; sin release)
**Qué**: en `/descuentos`, el alta de regla gana la casilla «Cajeros pueden aplicarla» (viaja como `cashierAllowed`) y la lista marca «· solo admin» cuando está desmarcada. `POST /api/pricing/preview` pasa el rol de la sesión al motor, así que el previo del POS ya coincide con lo que se cobra (antes un cajero veía el descuento de una regla que el cobro le iba a omitir).
**Pendiente del doc**: `requireAdminPin` real, simulador con margen y generador de códigos en la UI.
**Verificado**: `tsc` limpio, build; E2E: preview como ADMIN `subtotal 200, descuento 40, total 160, reglas ['20% solo admin']`; como CAJERA `descuento 0, total 200, reglas []`; las cuatro ventas de la prueba anterior siguen igual.

### 2026-12-15 — Descuentos por rol: `cashierAllowed` y tope de descuento manual (idea 9, en main; sin release)
**Qué**: `DiscountRule.cashierAllowed` (migración `20261215233000_discount_cashier`; la columna debe ir en camelCase porque este modelo no usa `@map` y si no Prisma pide redefinir la tabla). `PricingContext.role`: un CASHIER no recibe reglas con `cashierAllowed=false`. `POST /api/sales` pasa el rol y aplica el tope global `pos.maxManualDiscountPercent` (AppSetting, 15 % por defecto) al descuento manual que no viene del motor: si un no-ADMIN manda un `discountTotal` mayor, responde 400 «descuento manual de $X supera el tope de 15 % ($Y) para tu rol; pide autorización a un administrador». La API de descuentos acepta y guarda `cashierAllowed` al crear y editar.
**Pendiente del doc**: `requireAdminPin` real (hoy se rechaza, no se pide PIN), casilla en la UI de `/descuentos`, y pasar el rol a `/api/pricing/preview` para que el previo coincida con el cobro.
**Verificado**: `tsc` limpio; 148 pruebas; build; drift OK; E2E: regla 20 % con `cashierAllowed=false` → ADMIN paga 160 (desc 40) y CAJERA paga 200 (regla omitida); CAJERA con descuento manual 20 → 180; con 50 → 400 con el mensaje del tope.

### 2026-12-15 — Filtros y detalle en la bitácora de Mensajes (idea 8.6, en main; sin release)
**Qué**: `GET /api/messages` acepta `channel` (whatsapp|email) y `result` (ok|error) y devuelve además `total` y `errors`. En `/mensajes` → Mensajes hay chips Todos / Enviados / Con error / WhatsApp / Correo que recargan con el filtro, y al pulsar un mensaje se despliega el texto completo (con aviso «No hay mensajes con este filtro» cuando queda vacío).
**Pendiente del doc**: «reintentar fallidos» desde la bitácora (hoy los reintentos son por campaña) y panel lateral con conexión del puente y cuota; los mensajes de campaña no guardan `recipientId` para saber a quién reenviar.
**Verificado**: `tsc` limpio, build; E2E con 4 filas insertadas: sin filtro `total 4, errors 1`; `?result=error` → 1; `?result=ok` → 3; `?channel=email` → 1; `?channel=whatsapp&result=ok` → 2.

### 2026-12-15 — Cola de 24 h para avisos de WhatsApp si el puente está caído (§5.4, en main; sin release)
**Qué**: modelo `NotificationQueue` (migración `20261215230000_notification_queue`) y `src/lib/notify-queue.ts`: `enqueueNotification(event, phone, text)` (caduca a las 24 h) y `flushNotificationQueue` (borra caducados, máx. 20 por ciclo, máx. 10 intentos, corta el lote si el puente no está conectado). `notify()` encola cada teléfono cuyo `bridgeSend` falla; bucle `startNotifyQueueLoop` cada 60 s desde `instrumentation.ts`.
**Pendiente del doc**: avisar en la UI que hay avisos en cola (hoy solo se ve en la tabla) y reintentar también los de campañas si se quiere la misma garantía.
**Verificado**: `tsc` limpio; build; E2E: regla `order.created → whatsapp`, canal activo sin sesión vinculada, pedido creado → `notification_queue (1,'order.created','5215533333333',0,'🧾 Pedido #1 — Prov Cola…',None)`; tras un ciclo de 60 s `attempts=1, last_error='WhatsApp no conectado'`; al forzar `expires_at=1`, el siguiente ciclo la borra (`count=0`).

### 2026-12-15 — Guardia de arranque para los módulos externos de Prisma en Electron (en main; sin release)
**Qué**: `verifyStandaloneIntegrity()` en `electron/main.js` ahora lee los chunks (`.next/static/chunks` y `.next/server/chunks`), extrae los `@prisma/client-<hash>` que el servidor pide y comprueba que existan en `node_modules/@prisma/<hash>/package.json`; si faltan, la app muestra el mensaje claro de instalación incompleta en vez de abrirse en blanco. El `postbuild` ya corre `prepare-standalone.js`, así que CI incluirá los externos y romperá el build si faltan.
**Verificado**: con el standalone copiado a `/tmp/testapp2`: `{ok:true,problems:[]}`; al quitar a mano `node_modules/@prisma/client-2b073d25a559b8be` → `{ok:false,problems:["Faltan módulos externos de Prisma en el paquete (client-2b073d25a559b8be)."]}`; `node --check electron/main.js` OK.
**Pendiente**: ejecutar el `.exe` real en Windows (esta máquina es Linux, sin wine).

### 2026-12-15 — «Reenviar aviso» en el banner de llegada y puente fuera del repo (idea 7.3, en main; sin release)
**Qué**: `notifyDeliveryNoticeById(id)` en `delivery-notice-wa.ts` reenvía (o envía por primera vez) el aviso de una notificación: valida canal activo y teléfono, manda por el puente, escribe `MessageLog` y sella `channel=whatsapp`/`sentAt`. `POST /api/delivery-notices/[id]/notify` (con sesión) la expone y el banner `DeliveryNoticeBanner` gana el botón «Reenviar aviso» con su toast. Además se verificó el empaquetado con puente: copia del standalone fuera del repo (`/tmp/testapp2`, con `whatsapp-bridge/`), arranque, `GET /api/whatsapp?qr=1` lanza el hijo y devuelve `port: 36799`, `hasQr: true`, QR de 277 caracteres y PNG; el proceso hijo queda como `<node> /tmp/testapp2/whatsapp-bridge/server.mjs`. En Electron el `cwd` del servidor es `resources/standalone`, que es justo donde `bridge.ts` busca `whatsapp-bridge/server.mjs`.
**Pendiente**: probar el `.exe` real en Windows; la cola de 24 h de avisos si el puente está caído.
**Verificado**: E2E con un aviso insertado: canal desactivado → 400 «El canal de WhatsApp está desactivado»; canal activo sin sesión vinculada → 400 «WhatsApp no conectado» con `message_logs` `('••••7777','error','Hola Ana, tu producto Jabon ×2 ya llegó…')`; sin sesión → 401.

### 2026-12-15 — Arranque fuera del repo: faltaban los módulos externos con hash de Next en el paquete (en main; sin release)
**Qué**: al copiar `.next/standalone/pos-system` a otra carpeta y arrancarlo, el servidor moría con `Failed to load external module @prisma/client-<hash>: Cannot find module` y el login daba 500. Causa: Next 16 deja los externos como symlinks en `.next/node_modules/@prisma/client-<hash>` y `sharp-<hash>` (apuntan a `node_modules` del repo) y `prepare-standalone.js` no los copiaba; en el repo funcionaba por resolución de Node hacia arriba, pero el paquete (`extraResources: .next/standalone`) sale sin ellos. Ahora `prepare-standalone.js` los copia dereferenciados al `node_modules` del standalone y **rompe el build** si falta alguno. Verificado también que `init-db` reconcilia una BD vieja (se le quitaron `whatsapp_phone`, `campaigns`, `message_logs`, `message_templates`, `campaign_recipients`, `sale_discounts` y sus filas de migración): 40 migraciones, 0 errores y todo restaurado.
**Pendiente**: probar el `.exe` real de Windows y revisar si en la app empaquetada el puente de WhatsApp se lanza bien cuando `whatsapp-bridge/` sí está presente (la prueba fuera del repo se hizo sin la carpeta del puente: arrancó, login 200, loops de WhatsApp/campañas activos).
**Verificado**: copia a `/tmp/testapp` sin `whatsapp-bridge` → `login:200`, `api/auth/csrf:200`, `[whatsapp] loop de entrantes iniciado` y `[campaigns] bucle de envío iniciado` sin errores; E2E de descuentos en el repo sigue igual (160/40).

### 2026-12-15 — El cobro usa el motor de descuentos y guarda SaleDiscount/cupon (idea 9, en main; sin release)
**Qué**: `saleSchema` acepta `couponCode` (máx. 40). En `POST /api/sales`, dentro de la transacción, se llama `priceCart` con las líneas reales (precio con impuesto si aplica, costo, departamento, proveedor), las reglas activas (`loadRulesForPricing`), el tier y `purchaseCount` del cliente y el nombre del método de pago; si el motor aplica reglas su descuento manda sobre el `discountTotal` del cliente y se crean filas `SaleDiscount` (ruleId, nombre, tipo, monto, base, scopeRef); si no hay reglas se respeta el descuento que manda el POS. `Sale.couponCode` se guarda en mayúsculas. En `/pos`, el diálogo de cobro tiene campo «Cupón (opcional)» que viaja como `couponCode`.
**Pendiente del doc**: `cashierAllowed`/`maxManualDiscountPercent` en el cobro, simulador con margen y generador de códigos en la UI de descuentos, y mostrar el desglose de descuentos en el ticket reimpreso si no venía ya.
**Verificado**: `tsc` limpio, build; E2E: sin reglas la venta de $200 con descuento 10 del cliente queda en 190/10; al crear «20% mostrador» la venta de $200 (cliente mandaba 0) queda en **total 160, discountTotal 40** y `sale_discounts` registra `(2, 1, '20% mostrador', 'percent', 40.0)`.

### 2026-12-15 — Imagen de campaña con modelo configurado y pieza con canvas (idea 8.5, en main; sin release)
**Qué**: `AiConfig.imageModel` (opcional, enmascarado como el resto; campo nuevo en `/admin/ia` con nota de que vacío = canvas). `src/lib/agent/image.ts`: `campaignPrompt` (prompt de producto sin texto, porque el texto lo compone el canvas) y `generateCampaignImage` que llama `POST {baseUrl}/images/generations` con `{model: imageModel, prompt, size: "1024x1024", n: 1, response_format: "b64_json"}` (acepta también `url`), timeout 60 s, guarda PNG en `public/campaigns/` y devuelve la ruta pública. `POST /api/campaigns/[id]/image`: sin `imageModel` o agente apagado → `409 {needsCanvas:true}`; con modelo → guarda y llena `Campaign.mediaPath`. En `/mensajes` → Campañas, botón «Generar imagen»: si el servidor pide canvas, el navegador dibuja una pieza 1080×1080 (título, texto sin variables, «Te esperamos») y la descarga como PNG; si hay imagen, el botón pasa a «Ver imagen».
**Pendiente del doc**: enviar la imagen como adjunto en el mensaje (hoy se genera y se ve, pero `bridgeSend` manda sólo texto) y foto real del producto en la pieza de canvas.
**Verificado**: `tsc` limpio, build; E2E con proveedor falso de imágenes: sin `imageModel` → 409 `needsCanvas`; tras configurar `baseUrl/apiKey/model/imageModel` → 200 `{ok:true, mediaPath:"/campaigns/liquidar-detergente-….png"}` y el archivo de 70 bytes queda en `public/campaigns` del standalone.

### 2026-12-15 — «Clientes pidiendo» en el alta de pedido (idea 7.3.2, en main; sin release)
**Qué**: `GET /api/orders/customer-demands?supplierId=N` (con sesión) agrupa por cliente los `CustomerWishlistItem` de los últimos 90 días cuyo producto vende el proveedor (por `product_lines` **o** por el `products.supplier_id` heredado), con cantidad pedida y stock actual. En el alta de pedido de `/orders`, un panel plegable «Clientes pidiendo estos productos (N)» aparece al elegir proveedor; cada chip «producto ×N · sumar» suma esa cantidad a `quantities` y añade la línea «Cliente: X (avisar)» a las notas, como pide el documento.
**Pendiente del doc**: «añadir a este pedido» no crea todavía una línea con nota propia por producto (la nota va a nivel de pedido), y falta el botón «Reenviar aviso» en el banner de avisos de llegada.
**Verificado**: `tsc` limpio, build; E2E: cliente agrega a wishlist (201) y el panel la devuelve («Sofía Pérez 5215566666666 [('Paracetamol 500 mg', 2, 0)]»), otro proveedor devuelve 0, sin sesión → 401. Detectado en la prueba que el alta de productos con proveedor sólo llena `products.supplier_id`: el endpoint ahora cubre ambos caminos.

### 2026-12-15 — Consulta de existencias por WhatsApp para clientes registrados (idea 7.4, en main; sin release)
**Qué**: `src/lib/whatsapp/catalog.ts` puro: `normalizeText`, `similarity` (trigramas de Dice), `queryFromQuestion` (quita saludos y palabras de pregunta), `looksLikeStockQuestion`, `searchCatalog` (coincidencia exacta/parcial + trigramas, umbral 0.34, excluye inactivos). En `inbound.ts`: el orden de resolución ahora es STOP → empleado con número vinculado → **cliente registrado por teléfono** (aunque no esté en la allowlist, §7.4) → número permitido; `handleCustomerMessage` responde «Sí hay: X — $precio» (con `(N disponibles)` sólo si `whatsapp.config.stockDetail`), si está agotado guarda una oferta de aviso y «SÍ» crea `CustomerWishlistItem` (notas «vía WhatsApp»), sella `whatsappVerifiedAt` en el primer contacto y para preguntas libres usa el agente con rol nuevo `CUSTOMER` (sólo `buscar_producto` y `stock_bajo`, sin costos ni ventas). `whatsapp.config.stockDetail` en API y casilla en `/admin/whatsapp`.
**Pendiente del doc**: `WhatsappContact(phoneHash, customerId)` formal (hoy el hash sólo vive en `AgentConversation.phoneHash`), «clientes pidiendo» en el pedido, reenviar aviso desde el banner, salvaguarda médica en el prompt del agente de clientes.
**Verificado**: `tsc` limpio; 3 pruebas nuevas de catálogo (145 en total, incluido el error de dedo «paraacetamol» y «no inventa»); build; E2E: clienta registrada fuera de la allowlist → «Sí hay: Paracetamol 500 mg — $45.00.»; con `stockDetail` → «(12 disponibles)»; agotado → oferta, «sí» → wishlist `(2, 'Ibuprofeno 400 mg', 'vía WhatsApp')` y `whatsapp_verified_at` puesto; producto inexistente → «No encontré «llantas tractor»…».

### 2026-12-15 — Consentimiento de marketing, baja por STOP y aviso de llegada por WhatsApp (ideas 7.2 y 7.3, en main; sin release)
**Qué**: `POST /api/customers/[id]/consent` (ADMIN) registra o retira `marketingOptIn` con fuente (`venta|whatsapp|manual`), `marketingOptInAt`, `marketingOptOutAt` y auditoría. En `handleIncoming`, antes de los comandos: «STOP», «baja», «salir» o «no gracias» buscan al cliente por los últimos 10 dígitos del teléfono, le ponen `marketingOptIn=false` y `marketingOptOutAt` y confirman; si el número no es cliente, responde que no tiene promociones activas. `src/lib/delivery-notice-wa.ts`: al recibir un pedido, por cada `DeliveryNotice` pendiente con teléfono y canal activo manda «tu producto … ya llegó, te lo apartamos 48 h», escribe `MessageLog` y marca `channel=whatsapp`, `sentAt`; sin puente no toca el aviso y no bloquea la recepción. La pestaña de wishlist en `/customers` ya existía (se verificó, no se duplicó).
**Pendiente del doc**: «clientes pidiendo» en el pedido (panel lateral con productos del proveedor pedidos en 90 días y «añadir a este pedido»), reenviar aviso desde el banner, consulta de existencias por WhatsApp para clientes registrados (7.4) y `stockDetail`.
**Verificado**: `tsc` limpio, build; E2E: consentimiento por API (optIn true, fuente venta), «STOP» desde el número de la clienta → confirmación y `opt_in=0` con `opt_out_at` puesto, retiro por API deja `optOutAt`, número fuera de la allowlist sigue en silencio.

### 2026-12-15 — Ejecución de campañas: segmento, destinatarios, envío con ventana y bitácora (idea 8 ejecución, en main; sin release)
**Qué**: `src/lib/campaigns.ts`: `segmentWhere` (siempre exige `marketingOptIn`, teléfono no vacío y cliente activo; inactivos por días, compradores de producto o departamento), `audienceCounts` (alcanzables / con teléfono / con consentimiento / excluidos), `renderTemplate` (`{{nombre}}`, `{{negocio}}`, `{{producto}}`, `{{precio}}`, `{{fecha}}`; lo desconocido se deja visible), `inSendWindow` (ventana local, cruza medianoche), `setCampaignStatus` (launch crea destinatarios sólo del segmento con consentimiento y sin duplicar —SQLite no tiene `skipDuplicates`, se filtra a mano—; pause; resume sin reenviar; cancel; retry sólo fallidos), `processCampaigns` (por ciclo: ventana horaria, tope diario, lote máximo 25, omite sin consentimiento → `opted_out`, envía por el puente, escribe `MessageLog` con teléfono enmascarado y marca `sent`/`failed`; si no hay puente corta y queda para el siguiente ciclo; termina en `done` cuando no queda pendiente) y `startCampaignLoop` cada 30 s desde `instrumentation.ts`. API `GET/POST /api/campaigns/[id]` (detalle + conteos y acciones) y `GET /api/campaigns` con `recipientStats`. En `/mensajes` → Campañas: barra de enviados, «Ver alcance», Lanzar/Reanudar, Pausar, Reintentar fallidos y Cancelar, con confirmación al lanzar.
**Pendiente del doc**: plantillas semilla y editor de segmento con conteo en vivo, filtros y detalle en la pestaña Mensajes, «Reanudar» tras terminar, imágenes de campaña (8.5), atribución de ventas por `Sale.campaignId` en reportes y aviso de llegada al recibir pedido (7.3).
**Verificado**: `tsc` limpio; 2 pruebas nuevas (140 en total: ventana horaria y plantilla); build; E2E: alcance «3 alcanzables · 3 con teléfono · 2 con consentimiento · 1 excluido», lanzar deja 2 destinatarios pendientes (el tercero sin opt-in no entra), pausar/reanudar responde, tras un ciclo del bucle quedan `failed:1, pending:1` con 1 `MessageLog` (`error`, teléfono `••••1111`, texto con nombre real), «reintentar fallidos» devuelve los 2 a pendiente.

### 2026-12-15 — Motor de propuestas de promoción y ventana /mensajes (ideas 7.5 y 8.4, en main; sin release)
**Qué**: `src/lib/promo-engine.ts` puro con cinco detectores: caducidad FEFO (d% = 100×(1−días/60)×0.5 acotado 10–50), baja rotación (cobertura > 2× la deseada; d% = 1−deseada/cobertura acotado 5–40), capital parado (sin venta en 60 días: 2×1 si precio < $50, si no liquidación 25 %), clientes inactivos (≥10) y opción manual; todos respetan `maxDiscountForMargin` (costo + margen mínimo) y devuelven motivo, cifras, margen antes/después, urgencia y audiencia sugerida; `simulateElasticity` (supuesto e=1.5 etiquetado). `promo-data.ts` alimenta el motor con venta media de 30 días, último día con venta (SQL crudo; SQLite devuelve bigint), lotes por vencer y clientes inactivos. Tablas `MessageTemplate`, `Campaign`, `CampaignRecipient`, `MessageLog`; `Customer.marketingOptIn/At/Source`, `marketingOptOutAt`, `whatsappVerifiedAt`; `DeliveryNotice.channel/sentAt`; `Sale.campaignId` (migración `20261215220000`). APIs `GET /api/promotions/suggestions` (ADMIN, con `productId&discountPct` para la opción manual), `GET/POST /api/campaigns` (borradores, no envían nada), `GET /api/messages`. Ventana `/mensajes` (ADMIN, sidebar) con pestañas Propuestas (tarjetas con cifras y simulación + «Crear campaña (borrador)»), Campañas y Mensajes.
**Pendiente del doc**: ejecución de campañas (segmentos → destinatarios → envío con ventana horaria, tope diario, opt-in y bitácora), plantillas semilla, imágenes de campaña, aviso de llegada por WhatsApp al recibir pedido, pestaña «Productos que pide» en clientes, consulta de existencias por WhatsApp para clientes y baja STOP.
**Verificado**: `tsc` limpio; 5 pruebas nuevas del motor (133 en total); build; E2E: lote a 9 días → propuesta −42.5 % urgencia alta con $480 en riesgo y simulación de margen; cobertura de 82 días → −40 % urgencia alta; crear campaña → borrador 201 con canal whatsapp; bitácora vacía; cajero → 403 en propuestas y campañas; campaña sin nombre → 400.

### 2026-12-15 — WhatsApp entrante: comandos sin IA, allowlist, rate limit y respuesta con el agente (idea 5.5, en main; sin release)
**Qué**: `User.whatsappPhone` único (migración `20261215210000`) vincula un número a un usuario y define su rol. `src/lib/whatsapp/inbound.ts`: `isAllowedPhone` (tolera lada de país), `parseCommand` (`/ayuda`, `/p|/producto CODIGO`, `/stock`, `/reporte hoy|ayer|semana|mes`) que se responde con datos directos sin modelo, `RateLimiter` (20/h por número y 300/día globales, ventana deslizante en memoria) y `handleIncoming` (canal apagado → silencio; número no permitido → silencio; comando → respuesta directa; sin `autoReply` → silencio; número permitido sin usuario → mensaje de vinculación; con usuario → agente con su rol, conversación por hash del número y `AgentMessage`). `pollIncomingOnce` lee `/incoming` del puente, persiste el cursor en AppSetting (`whatsapp.cursor`) y responde por `/send`; `startWhatsAppInboundLoop` corre cada 6 s desde `instrumentation.ts` con bandera de no-solapamiento. API `/api/whatsapp`: acciones `bind` (usuario+teléfono) y `simulate` (prueba del flujo entrante sin WhatsApp real) y `GET` incluye usuarios. Ventana `/admin/whatsapp`: tarjeta «Vincular números a usuarios» con un campo por usuario.
**Pendiente del doc**: cola de 24 h de avisos si el puente está caído, `generar_reporte` a PDF desde el agente y retención de 180 días.
**Verificado**: `tsc` limpio; 4 pruebas nuevas (125 en total); build con puente; E2E: número no permitido → silencio; `/ayuda`, `/stock` («JABON 1L: 1/5»), `/p 7500000000911` y `/reporte hoy` responden sin modelo; pregunta libre con `autoReply` apagado → silencio; con `autoReply` encendido y número sin usuario → mensaje de vinculación; tras `bind` a la cajera → «El agente de IA no está configurado todavía.» (la consulta llega al agente con su rol).

### 2026-12-15 — Avisos por WhatsApp desde `notify()` y reglas por evento (idea 5.4, en main; sin release)
**Qué**: el canal `whatsapp` de `src/lib/notify.ts` ya envía de verdad: lee `whatsapp.config` (si está desactivado → skipped), resuelve teléfonos de `NotificationRule.target` o de `allowedPhones`, formatea el texto con `formatNotifyText` (pedido: número, proveedor, piezas y total; corte: usuario, ventas, total y diferencia de caja; genérico: evento + JSON) y llama a `bridgeSend` por número; si el puente no está devuelve `skipped` con el motivo y nunca lanza. `POST /api/orders` avisa `order.created` después de intentar el correo y guarda el resultado en la auditoría; `POST /api/shift-reports` avisa `shift.closed` y devuelve `notifyResult`. API `GET/POST /api/notifications/rules` (ADMIN, eventos y canales validados, upsert por evento+canal sobre la tabla `NotificationRule` que ya existía) y tarjeta «Avisos por WhatsApp» en `/admin/whatsapp` con interruptor y número destino por evento.
**Pendiente del doc**: responder entrantes con el agente (`autoReply` + allowlist), comandos sin IA (`/producto`, `/stock`, `/reporte`), rate limit 20/h y 300/día, cola de 24 h si el puente está caído, canal email genérico en `notify` (hoy lo manda cada flujo).
**Verificado**: `tsc` limpio; 2 pruebas nuevas de `formatNotifyText` (121 en total); build con el puente copiado; E2E: regla `order.created` → whatsapp creada, pedido creado 201 aunque el correo y WhatsApp fallen, auditoría con `notify:[{channel:"whatsapp",status:"skipped",reason:"WhatsApp no conectado"}]`, corte devuelve `notifyResult` con inapp `sent`.

### 2026-12-15 — Puente de WhatsApp (Baileys) y ventana /admin/whatsapp (idea 5.3, en main; sin release)
**Qué**: `whatsapp-bridge/` (proceso Node aparte, `type: module`, deps `baileys 7.2.3` + `qrcode`): `server.mjs` escucha solo en 127.0.0.1 con token por arranque (`x-bridge-token`), imprime `BRIDGE_PORT=<n>` en la primera línea, usa `useMultiFileAuthState` con sesión en `SESSION_DIR` (por defecto `~/.pos-system/whatsapp-session`, fuera del repo), ignora grupos/estados/`fromMe`, guarda hasta 200 entrantes en memoria y expone `GET /status`, `GET /qr` (string + PNG dataURL), `GET /incoming?since`, `POST /send`, `POST /unlink`; reconexión automática salvo `loggedOut`. Lado POS: `src/lib/whatsapp/bridge.ts` lanza el hijo con `ELECTRON_RUN_AS_NODE=1` (funciona dentro de Electron), busca `server.mjs` en `cwd`, `..`, `../..`, reintenta por `BRIDGE_PORT` y devuelve `skipped` sin bloquear si el puente falta; `config.ts` guarda `whatsapp.config` en AppSetting (enabled, mode bot/self-chat, allowedPhones, autoReply) con `parsePhones` (un número con espacios cuenta como uno; varios completos separados por espacio cuentan como varios). API `/api/whatsapp` (ADMIN): GET `?qr=1` estado+config+QR, POST `config|send|unlink`; el envío de prueba valida que el destino esté en la allowlist o sea el propio número vinculado. Ventana `/admin/whatsapp` en el sidebar: estado, QR que se refresca cada 20 s, desvincular, configuración y envío de prueba. Empaquetado: `prepare-standalone.js` copia `whatsapp-bridge` al standalone y poda `.map/.md/.ts/tests` (36 MB → 23 MB), y el workflow instala con `npm ci --prefix whatsapp-bridge --omit=dev`.
**Pendiente del doc**: responder entrantes con el agente (`autoReply`), allowlist por número en el flujo entrante, comandos sin IA (`/producto`, `/stock`, `/reporte`), rate limit 20/h y 300/día, `NotificationRule` + `notify()` para mandar corte/pedido por WhatsApp, cola de 24 h si el puente está caído.
**Verificado**: `tsc` limpio, 119 pruebas (nuevas de `parsePhones`), build con puente copiado; E2E empaquetado: el puente arranca al pedir el estado (puerto aleatorio), QR PNG aparece en el 2.º intento, config se guarda, envío a número no permitido → 400, a permitido sin sesión → `{ok:false, skipped:true, error:"WhatsApp no conectado"}`, cajero → 403. Prueba manual del puente suelto: `/status` y `/qr` responden y el token ausente da 401.

### 2026-12-15 — Agente de IA propio del POS, solo lectura (idea 5.1–5.2, en main; sin release)
**Qué**: `AgentConversation`/`AgentMessage` (migración `20261215190000`). `src/lib/agent/config.ts` guarda URL/modelo/temperatura/maxTokens/maxSteps en `AppSetting` (`ai.config`) con la API key cifrada AES-256-GCM (clave derivada de `AUTH_SECRET`) y la enmascara (`sk-…1234`). `probe.ts` prueba `GET {baseUrl}/models` y distingue 401/404/400/timeout. `tools.ts`: 9 herramientas **solo lectura** con rol mínimo (buscar_producto, stock_bajo, ventas_periodo — un CASHIER ve solo lo suyo, desglose_pagos, top_productos solo ADMIN, pedidos_pendientes, lote_por_vencer, estado_turno, consultar_cliente) y rangos tipo `hoy|ayer|semana|mes|7d` o fecha ISO interpretada como día local. `loop.ts`: bucle tool-calling compatible OpenAI con `fetch` (máx. pasos, timeout 30 s, degrada sin tools si el modelo los rechaza). `permissions.ts` (rango de rol, alcance de ventas) y guardado de cada consulta en auditoría (`agent.query`). APIs `GET/POST /api/agent/config`, `POST /api/agent/chat` (HELPER 403; guarda la conversación y un resumen de cada tool). Ventana `/admin/ia` (ADMIN, en el sidebar): formulario con key enmascarada, «Guardar y probar conexión» con modelos visibles y caja de conversación.
**Pendiente del doc**: puente WhatsApp (Baileys, QR y allowlist), `NotificationRule` y envío de corte/pedido por WhatsApp, comandos sin IA (`/producto`, `/stock`, `/reporte`), `generar_reporte` a PDF y retención de 180 días.
**Verificado**: `tsc` limpio; 3 pruebas nuevas + `vitest.config.ts` con alias `@` (115 en total, incluye el arreglo de fechas ISO que se corrían un día en México); E2E con un proveedor falso compatible OpenAI: clave mala → 401 con mensaje; buena → 2 modelos y key enmascarada; ADMIN pregunta ventas de hoy → tool `ventas_periodo` con total 300 «todo el negocio»; CASHIER → 0 «solo tus ventas»; CASHIER pidiendo `top_productos` → «no está disponible para tu rol»; configuración → 403 para cajero; segunda pregunta en la misma conversación → 200.

### 2026-12-15 — Automatizaciones de pedidos (idea 4, en main; sin release todavía)
**Qué**: `src/lib/order-automation.ts` puro: `suggestedQuantity` (ceil(media diaria × (lead+safety) − stock − en camino), piso en mínimo, sin ventas → solo si está bajo mínimo, redondeo a `unitsPerBox` si es caja) y `planOrder` (filtros de departamento/producto/margen mínimo/excluir sin ventas) con explicación por línea; `mergeLines` para unir el mismo producto. `order-automation-server.ts`: insumos reales (venta neta de reembolsos de 30 días, piezas en camino de pedidos pending), `previewAutomation` (dry-run agrupado por proveedor) y `runAutomation` (un pedido por proveedor y día; si ya hay pending del proveedor hoy, suma líneas; `runKey` = automatización + fecha local para no duplicar; `action` draft/draft_email — usa `sendOrderEmail` — o notify_only). Tablas `OrderAutomation`, `OrderAutomationRun` (runKey único), `SupplierOrder.source/automationId` (migración `20261215180000`). APIs `GET/POST /api/automations`, `PATCH/DELETE /api/automations/[id]`, `POST /api/automations/[id]/run` (`dryRun` para «Probar»). Ventana `/automatizaciones` (ADMIN): alta con proveedores, disparador, lead/seguridad, margen mínimo, acción; tarjetas con último resultado, Probar (tabla con explicación), Ejecutar ahora, pausar y borrar. `GET /api/orders` ya expone `source`/`automationId`.
**Pendiente del doc**: bucle `automation-loop` en `instrumentation.ts` con catch-up al arrancar (hoy solo «Ejecutar ahora»), disparador por visita/programa y encadenado con recepción, constructor visual de dos columnas e historial en panel lateral, tablas viajando en `sync-engine`.
**Verificado**: `tsc` limpio; 6 pruebas nuevas (106 en total); E2E: proveedor `frequencyType=none` con disparador visita → 400; venta de 60 piezas (2/día) con stock 4 → «pedir 28 (14 días − stock − en camino)»; dry-run no crea nada; ejecutar crea Pedido #1 (1 línea, source automation); segundo intento hoy → skipped; historial `1:2026-12-15 ok orderId 1`.

### 2026-12-15 — Motor de descuentos y ventana /descuentos (idea 9, v0.9.34)
**Qué**: `src/lib/pricing.ts` (puro): alcances all/product/department/supplier/tier/cart; tipos percent/fixed/price/bogo/pack («2x1» o `{buy,pay}`); condiciones minTotal/minQty/maxQty/daysOfWeek/dateFrom-To/timeFrom-To (cruza medianoche)/paymentMethods/customerTier/firstPurchaseOnly/maxUsesTotal/maxUsesPerCustomer/cupón; orden por prioridad y luego monto; las no acumulables cortan la pila; topes `maxDiscountAmount` y `costGuard` (piso por línea). Tablas `DiscountRule` y `SaleDiscount`, `Sale.couponCode`, `SaleItem.discountAmount/discountRuleId` (migración `20261215170000`). `src/lib/discount-rules.ts` normaliza/valida el cuerpo y bloquea reglas que dejarían margen negativo con el número exacto. APIs: `GET/POST /api/discounts` (uso del mes por regla), `PATCH/DELETE /api/discounts/[id]`, `POST /api/pricing/preview` (mismo motor que cobrará). Ventana `/descuentos` (ADMIN, en el sidebar): lista con uso del mes, pausar/activar, borrar y alta.
**Pendiente del doc**: conectar el motor al cobro (que `POST /api/sales` llame a `priceCart` y escriba `SaleDiscount`/`couponCode`/línea), campo de cupón en el checkout, `cashierAllowed`/`maxManualDiscountPercent`, simulador con margen y generador de códigos en la UI.
**Verificado**: `tsc` limpio; 6 pruebas nuevas (94 en total); E2E: 10 % en departamento sobre 2×120 → 24 (total 216) con texto «ahorras $24.00»; 2×1 no acumulable de prioridad 20 tapa a la de 10 % (desc 120, total 120); 90 % rechazado «JABON LIQ quedaría a $12.00 y cuesta $80.00»; cupón AHORRA5 suma 50 con cupón y no sin él; pausar el 2×1 devuelve el 10 % (24).

### 2026-12-15 — Calendario recurrente y recordatorios insistentes (idea 3, v0.9.33)
**Qué**: campos de recurrencia en `CalendarEvent` y tabla `CalendarOccurrence` (migración `20261215160000`), única por (evento, fecha original). `src/lib/calendar-recurrence.ts` puro: `validateRecurrence` (intervalo ≥ 1, día de semana 0–6, día de mes 1–31, fin antes de empezar o ya terminado → error) y `generateOccurrences` (diario, semanal con día, mensual que salta meses sin ese día, anual, cada N días; tope 200, nunca más allá de `recurrenceUntil`). `src/lib/calendar-occurrences.ts` materializa bajo demanda (`ensureOccurrences`) y devuelve los vencidos de la ventana de 3 días (`dueReminders`, solo para el responsable o el creador). APIs: `GET /api/calendar/occurrences?from&to`, `PATCH /api/calendar/occurrences/[id]` (`done|skip|move|reopen`), `GET /api/reminders/due`; `POST /api/calendar` valida la regla y crea la ocurrencia única cuando no se repite. UI: selector de repetición e intervalo en «Agregar evento»; `ReminderStack` en la esquina superior derecha del layout global con «Hecho», «Posponer 10 min» y «1 h», sin X, que se recarga cada 60 s y sobrevive a recargar la página.
**Pendiente del doc**: «Saltar esta» / «mover esta» y las ocurrencias pintadas en la rejilla del calendario; canales email/WhatsApp y posponer con minutos configurables; el reenvío periódico cada 10 min (hoy la tarjeta se recarga cada 60 s).
**Verificado**: `tsc` limpio; 5 pruebas nuevas (88 en total: martes con hora 10:00 y tope, mensual día 31 = ene/mar/may, diario cada 3 días, anual, rechazos y tope 200); E2E: serie semanal martes → 11 ocurrencias correctas; saltar la 1.ª y marcar la 2.ª deja 1 skipped, 1 done y 9 pending sin duplicar la saltada; intervalo 0 → 400; fecha pasada → 400; recordatorio de hace 20 min aparece en `/api/reminders/due` y desaparece al marcarlo hecho.

### 2026-12-15 — Inventario: filtros de API, cambios en lote y motivo obligatorio en ajustes (idea 11.3, v0.9.32)
**Qué**: `GET /api/products` acepta `lowStock` (stock ≤ minStock, comparación entre columnas), `noImage`, `noSalesDays`, `expiringDays`, `suspect` (ids de stock dudoso), `sort` (name/price/cost/stock/minStock/createdAt) y `dir`, combinables con los filtros existentes y con la paginación real (total/páginas sin cambios). `PATCH /api/products/bulk` (ADMIN): departamento, proveedor y precio por porcentaje, con `dryRun` (vista previa con margen resultante) y bloqueo con el número exacto si algún producto quedaría por debajo del costo (`allowBelowCost` para forzar), auditoría y broadcast. `POST /api/products/[id]/stock` ahora exige `reason` (400 si falta), guarda ese motivo en el libro con `refType: adjust`, la nota va a auditoría y el contador de «stock dudoso» acepta `refType=adjust`. UI: el diálogo «Ajustar stock» pide motivo (lista) y nota opcional.
**Pendiente del doc**: chips de filtro con contador y URL, panel lateral por producto con pestañas, selección múltiple en la tabla y columna de rotación.
**Verificado**: `tsc` limpio; E2E empaquetado: `lowStock` devuelve solo el producto bajo mínimo, `lowStock+noImage` también, `sort=price&dir=desc` ordena 500→250→100, paginación con total 3; ajuste sin motivo → 400 y con motivo → movimiento «3 · Conteo físico · adjust · Admin»; bulk dryRun a +10 % muestra 500→550 (margen 81.8 %); −90 % → 400 «CARO NORMAL (50 < 100)»; aplicar +10 % deja el precio en 550.

### 2026-12-15 — Resumen de cierre de turno por correo (idea 6, v0.9.31)
**Qué**: `ShiftReport.sentChannels/sentAt` (migración `20261215150000`) para no duplicar envíos. `src/lib/shift-summary.ts` puro: KPIs, desglose de pagos con %, top 5 productos, caja esperada (`apertura + efectivo − retiros`) contra lo dejado (diferencia), texto de WhatsApp con negritas y HTML del correo; sin arqueo simplemente omite la línea de caja. `src/lib/shift-summary-send.ts` reutiliza el SMTP de Reportes y marca el canal. `GET /api/shift-reports/[id]/summary`, `POST /api/shift-reports/[id]/send {channels, force}` (409 si ya se envió por correo, 400 si el canal no está disponible — WhatsApp llega con la idea 5). `POST /api/shift-reports` acepta `sendEmail` y devuelve `emailResult`; casilla «Enviar el resumen del corte por correo» en el diálogo de cierre con aviso del resultado.
**Pendiente del doc**: canal WhatsApp y botón «Reenviar» en la lista de cortes; envío real por SMTP no probado en E2E (no hay servidor en la máquina), solo la negativa clara cuando falta configuración.
**Verificado**: `tsc` limpio; 4 pruebas nuevas (74 en total: ticket promedio, %, top 5, caja esperada 500+1200−100=1600 y diferencia −1300, turno sin arqueo sin línea de caja, JSON inválido no rompe); E2E empaquetado: venta $200 en efectivo → corte con `sendEmail:true` devuelve 201 con `emailResult` «Falta configurar SMTP…» y `sentChannels` vacío; resumen con pagos 100 % efectivo, caja esperada 200, diferencia −150 y texto de WhatsApp correcto; WhatsApp → 400; correo sin SMTP → 400.

### 2026-12-15 — Paleta de comandos y atajos globales (idea 13, v0.9.30)
**Qué**: `src/lib/shortcuts.ts` con la tabla única de atajos (`SHORTCUTS`), páginas y su letra (`NAV_PAGES`), `isEditableTarget` (ignora atajos de una tecla dentro de inputs/textarea/select/contenteditable), `isPaletteShortcut` (Ctrl/Cmd+K), `pageForLetter` (respeta rol: un cajero no puede saltar a Rentabilidad) y búsqueda difusa por subsecuencia. `src/components/GlobalShortcuts.tsx` montado en el layout del dashboard: paleta con Ctrl+K (Entrada/↑↓/Esc, recientes en localStorage, `role=dialog`/`listbox`), navegación «G luego letra» con ventana de 1.5 s y hoja de atajos con «?».
**Pendiente del doc**: `N` (nuevo), `Ctrl+S`, `Del`, `F2` en POS y `F8` (cierre de turno), acciones de productos/clientes dentro de la paleta.
**Verificado**: `tsc` limpio; 4 pruebas nuevas (66 en total) para detección de campo activo, Ctrl+K, G+letra con rol y búsqueda difusa; build standalone con el componente en el chunk del layout.

### 2026-12-15 — Rentabilidad y recomendaciones (idea 12, v0.9.29)
**Qué**: `src/lib/analytics/rentability.ts` (puras: margen bruto, punto de equilibrio, cobertura, rotación, matriz día×hora, afinidad con lift, LTV, simulador de precio; denominador 0 → null) y `src/lib/analytics/rentability-server.ts` (agregados de ventas/reembolsos/`unitCost`, gastos fijos, top de capital inmovilizado, reposición con cobertura < 7 días, clientes inactivos del top 20 % de gasto, horas valle < 0.6× la media, pares con lift > 1.3 y ≥ 3 tickets, retención observada). `GET /api/analytics/rentability?from&to` (ADMIN; CASHIER 403; rango inválido 400). Ventana `/rentabilidad` en el sidebar con gate ADMIN: KPIs, barra del punto de equilibrio del mes, tablas de capital inmovilizado y reposición, mapa de calor día×hora, pares que se venden juntos, clientes inactivos y simulador de precio (supuesto explícito, no toca precios reales).
**Pendiente del doc**: tarjeta automática «subir precio si |e| < 1», `DailyMetric` materializada y botones «aplicar» (el simulador solo calcula).
**Verificado**: `tsc` limpio; 7 pruebas nuevas (55 en total); E2E: venta 200 con costo 120 → margen 80 (40 %); gasto fijo 6 000 con ratio 0.6 → PE 15 000, avance 1.3 %, faltan 14 800; capital inmovilizado 2 880 y cobertura 720 días; cajero recibe 403; rango invertido 400.

### 2026-12-15 — Imágenes de producto (idea 2, v0.9.28)
**Qué**: `Product.imagePath/imageUpdatedAt` (migración `20261215140000`), `src/lib/product-images.ts` (carpeta `%POS_USER_DATA%/uploads/products/<id>.webp`, validación de firma mágica — no solo del dataURL — y tope de 3 MB). `GET/POST/DELETE /api/products/[id]/image`: sirve con `ETag`/`If-None-Match` y `Cache-Control: private`, sube/borra solo ADMIN con auditoría y `product:update`. La compresión a 300×300 WebP la hace el navegador con canvas (`src/components/ProductImageEditor.tsx`), sin sharp. UI: miniatura de 32 px junto al nombre en Inventario y editor con vista previa, subir y quitar dentro del diálogo «Editar Producto». `?view=pos` ya incluye `imageUpdatedAt` para que el POS pueda mostrar miniaturas.
**Pendiente**: sugerencia de imagen en el POS (texto) y arrastrar/múltiples imágenes.
**Verificado**: `tsc` limpio; drift OK; E2E empaquetado: POST de PNG 1×1 → 200 y archivo en `uploads/products/1.webp`; GET 200 `image/png` 69 B; `?view=pos` trae `imageUpdatedAt`; dataURL falsa → 400 «no es una imagen válida»; DELETE → 200 y GET → 404 sin archivo en disco.

### 2026-12-15 — Stock dudoso y movimientos visibles (idea 1.4, v0.9.27)
**Qué**: `src/lib/stock-suspect-rules.ts` (reglas puras: stock negativo, libro ≠ stock, sin piezas y sin venta hoy, >3 ajustes en 30 días) y `src/lib/stock-suspect.ts` (cálculo por grupo en una sola pasada). `GET /api/products/stock-suspect` (ADMIN) devuelve los productos con señal y si es crítica. APIs nuevas por producto: `GET /api/products/[id]/movements?take=20` (libro + suma + total), `GET /api/products/[id]/sales-summary` (vendidos 30/90 días, última venta, reembolsos), `GET /api/products/[id]/purchase-history` (pedidos recibidos). El ajuste manual de stock (`POST /api/products/[id]/stock`) ahora registra su delta real en `stock_movements` con motivo `adjust`, tipo `manual`, actor y dispositivo. UI en Inventario: badge «Dudoso» en la columna Estado y botón de historial por fila que abre «Movimientos de stock» con el resumen de ventas y los últimos 20 movimientos.
**Nota**: el libro solo tiene los ajustes manuales por ahora; el resto de escritores (ventas, recepción de pedidos, reembolsos, importación) siguen escribiendo `Product.stock` directo, por eso el descuadre solo se marca cuando el producto tiene movimientos.
**Verificado**: `tsc` limpio; 43 pruebas (5 nuevas); E2E empaquetado: +5 y −5 dejan libro y stock en 0 con 2 movimientos y actor; producto con stock 2 + ajuste de 3 → crítico «El libro suma 3 y el stock dice 5»; sin piezas y sin venta hoy → no crítico.

### 2026-12-15 — Sugerencias de retiro con score explicable (idea 1.3, v0.9.26)
**Qué**: `src/lib/retire-score.ts` (función pura: abandono 30 %, poca venta 20 %, stock atorado 25 %, tendencia 15 %, margen flojo 10 %, menos penalizaciones; D = 90 días) y `src/lib/retire-suggestions.ts` (consulta la BD en ventana configurable, por defecto 180 días: ventas netas de reembolsos, última venta, stock, pedidos pendientes, listas de deseos, pieza de caja y «lo más vendido del departamento»). `GET /api/products/retire-suggestions?days=180` (solo ADMIN) devuelve los tres números que explican cada candidato y su clasificación (≥70 retirar, 40–69 revisar). En Inventario, botón «Sugerencias de retiro» abre la lista con el motivo y permite retirar con un clic (motivo «No se surte», auditado).
**Verificado**: `tsc` limpio; 35 pruebas (3 nuevas del score) en verde; E2E empaquetado: producto sin ventas con 50 piezas → score 95 «retire», producto vendido la semana → no aparece; retirar desde la sugerencia deja 0 candidatos.

### 2026-12-15 — Niveles de cliente configurables (idea 10 de DISENO-MEJORAS-13, v0.9.25)
**Por qué**: los mismos números (10/20/33.33 %, umbrales 10/30 compras) estaban escritos a mano en `pos/page.tsx`, `/api/sales` y `src/lib/loyalty.ts`. Cambiar un nivel dejaba los tres desincronizados.
**Ahora**: tabla `loyalty_tiers` (migración `20261215130000`, siembra idempotente bronce/plata/oro con los valores actuales), `src/lib/loyalty-rules.ts` con las reglas puras (las usa también el navegador) y `src/lib/loyalty.ts` como capa de BD con caché de 60 s. `Customer.tierSince/tierOverride` y `Sale.customerTier` (nivel congelado con el que se cobró). API `GET/PUT/POST /api/loyalty/tiers` (lectura para cualquier sesión; escritura solo ADMIN, auditada, con broadcast `loyalty:change`). Ventana `/niveles` (ADMIN, enlace «Niveles de cliente» en el sidebar + gate) para editar nombre, compras/gasto mínimos, % de descuento, tope de margen, orden, activo y predeterminado; «Restablecer» vuelve a los valores de fábrica.
**Verificado**: `tsc` limpio; drift OK; `init-db` BD nueva 32 migraciones y upgrade 0 errores; E2E empaquetado: seed de 3 niveles → PUT Plata a 2 compras/25 % → validación 400 con 150 % → cliente sube a Plata tras 2 ventas → `sale.customer_tier` congelado en «bronze» → auditoría `loyalty`; `grep` de «33.33» y umbrales en `pos/page.tsx` y `/api/sales` = 0.

### 2026-12-15 — Fase 0 de DISENO-MEJORAS-13 (v0.9.24) + retiro de productos
**Bus de eventos (`DomainEvent`)**: tablas nuevas `domain_events` y `notification_rules` (migración `20261215120000`), `src/lib/domain-events.ts` (persiste + SSE `domain:<nombre>`, reclamo atómico por `processed_at`, 3 intentos), `src/lib/domain-event-loop.ts` (barrido cada 60 s + al arrancar, iniciado en `instrumentation.ts`) y `src/lib/notify.ts` (fachada por `NotificationRule`; inapp siempre, email/WhatsApp quedan `skipped` hasta la Fase 3). `POST /api/sales` emite `sale.created`. Local al equipo: no viaja en `sync-engine` (comentario `local-only`) ni en `full-db`; `backup.ts` lo cubre automáticamente.
**Retiro con motivo (§1.2)**: `Product.retiredAt/retiredBy/retireReason/retireNote/archived` + índice `(active, retiredAt)`; `SaleItem.productName/productBarcode` como snapshot. Endpoints `POST /api/products/[id]/retire` (ADMIN), `POST /api/products/[id]/restore`, `POST /api/products/bulk-retire`, `GET /api/products/[id]/references` (inventario de referencias). UI: acción «Retirar» (icono archivo) en Inventario con motivo y nota; el `DELETE` de siempre marca `retiredAt` al dar de baja. Retirar una caja retira sus piezas; reactivarla no las reactiva solas.
**`init-db` (dos bugs que tumbaban el arranque en Windows)**: (1) el reconciliador duplicaba `IF NOT EXISTS` en `CREATE INDEX IF NOT EXISTS` → error de sintaxis y `init-db` devolvía fallo → diálogo «No se pudo preparar la base de datos»; (2) ignoraba `CREATE TABLE IF NOT EXISTS` en BD existente, así que las tablas nuevas nunca se creaban fuera de una instalación limpia. Ambos corregidos.
**Arranque Windows**: `electron/main.js` verifica integridad del standalone al arrancar (server.js, chunks de `.next/static`, `@prisma/client`, `.prisma/client`); si falta algo muestra «Instalación incompleta» con instrucción de reinstalar el instalador completo en vez de abrir en blanco. `release.yml` deja de publicar `*.blockmap` (los parches diferenciales corrompían instalaciones).
**Verificado**: `tsc` limpio; drift check «No difference detected»; `init-db` en BD nueva (31 migraciones), BD 0.9.23 → upgrade, BD con `_prisma_migrations` y segunda pasada, 0 errores; build standalone con 56 chunks; E2E login → producto → venta → `sale_items` con snapshot → referencias → retiro (400 con motivo inválido, 400 al venderlo, desaparece de `?view=pos`) → reactivar; `sale.created` persistido y procesado por el loop; auditoría `retire` presente.

### 2026-12-13 — Login roto por drift que sobrevivía a la actualización (v0.9.23)
**La evidencia**: server.log del cliente con `[init-db] Tables already exist, skipping` seguido de P2021 (`sync_log`, `cash_entries`, `shift_reports`, `customers` no existen) y P2022 (`products.loyalty_discount`, `sales.discount_total`, `product_lines.supplier_price` no existen), y episodios `EADDRINUSE :3000`. Desinstalar/reinstalar/bajar de versión no arreglaba nada.
**La causa**: la BD del cliente tenía TODAS las migraciones registradas en `_prisma_migrations` (con `checksum='manual'`, registrado por init-db viejo) pero su `CREATE TABLE` nunca corrió (bug del split por `;` con comentarios encima, v0.9.1). El bucle de `init-db.js` saltaba cada migración por estar en el historial; el reconciliador genérico de columnas (v0.9.7) solo repara tablas EXISTENTES — tablas enteras faltantes nadie las creaba. Además `defaultFor()` intentaba `ALTER TABLE ADD COLUMN ... DEFAULT CURRENT_TIMESTAMP`, que SQLite rechaza («Cannot add a column with non-constant default»).
**El arreglo** (`electron/init-db.js`): en BD existente la reconciliación aditiva corre sobre TODAS las migraciones (es idempotente: ADD COLUMN solo si falta, CREATE TABLE/INDEX IF NOT EXISTS, sin DROP/DELETE/RENAME); el registro es solo bitácora. `now()` → columna nullable. Log ahora dice "migraciones procesadas".
**Verificado**: BD rota con historial falso completo → 28 migraciones procesadas, 36 tablas, datos y usuario intactos; 3 pasadas idempotentes; BD fresh → 28 aplicadas/34 tablas; login E2E (csrf → credentials → session ADMIN) + 14 rutas de datos en 200 con 0 errores prisma; `tsc` limpio; drift check OK; el .exe publicado v0.9.23 trae el fix (55 chunks, 57 archivos de migraciones, 0 BD empaquetadas).

### 2026-12-13 — Log sin límite de tamaño (v0.9.22)
**El fallo**: con el bucle de reinicios, `server.log` llegó a 15-20 MB y ya no se podía enviar para diagnóstico (límite de 20 MB en el chat). Se escribía con `appendFileSync` sin recorte.
**El arreglo**: `rotateLogIfNeeded()` al arrancar: si supera 2 MB, deja la mitad final y anota `[log] Recortado por tamaño`.
**Verificado**: con un log sintético de 15 MB, tras arrancar quedó en 1.01 MB y la app cargó normal.
**Para el cliente**: `Get-Content "$env:APPDATA\pos-system-new\server.log" -Tail 150 | Set-Content "$env:USERPROFILE\Desktop\log-corto.txt"` y enviar ese archivo.

### 2026-12-13 — Bucle de servidores: dos instancias peleando por el puerto (v0.9.21)
**La evidencia**: el log del cliente tenía **4 828** líneas `Servidor cerrado (codigo null)` y decenas de `listen EADDRINUSE 0.0.0.0:3000`. La ventana cargaba `/` y recibía un documento vacío porque el servidor que respondía no era el suyo.
**La causa**: `startServer()` reiniciaba `serverRestartCount = 0` en cada llamada, y también se llama desde el manejador de cierre, así que el límite de 3 reintentos nunca se alcanzaba: bucle infinito. Además no había bloqueo de instancia única, así que dos copias de la app competían por el puerto.
**El arreglo**: `requestSingleInstanceLock()` (la segunda copia enfoca la primera y sale); el contador solo se reinicia al arrancar la app; y si el servidor muere con `EADDRINUSE`, se toma el siguiente puerto en lugar de repetir el mismo.
**Verificado** (Xvfb): con 3000 y 3001 ocupados, arrancó en 3003 y cargó `http://127.0.0.1:3003/`; `Servidor cerrado`: 0 veces; una segunda instancia salió de inmediato.

### 2026-12-13 — Causa raíz del blanco tras login: caché de la versión anterior (v0.9.20)
**La evidencia del cliente**: el log mostraba `[ui:3] Failed to execute 'json' on 'Response': Unexpected end of JSON input` y `Error: Failed to find Server Action "x". This request might be from an older or newer deployment.`; después del login el diagnóstico era `{"url":"http://127.0.0.1:3000/","title":"","text":"","html":"<html><head></head><body></body></html>"}`. Es decir: el cliente ejecutaba JavaScript de la versión anterior contra el servidor nuevo, el router lanzaba y React desmontaba todo.
**El arreglo**: `purgeStaleCaches()` en `app.whenReady()` compara `app.getVersion()` con `config.lastVersion`; si cambió, limpia `clearCache()` y los almacenes `cachestorage/serviceworkers/shadercache/filesystem` (las cookies se conservan para no cerrar la sesión) y anota `[cache] Caché limpiada tras actualizar a X`.
**Verificado** (Electron bajo Xvfb, con `lastVersion: "0.9.0"`): el log muestra la limpieza y la config queda sellada con la versión nueva.

### 2026-12-13 — Dashboard en blanco tras iniciar sesión (v0.9.19)
**El fallo**: `/api/stats` se llamaba con `.then(res => res.json())` y solo se guardaba si traía `totalUsers`. Ante un 401/500 la promesa se resolvía igual, `stats` quedaba en `null` y la pantalla se dibujaba vacía. En el cliente eso se veía como «entro y todo se queda en blanco», sin ningún mensaje.
**El arreglo**: la respuesta se valida (`res.ok`), un 401 redirige a `/login`, cualquier otro fallo lanza con el código y el cuerpo, y se muestra un panel «No se pudieron cargar los datos del tablero» con el detalle y botón **Reintentar**. Se añadió `(dashboard)/error.tsx` como red de seguridad para cualquier error de render del área privada.
**Verificado**: interceptando `/api/stats` con 500, el panel muestra «HTTP 500 · boom de prueba» y el resto del tablero sigue visible.

### 2026-12-13 — Diagnóstico de arranque en Windows (v0.9.18)
**Contexto**: con 0.9.17 el cliente seguía viendo la pantalla vacía. El log del servidor no mostraba errores porque la ventana no reportaba nada: ni fallos de carga, ni errores de JavaScript, ni assets faltantes.
**El arreglo**: la ventana ahora (1) carga `http://127.0.0.1:puerto` en vez de `localhost` —en Windows `localhost` resuelve primero a IPv6 `::1` y el servidor escucha en IPv4—; (2) escribe en `server.log` cada fallo de carga con su código, los mensajes de consola del renderer, las caídas del proceso de render y un diagnóstico de la página (URL, título, texto y HTML); y (3) verifica los chunks que referencia el HTML y anota cuántos dan 404, que es la firma de una instalación a medias.
**Verificado** (Electron bajo Xvfb): `[load] OK http://127.0.0.1:3002/` y `[ui] Assets: 12 referenciados · 0 con problema`.

### 2026-12-13 — Pantalla en blanco en Windows: `sharp` tumbaba el servidor (v0.9.17)
**El fallo** (log del cliente): `Could not load the "sharp" module using the win32-x64 runtime · ERR_DLOPEN_FAILED error 126` sobre `@img/sharp-win32-x64`. `order-email.ts` y `shift-report-email.ts` hacían `import sharp from "sharp"` **estático**; al evaluar el chunk del servidor, el binario nativo fallaba y arrastraba consigo todo el grafo de módulos: el servidor arrancaba, respondía, pero la página quedaba vacía.
**El arreglo**: nuevo `src/lib/optional-sharp.ts` que carga sharp en tiempo de ejecución dentro de `try/catch` y devuelve `null` si no está. Los correos salen igual con HTML + CSV; el PNG de la tabla es opcional. El diagnóstico de la ventana ya lleva `<meta charset="utf-8">` (el texto salía como «respondiÃ³»).
**Verificado**: con `node_modules/@img` apartado (simulando el equipo del cliente), `/login` 200, dashboard renderizado, `/api/orders` 200 y `/api/admin/email-reports` 200.

### 2026-12-13 — Pedidos que "desaparecían" en la lista (v0.9.16)
**El fallo**: si `/api/orders` fallaba (base sin una columna, error de esquema, fila con proveedor borrado), el `catch` hacía `setOrders([])` y la tabla mostraba «No hay pedidos creados». Para el usuario, los pedidos viejos se veían perdidos aunque siguieran en la base. Verificado con datos reales: los pedidos #1–#3 cargan bien (`/api/orders` 200, total 3).
**El arreglo**: la lista guarda el error y muestra «No se pudieron cargar los pedidos» con el mensaje y un botón **Reintentar**, en vez de una tabla vacía.

### 2026-12-13 — Instalador en blanco: assets, puerto ocupado y saldo inicial (v0.9.15)
**El fallo**: el paquete de Windows abría en blanco. Tres causas verificadas sobre el `.exe` real: (1) `scripts/prepare-standalone.js` solo buscaba `.next/standalone/pos-system`, pero Next 16 (Turbopack) deja `server.js` en la raíz plana; el script avisaba y **salía con éxito**, dejando el instalador sin copia explícita de `static`/`public`; (2) si otra instancia (o Gitea) ocupaba el puerto 3000, el servidor nuevo moría con `EADDRINUSE` y la ventana se conectaba al servidor viejo, con otro `AUTH_SECRET` → `JWTSessionError: no matching decryption secret` y pantalla en blanco; (3) en bases ya existentes, `init-db` ignoraba el `INSERT ... SELECT` del saldo `APERTURA`, así que `stock_movements` nacía vacío aunque `products.stock` tuviera piezas.
**El arreglo**: `prepare-standalone` detecta ambas disposiciones y **falla el build** si no copia chunks; `ensureFreePort()` busca un puerto libre antes de arrancar el servidor y lo guarda en la configuración; `init-db` ejecuta solo el `INSERT OR IGNORE INTO "stock_movements"` (aditivo e idempotente) para sembrar el saldo inicial; y si la página carga vacía, la ventana muestra un diagnóstico con la ruta del log en vez de quedarse en blanco.
**Verificado**: el `.exe` 0.9.14 extraído sirve `/login` 200 y sus 12 assets 200; sobre una base existente, `init-db` creó la tabla y sembró 3 372 aperturas con 0 productos descuadrados, idempotente en la segunda pasada; build con `static: 58 archivos (54 chunks) · public: 20`; 32 tests y `tsc` en verde.

### 2026-12-13 — Códigos de barras duplicados y productos dados de baja (v0.9.11)
**El fallo**: al dar de baja un producto, quedaba inactivo **con su código de barras**. El POS listaba también los inactivos y el escáner encontraba ese registro viejo primero: cobraba el precio anterior aunque el producto nuevo (activo) tuviera otro precio.
- **POS**: `/api/products?view=pos` fuerza `active = true` (y el cliente lo manda también). Un producto inactivo ya no aparece ni se puede escanear.
- **Cobro**: `POST /api/sales` rechaza con 400 cualquier artículo inactivo («… está dado de baja y no se puede cobrar»), aunque el cliente mande el id.
- **Código único**: al crear o editar, si otro producto **activo** usa el código → 409 con el nombre del que lo tiene. Si solo lo usa uno **inactivo**, se le quita (`barcode = ""`) y el nuevo se queda con él.
- **Dar de baja**: se libera el código (`active = false, barcode = ""`). El borrado sigue siendo **físico** cuando el producto no tiene ventas/pedidos/reembolsos; si tiene historial no se puede borrar sin destruir tickets, así que se da de baja y se libera el código.
- **Limpieza al arrancar**: `init-db` quita el código a los inactivos que dupliquen uno activo (arregla las bases que ya traen el problema).
- **Inventario**: el filtro arranca en «Solo activos»; los inactivos se ven eligiendo «Solo inactivos».

Probado: alta con código duplicado → 409; dar de baja el viejo → su código queda vacío; el nuevo toma el código; escanear ese código agrega el producto nuevo a $200 (no el viejo a $100); vender el viejo por id → 400; producto sin historial → borrado físico.

### 2026-12-12 — Proveedores para cajeros, impuesto neto de reembolsos y rangos de fecha (v0.9.10)
- **Proveedores visible para CASHIER**: se quitó `/suppliers` del set de catálogo solo-admin en `Sidebar` y del guard de `layout.tsx`. El **ayudante (HELPER) sigue sin acceso**. Verificado con un usuario CAJERO: menú con Proveedores y 67 filas cargadas; Departamentos, Métodos de pago y Usuarios siguen ocultos.
- **Impuesto en el cierre**: `shift-reports` sumaba `Sale.taxAmount` de todas las ventas sin restar lo reembolsado, así que un reembolso total dejaba el impuesto cobrado intacto. Ahora el impuesto del reembolso se prorratea (`taxAmount / suma de precios de los artículos`) y el reporte guarda el **neto**; también se resta el costo de lo devuelto (`unitCost × cantidad`). Verificado: venta 115 (impuesto 15) → reembolso total → impuesto 0; reembolso del 50% (57.5) → impuesto 7.5.
- **Rangos de fecha**: `new Date("YYYY-MM-DD")` se interpretaba como UTC (en México corría el rango 6 h al día anterior) y `endDate` forzaba 23:59 aunque viniera con hora. Nuevo `src/lib/date-range.ts`: fecha sola = día local completo (fin 23:59:59.999), fecha con hora = hora local exacta. Aplicado en `/api/sales` y `/api/reports`; el desglose diario ahora agrupa por día local.
  - Verificado con ventas sembradas: 13 08:00, 14 23:00, 15 07:00 y 15 09:00 → consulta 13 07:00–15 08:00 devuelve **3** (excluye la de 09:00); 14–14 devuelve solo la del 14; 13–15 devuelve las 4.
- Etiquetas: «Impuestos (neto de reembolsos)» en Reportes y «Impuestos netos» en el cierre.

### 2026-12-12 — Errores visibles en la UI (v0.9.9)
- Varias acciones fallaban en silencio porque la página solo hacía `if (res.ok) { … }` sin rama de error: el botón parecía muerto. Añadido `toast.error(...)` con el mensaje del servidor en eliminar **departamento**, **proveedor**, **método de pago** y en **activar/desactivar usuario**.
- Las páginas que no tenían `react-hot-toast` lo importan ahora; `tsc` y build en verde.
- Verificado: las 22 rutas de la app responden 200 en el servidor empaquetado (`/tax` no existe: el módulo es `/taxes`).

### 2026-12-12 — Avatar, ajuste de stock e importación + auditoría completa (v0.9.8)
**Diagnóstico del empaquetado (verificado, no asumido)**: se inspeccionó el `.exe` de 0.9.7 y **sí** trae los 54 chunks de `.next/static`, `sharp` con sus DLL de Windows y las rutas compiladas. Por tanto los assets **no** eran el problema. Lo que **sí** faltaba: `dbffile`, `xlsx` y `papaparse` (0 entradas), porque `import()` dinámico no se traza.
- `scripts/prepare-standalone.js` se añade como **guarda**: copia `.next/static` y `public/` al standalone en `postbuild`, para que un build local u otra configuración no genere un paquete sin JS/CSS.

**Auditoría de todas las rutas (84) y pantallas**
- **Barrido GET completo**: sin 500. Solo 404/400 esperados (cliente/venta inexistente, parámetros requeridos).
- **Mutaciones probadas**: productos, usuarios, departamentos, proveedores, clientes, métodos de pago, pedidos (crear/editar/recibir/borrar), ventas, reembolsos, turnos, finanzas, gastos fijos, importación (CSV/XLSX/DBF), respaldo, lotes, caducidades, notificaciones, calendario, visitas de proveedor, impuestos, ajustes, email de reportes. Todo 2xx salvo validaciones esperadas.
- **Impresión**: `/api/print/ticket` responde 500 si no hay impresora (`lp` código 1). En Windows la impresión va por Electron, no por esta ruta.

**Fallos corregidos**
1. **Foto de perfil**: dependía de `sharp` en el servidor (nativo, pesado y frágil en el .exe). Ahora se redimensiona a 256×256 con canvas en el navegador y el servidor valida firma y tamaño (≤1 MB), sin dependencias nativas. Probado subiendo un PNG desde la interfaz: se guarda y se muestra. Si la causa era la columna `users.avatar` faltante, la reconciliación de 0.9.7 ya la repone.
2. **Ajuste de stock con negativos**: si el negativo superaba el stock, la API devolvía 400 y la interfaz **no mostraba nada** (parecía que el botón no hacía nada). Ahora: se deja en 0, se muestra el resultado, y hay casilla «Dar de baja también las piezas en lotes» para descontar lotes (FIFO por caducidad) cuando el stock está comprometido. Probado: 20 → 18 con −2; 18 → 0 con −999 y casilla marcada.
3. **Importación DBF/XLSX/CSV**: `dbffile`, `xlsx` y `papaparse` no entraban al paquete (`Cannot find module`). Añadidos con `outputFileTracingIncludes`; verificado previsualizando un .xlsx y un .dbf reales en el servidor empaquetado y comprobando el contenido del .exe publicado.

### 2026-12-12 — Reconciliación genérica del esquema (v0.9.7)
- **Por qué**: la reparación de 0.9.6 cubría una lista fija de columnas. Una base creada con `db push` en versiones viejas puede tener tablas con columnas faltantes que ninguna migración agrega (`CREATE TABLE IF NOT EXISTS` no altera tablas existentes), y cualquier consulta a esa tabla falla con P2022.
- **Ahora**: al arrancar se compara **todo** el esquema del cliente Prisma (DMMF, 31 modelos) contra la base: cada columna escalar faltante en una tabla existente se agrega con su tipo y default (`TEXT`, `INTEGER`, `REAL`, `DATETIME`, `CURRENT_TIMESTAMP`, literales). Solo agrega; nunca borra ni cambia datos.
- **Verificado**: BD a la que se le quitó `cash_entries.description` → el arranque la repone (`Reparando cash_entries.description (TEXT)`) y termina con «esquema completo».

### 2026-12-12 — Reparación de esquema al arrancar y error de venta con detalle (v0.9.6)
- **Fallo propio en `init-db`**: una migración se registraba como aplicada **aunque alguna sentencia fallara**. Si el `ALTER TABLE ADD COLUMN` fallaba una vez (bloqueo, antivirus, disco), la columna no se agregaba nunca más y el cobro seguía fallando con P2022 tras actualizar. Ahora solo se registra si todo corrió bien y queda pendiente para el siguiente arranque.
- **Reparación explícita**: en cada arranque se verifica la lista de columnas críticas (`users.theme`, `sale_items.unit_cost`, `sales.tax_amount/tax_percentage`, `shift_reports.total_tax/opening_amount/cash_delivered/cash_left`, `tax_rules.sort_order`, `suppliers.frequency_anchor_date`) y la tabla `fixed_expenses`; si falta algo se agrega ahí mismo, sin tocar datos.
- **Mensajes de error**: `/api/sales` devuelve `detail` con la causa técnica y el POS lo muestra en el toast (`Error al crear venta (The column … does not exist)`), para diagnosticar sin abrir el log.
- **Verificado**: BD a la que se le quitaron `users.theme` y `sale_items.unit_cost` → el arranque las repara y reporta «esquema completo».

### 2026-12-12 — Precio mostrado vs cobrado y edición de pedidos (v0.9.5)
- **POS**: la tarjeta y el carrito mostraban el precio con impuesto aunque la regla estuviera en `forced_off` o tuviera condiciones (`MIN_TOTAL ≥ 100`). En la práctica: tarjeta $12 y cobro $10. `taxedPriceFor()` ahora solo aplica reglas activas, no forzadas a off y sin condiciones dependientes del carrito.
- **Pedidos**: `PUT /api/orders/[id]` aceptaba `receivedQuantity`, lo que dejaba la cantidad recibida adelantada **sin mover stock** (el `deltaPieces` quedaba en 0 y las piezas nunca entraban). Ahora responde 400 y remite a «Recibir pedido»; editar cantidades pedidas/costos/notas sigue funcionando.
- **Verificado**: tarjeta del POS muestra $10.00 (igual que el cobro); PUT con `receivedQuantity` distinto → 400; PUT solo con cantidad pedida → 200.

### 2026-12-12 — Registro de usuarios cerrado (v0.9.4)
- **Hallazgo (crítico)**: `POST /api/auth/register` era público y sin verificación. Con tal de que existiera un admin, cualquiera en la red (o por el funnel de Tailscale) podía crearse una cuenta **ADMIN** y tomar el control del POS. Verificado: con 3 admins en la BD, un POST anónimo devolvía 201 creando un ADMIN.
- **Fix**: solo se permite crear usuarios en dos casos: (1) bootstrap, cuando todavía no existe ningún ADMIN; (2) un ADMIN con sesión activa. Cualquier otro caso → 403. El primer usuario sigue saliendo ADMIN automáticamente.
- **Verificado**: BD vacía → 201 (primer admin) → login 302; anónimo con admins existentes → 403; admin con sesión crea cajero → 201 y el cajero entra (302).

### 2026-12-12 — Login roto en instalaciones nuevas: drift de esquema (v0.9.3)
- **Síntoma**: en un equipo recién instalado, `/api/auth/register` devolvía 500 y el login siempre fallaba con «Usuario o contraseña incorrectos». Registro en `server.log`: `The column main.users.theme does not exist` (P2022).
- **Causa**: las migraciones no reproducían `schema.prisma` — faltaban `users.theme`, `sale_items.unit_cost`, `shift_reports.opening_amount/cash_delivered/cash_left` y la tabla `fixed_expenses`. Prisma fallaba en **cualquier** consulta a `users` (login, registro, sesión).
- **Además**: `20261208120000_tax_duration_conditions/migration.sql` tenía comentarios `//` (no válidos en SQLite) que rompían `prisma migrate deploy` y el shadow database.
- **Fix**: migración `20261212223000_schema_drift_fixed_expenses_theme` (aditiva, sin tocar datos) + comentarios `//` → `--`. Nuevo `scripts/check-schema-drift.sh` (`prisma migrate diff` con `--exit-code`) para detectar drift antes de publicar.
- **Verificado**: BD nueva por `init-db` (27 migraciones, 0 errores) y por `prisma migrate deploy` (33 tablas) → registro del primer ADMIN y login E2E OK (dashboard 200, `/api/products` 200); BD existente sin `theme` → el arranque la restaura conservando usuarios; drift check en verde.

### 2026-12-12 — Instalador: inicialización de BD segura + login en equipos existentes (v0.9.2)
- **Causa raíz**: `electron/init-db.js` partía el SQL por `;` y descartaba la primera sentencia de cada migración cuando llevaba un comentario `--`/`//` encima (por eso faltaban `users`, `sales.tax_amount`, `suppliers.frequency_anchor_date`). Además insertaba en `_prisma_migrations` con columnas de Prisma (`migration_name NOT NULL`) → el INSERT fallaba y **reintentaba todas las migraciones en cada arranque**, incluidas las históricas con `DROP TABLE` (products, sales, tax_rules, supplier_orders…).
- **Fix**: registro propio `app_schema_migrations`; comentarios se eliminan **antes** de partir sentencias; BD existente entra en modo reconciliación (solo `ADD COLUMN` faltante, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `UPDATE`), nunca `DROP`/`DELETE`/`RENAME`; verificación final de columnas críticas; `main.js` ya no arranca el servidor con la BD a medias (diálogo + `server.log`).
- **Instalador limpio**: `postbuild` (`scripts/clean-standalone-db.js`) borra `*.db*`, `dist-electron/` y `backups/` del standalone; `next.config.ts` los excluye del tracing. El .exe publicado no contiene ninguna base de datos.
- **Verificado**: BD nueva (32 tablas), BD v0.9.0 sin historial (conserva el usuario y agrega columnas), BD con historial tipo Prisma (sin reaplicar DROP), segunda ejecución idempotente (0 migraciones); login E2E contra el servidor standalone sobre la BD migrada (`/api/auth/session` OK, `/api/suppliers` 200, `/api/supplier-visits` 200).

### 2026-12-12 — Frecuencia de proveedores: fecha de inicio y ajustes por visita (v0.9.1)
- **Fecha de inicio**: `Supplier.frequencyAnchorDate` (migración `20261210150000_supplier_frequency_anchor_overrides`). Con ancla, la recurrencia "cada N días" **no se proyecta hacia atrás**: antes de esa fecha el proveedor no aparece. Sin ancla se conserva el cálculo legacy (2026-01-01) para no mover visitas ya vistas.
- **Ajustes puntuales**: modelo `SupplierVisitOverride` (`kind`: `moved` | `cancelled` | `extra`) + `src/lib/supplier-visits.ts` (`baseOccurrences`, `applyOverrides`). La frecuencia base nunca se modifica: mover una visita la reubica, cancelarla deja la huella tachada en su día, y ambas se pueden restaurar.
- **API**: `GET/POST/DELETE /api/supplier-visits` (rango por `originalDate` **o** `newDate`, validación de fechas `YYYY-MM-DD`, auditoría `entity: supplierVisit`, broadcast SSE `supplier:change`).
- **UI Proveedores**: campo "Primera visita (día en que empieza)" + chips con las próximas 5 visitas; la tabla muestra "Cada 15 días · desde 12/12/2026".
- **UI Calendario**: panel del día con `−1 día`, `+1 día`, `Mover a…` (diálogo con selector de fecha), `Cancelar`, `Restaurar`. Estados visuales: movida/extra en azul, cancelada en rojo y tachada, movida fuera del mes en gris.
- **Verificado**: `tsc --noEmit` limpio; API con curl (mover 27→29, cancelar 11/01, restaurar); UI con Playwright (ancla 12/12 + 15 días → 12/12, 27/12, 11/01; mover a 13, restaurar, cancelar y restaurar). Datos de prueba eliminados y proveedor devuelto a `Sin frecuencia`.

### 2026-12-10 — Multi-impuesto: tarjetas por regla + corte con total de impuestos
- **Impuestos multi-regla**: migración `20261210120000_multi_tax_rules` (`sort_order`). `tax-rule.ts`: `getTaxRules()` (ordenadas, último revert por regla), `computeTaxStates()` (legacy + `rules[]`), `parseTaxConditions()`. `POST /api/sales`: evalúa cada regla (horario + condiciones + alcance) en orden y encadena el precio; `taxesApplied[]` en la respuesta/ticket/ticket de texto. POS: preview por producto con alcance+condiciones (banner lista cada impuesto activo y el total de la venta).
- **APIs**: `PUT /api/tax/config` acepta `{rules:[...]}` (crear/actualizar) o una regla suelta (compat); `DELETE /api/tax/config?id=` elimina una regla; `POST /api/tax/action` acepta `ruleId` (sin él, la primera). `GET /api/tax/config` devuelve `rules[]` + `affected` por regla.
- **Interfaz `/taxes`**: tarjetas colapsables por impuesto con resumen en lenguaje natural (“desde las 10:00 · todos los productos · venta ≥ $100”), chips de alcance, constructor de condiciones legible (“Solo si… Total de la venta $ … o más”), switch de habilitación, acciones manuales por tarjeta, “Agregar impuesto” y “Guardar todos”. Validación previa con mensajes claros.
- **Corte de turno**: el modal de cierre y Reportes muestran “Impuestos cobrados” (ya existía `totalTax`); el correo CSV/PNG/HTML también. Verificado: venta $390 con +15% y +10% → $494 (impuestos $59+$45); preview de turno `totalTax=104`. Datos de prueba limpiados; regla real restaurada (15% desde 10:00, MIN_TOTAL 100).
- **Lección**: tras tocar `tax-rule.ts` hay que reiniciar el dev server (Turbopack sirve el Prisma/rutas viejos → 500 fantasma `Unknown argument sortOrder`).

### 2026-12-08 — Bloque 2: escape de caja, finanzas hero, impuestos configurables, admin unificada — commit `09ce62f1`
- **Escape de caja**: `/api/cash-escape` (solo ADMIN; AppSetting `cashEscapeEnabled`/`cashEscapeKeyword`; valida 3–40 chars sin espacios; auditoría). Modal muestra "Tengo una palabra clave" → campo password → desbloquea sin registrar. Admin: tarjeta con Switch + campo editable.
- **Finanzas**: hero "Hoy · ganancia bruta" con comparativo vs ayer (▲▼ %) — hallazgo #1 de la investigación de POS (Loyverse/Shopify/Aspel/Bengal). Fix bug: `/api/finance` daba 500 si el filtro `to` traía hora (se duplicaba la "T"; ahora `to.includes("T") ? to : to+"T23:59:59.999Z"`).
- **Impuestos**: migración `20261208120000` añade `duration_hours`, `forced_until`, `tax_conditions` (JSON). "Dejar de aplicar a las HH:MM" → "Aplicar durante N horas": "Aplicar ahora" fija `forced_until = ahora + N h` y expira solo (isTaxActive lo evalúa). Constructor de condiciones que se cumplen TODAS: MIN_TOTAL (venta >= $), PAYMENT, HOUR_RANGE, DEPARTMENT, SUPPLIER — evaluadas en `POST /api/sales` contra el carrito. Badge activo muestra cuenta regresiva. NOTA: el campo `endTime` ahora recibe horas de duración (número) o sigue recibiendo "HH:MM" para el horario clásico; `toRuleData` expone ambos.
- **Admin unificada**: Importar y Sincronización son `CollapsibleSection` (acordeón) dentro de `/admin`; entradas quitadas del sidebar; las páginas exportan `ImportSection`/`SyncSection` + wrapper default (las rutas `/importar` y `/sync` siguen vivas por si hay accesos guardados).
- **Dashboard**: saludo contextual es-MX + fecha, tarjeta verde protagonista de ingresos con contador de ventas, alertas en pestañas (stock bajo / por caducar) con estados vacíos.
- **Visual/responsive**: toasts con texto invisible corregidos (bg blanco + color `#f7f8f8` → `#16181a`); chips `bg-brand-strong text-brand` (verde sobre verde) → `text-white`; botones disabled → `bg-ink-200 text-ink-500`; botones h-10/12 y texto 15px; inputs h-11/15px; 9 tablas envueltas en `overflow-x-auto`; grids `grid-cols-12/3` fijos → colapsables; `col-span-N` → `sm:col-span-N`.
- **Lección técnica**: Turbopack cachea el cliente Prisma — tras `prisma generate`, si la API insiste en "Unknown argument", borrar `.next/dev/cache` + tocar `src/lib/prisma.ts` y reiniciar el dev server. La BD dev se creó con `db push` (sin historial de migraciones): las migraciones nuevas se aplican con SQL directo + `INSERT INTO _prisma_migrations` (checksum vacío, columnas: id, checksum, migration_name, started_at, finished_at, applied_steps_count, logs).

### 2026-12-08 — Rediseño light completo (fondo blanco + tipografía grande) — commit `bdd9d5f3`
- **Tokens base invertidos a light** (`globals.css`): canvas `#08090a→#f6f7f8`, surface/surface-2 `→#ffffff`, surface-3 `→#f1f2f4`, fg `→#16181a`, fg-muted `→#5c626b`, line `→#e4e6e9`, brand/primary/ring `#10b981→#059669` (contraste AA sobre blanco), destructive `→#b91c1c`. `color-scheme: light`.
- **Rampas semánticas invertidas 50↔950** (150 tokens: ink, danger, warn, info, ok, accent2 + sufijos): la semántica de los 758 usos quedó espejada sin editar ningún archivo de página. Ej.: `bg-ink-800` pasó de panel oscuro `#1e293b` a panel claro `#e2e8f0`.
- **Tipografía**: body `17px` + stack sans (`system-ui, -apple-system, Segoe UI, Roboto...`); escala: h1 28px, h2 22px, h3 18px.
- **Glassmorphism dark eliminado** (17 swaps): `bg-white/[0.02–0.09]` → `bg-canvas`/`bg-ink-100/200` sólidos (checkbox, switch, badge, button, tabs, table, select, dialog, progress, skeleton).
- **Hex dark hardcodeado → tokens** en `ui/card.tsx` (`#191a1b/60` → surface blanco + ring), `ui/dialog.tsx`, `ui/select.tsx`, `ui/toast.tsx` (inline + estilo), sombras `rgba(0,0,0,0.8–0.95)` → `rgba(22,24,26,0.25–0.35)`.
- **Login**: grid-lines y viñeta radial ahora grises claras, tarjeta sólida blanca con sombra, glow del logo suavizado, `ring-white/10 → ring-brand/20`, hover del ojo `→ hover:bg-ink-900/60`.
- **Button/tabs**: inset shadows blancas → sombras difusas suaves.
- **Orders**: HTML de export de pedido `#0f172a/#1e293b` → blanco/gris claro.
- **Overlay de dialogs**: `bg-black/70` → `bg-ink-950/45` (más suave en claro).
- **Corrección durante el proceso**: un swap de texto (ink-100/200→800/700) fue revertido — tras invertir la rampa, ink-100/200 ya SON oscuros; los títulos originales quedaron correctos sin cambios de archivo.
- **Verificado**: `tsc` limpio; capturas de login, dashboard, POS, productos, admin y settings — sin texto invisible ni paneles oscuros residuales.

### 2026-12-08 — Ventana Administración — commits `7092e2cb`, `faf2e361`, `88f82d64`
- Nueva `/admin` (solo ADMIN): tarjeta de horas de apertura de caja (1–720 h) con estado en vivo, badge "Sin guardar", última apertura.
- Sidebar: enlace Administración (Settings2) en sección admin; gate `/admin` para CASHIER/HELPER.
- `next.config.ts`: dominio tailscale en `allowedDevOrigins` para acceso por funnel en dev.
- Acceso externo: `https://riz0308.tail0820b4.ts.net:8448` (puerto dedicado porque `/api` en la raíz del funnel pertenece a otra app).

### 2026-12-08 — Tokens semánticos puente — commits `72b9e84b` (+ análisis)
- 758 clases Tailwind crudas → familias semánticas con hex 1:1 (ver §7.1). Base para el rediseño light.


### 2026-12-21/22 — Notas dic 2026: Administración, respaldos, burbuja IA y publicidad (v0.9.62, sin release)
- **Administración**: secciones desplegables nuevas para "Agente de IA — proveedor" (`ia-config-section.tsx`), "Niveles de cliente" (`niveles-section.tsx`), "Descuentos" (`descuentos-section.tsx`) y "Ventanas visibles para el cajero" (`cashier-windows-section.tsx`). `/admin/ia`, `/niveles` y `/descuentos` redirigen a `/admin` y salen del sidebar.
- **Ventanas del cajero**: `src/lib/window-access.ts` (catálogo canónico + `isWindowAllowed`), `/api/window-access` (GET/PUT ADMIN), `hooks/useWindowAccess.ts`; Sidebar, guard de `(dashboard)/layout.tsx` y paleta filtran por la lista guardada en `AppSetting cashierWindows`. `neverCashier` protege rutas de administración; HELPER conserva sus reglas duras.
- **Respaldos**: `backup-loop` hace primera revisión a los 15 s (catch-up); `BackupConfig.cloud` copia el respaldo a una carpeta sincronizada (Google Drive/OneDrive/Dropbox/otra ruta) con nota en `lastResult`; `retentionDays = 0` = conservar siempre; `POST /api/backup/import` restaura un `backup-*.json` subido (confirmación RESTAURAR) y la ventana tiene el bloque «Importar respaldo desde archivo».
- **Importar/exportar**: ventana con tres bloques diferenciados: datos del propio POS, exportar a CSV (inventario y finanzas) e importar desde otros programas (solo `.dbf`/`.csv`, validado también en servidor con `mode=external` en preview/execute).
- **Agente**: `AgentBubble` global en el layout con render Markdown propio (`src/lib/markdown.tsx`); `/api/agent/chat` acepta HELPER (alcance normalizado). Ventana `/admin/ia` eliminada.
- **Publicidad**: imagen de campaña se guarda en `POS_USER_DATA/campaigns` (corrige EPERM en Windows) y se sirve por `GET /api/campaigns/[id]/image`; `POST /api/campaigns/[id]/proposal` pide al agente (o plantilla) una propuesta editable antes de generar; `PUT /api/campaigns/[id]` edita campaña; `/mensajes` tiene «Crear publicidad», diálogo de propuesta y edición de propuestas con tabla `ProposalOverride` (migración `20261221180000`) vía GET/PUT `/api/promotions/suggestions`. Lista de propuestas capada a 20 con «Mostrar más».
- **Avisos/clientes/pedidos**: `DeliveryNotice.orderId` nullable (migración `20261221181000`, reconstrucción de tabla); aviso WhatsApp con imagen del producto cuando hay pedido (`bridgeSend` con `imageBase64`, soporte en `whatsapp-bridge/server.mjs`), aviso al cajero sin orderId en llegadas directas de stock (`/api/products/[id]/stock`); clientes creados desde WhatsApp para números desconocidos que preguntan catálogo; eliminado el botón final «Crear Pedido» en Nuevo Pedido (queda «Guardar en espera»).
- **Verificado**: `tsc` limpio; build de producción OK; E2E contra standalone con BD copiada: window-access GET/PUT, respaldo con copia en nube y retención 0, import de backup JSON, rechazo de `.txt` externo y CSV OK, override de propuesta, campaña + propuesta + imagen con proveedor simulado (archivo en `POS_USER_DATA/campaigns` y GET 200), `/admin` 200 y redirección de `/admin/ia`.

### 2026-12-22 — Bloque G (experiencia de uso, G1–G6) + datos reales importados en QA (v0.9.62, sin release)
- **G1 cimientos**: `globals.css` estrena escala tipográfica de 5 pasos (`text-caption`, `text-small`, `text-body`, `text-title`, `text-h1` en `@theme`), `font-variant-numeric: tabular-nums` en `body`, foco visible global (`:focus-visible`), `prefers-reduced-motion`, objetivos táctiles de 40 px en `pointer: coarse`. Migración mecánica: **0** usos de `text-[Npx]` en `.tsx` (51 archivos); 32 encabezados `text-2xl font-bold` → `text-h1 font-semibold tracking-tight`. Nuevos primitivos: `ui/confirm-dialog.tsx` (`ConfirmProvider` + `useConfirm`), `ui/empty-state.tsx`, `ui/loading-state.tsx`, `lib/errors.ts` (`friendlyError`/`apiError`). `button.tsx`: `disabled:opacity-50` + `cursor-not-allowed` (antes `bg-ink-200`/`text-ink-500`, ilegible en oscuro). `Skeleton` respeta reduced-motion. Tablas: `TableHeader` sticky (`top-0 z-10 bg-surface`).
- **G2 fricción**: los 11 `confirm` nativos y los 2 `alert()` del cierre de turno migrados a `ConfirmDialog`/`toast` (botón con verbo + objeto; el diálogo no se cierra si falla el corte). `catch {}` mudos de `orders` (pendientes y cálculo) con mensaje + «Reintentar»/`console.warn`; `StockAlertBanner` y `ReminderStack` con `console.warn`. Encabezados en inglés (`Sales History`, `Departments`, `Users`, `Payment Methods`) a español. Acentos y `bg-line`→`bg-surface` en inputs de Clientes e Importar. `aria-label` en todos los botones `size="icon"` de Sidebar/POS/Productos/Clientes. `aria-live` en errores de formulario de producto y contador de resultados del POS. Login: error de conexión legible en claro/oscuro + botón «Reintentar».
- **G3 POS**: carrito persistente por usuario (`src/store/pos-store.ts` con `persist`, clave `pos-cart-<userId>`, `savedAt`, `CART_TTL_MS` 12 h; aviso «Recuperar venta / Descartar» si es viejo; se limpia al cobrar y al cerrar sesión). Cantidad editable con doble clic (respeta stock), miniaturas `ProductThumb` de 32 px en resultados (`imageUpdatedAt` de `view=pos`), chips «Recientes» (localStorage `pos-recent-<userId>`), toast al añadir por escaneo, pistas atenuadas según contexto + `F5 huella` (atajo real), botón Cobrar con pista «Agrega productos para cobrar», búsqueda de cliente por nombre o teléfono con alta rápida («Cliente no encontrado — ¿crear?» → `POST /api/customers`). Cualquier diálogo abierto bloquea los atajos de una tecla (`confirmOpen` incluido).
- **G4 inventario y tablas**: filtros avanzados plegados en «Más filtros» con contador y «Limpiar filtros»; filtros reflejados en la URL (`dep, prov, estado, tipo, precioMin…`) para enlaces compartibles; acciones de fila siempre visibles; badge de stock con texto (`Cero`, `· Bajo`); estado vacío con «Quitar filtros»; `EmptyState` + «Ver últimos 30 días» en Reportes.
- **G5 navegación**: `Header` muestra el título de la ventana (`titleForPath` en `shortcuts.ts`) y el nombre del negocio como texto secundario + `document.title`; `Sidebar` con búsqueda local («Buscar ventana…»), grupos «Operación» / «Administración», `aria-current`, barra activa y tooltip con el atajo (`G luego P`); `shortcuts.ts` documenta F3, F5, N, Supr, +/− y Esc del POS; la paleta y `G+letra` respetan `cashierWindows`. `useWindowAccess` cachea en `localStorage` (TTL 5 min) y el layout muestra un esqueleto del armazón en vez de pantalla vacía. `ConfirmProvider` envuelve el dashboard.
- **G6 entrada**: botón de login sólido (`bg-brand-strong`), inputs `h-11`, wizard de `setup` con «Paso X de Y», barra de progreso y `aria-current="step"`.
- **G3.5 pedidos**: la lista tiene pestañas «Por recibir / En espera / Historial» con contadores. **G3.6 administración**: índice de anclas a las secciones (`#sec-ia`…).
- **Datos reales en QA**: respaldo `backup-2026-12-22T17-09-10.json` (29 MB, Kingston) importado con `POST /api/backup/import` contra el standalone y BD copiada (`/tmp/qa-pos.db`): 22 tablas restauradas — 11 usuarios, 7 078 productos, 3 071 ventas, 4 952 líneas, 3 304 entradas de caja, 13 440 auditorías, 2 392 lotes. Login de prueba insertado tras el restore (`qa_plan`, ADMIN) y apertura de caja registrada en el flujo real.
- **Verificado**: `npx tsc --noEmit` limpio; `npx vitest run` 26 archivos / 180 pruebas en verde; `npm run build` OK; E2E con `chrome-headless-shell` + CDP sobre el standalone (1440×900, claro y oscuro): 0 errores de consola; `h1` correcto en /pos, /products, /customers, /sales, /orders, /admin, /reports; carrito de 2 productos sobrevive F5 (`pos-cart-18`), `N` abre el `ConfirmDialog` («¿Empezar una venta nueva?»), globo del asistente abre, «Más filtros» despliega, ancla de Administración lleva a `#sec-ia`, `/admin/ia` redirige a `/admin`. Capturas en `docs/images/qa-g-2026-12-22/` (24 imágenes claras/oscuras + POS + confirmación + asistente).

### 2026-12-22 — Verificación final de los bloques A–D + G con el respaldo real (v0.9.62, sin release)
- **Auditoría y cierre de huecos**: `/api/agent/chat` ahora devuelve `markdown: true` (contrato de C.2); se añadió `aria-label` a los 24 botones de icono que faltaban en 14 archivos (meta G.4: 43/43); en Usuarios el estado pasa a «Activo/Inactivo»; los `aria-label` nuevos de Pedidos usan `order.id` (corrige error de tipo de `Order`).
- **Datos reales**: `backup-2026-12-22T17-09-10.json` (29 MB) restaurado con `POST /api/backup/import` en copia aislada `/tmp/qa2-pos.db` → 22 tablas, 45 603 registros (11 usuarios, 7 078 productos, 3 071 ventas, 4 952 líneas, 2 392 lotes, 3 304 cajas, 13 440 auditorías). Rechazo 400 para `app:"otro"`; modo `external` rechaza .txt/.json/.xlsx y acepta CSV.
- **Ventanas del cajero**: sesión CASHIER real con lista `["/","/pos","/reports"]` ve solo esas + Cuenta/Configuración y `/customers` cae a `/`; HELPER real no ve Productos/Proveedores/Pedidos ni accede por URL; ADMIN intacto.
- **Respaldos**: `retentionDays=0` conserva el archivo viejo; `=1` lo elimina; `cloud.path=/tmp/qa2-cloud` recibe la copia y `lastResult` lo reporta.
- **IA/publicidad**: proveedor OpenAI-compatible simulado → probe OK, chat con Markdown, propuesta `source:"agente"` (y `plantilla` al apagar), PNG 512×512 en `POS_USER_DATA/campaigns` servido por `GET /api/campaigns/1/image`; sin `imageModel` → 409 `needsCanvas`. Override de propuesta: PUT → `edited:true`, reset lo borra.
- **E2E navegador**: 0 errores de consola; `h1`/`title` correctos; carrito de 2 productos sobrevive F5 (`pos-cart-21`); `N` abre ConfirmDialog; «Más filtros» despliega; pestañas de Pedidos 16/6/3; 29 capturas nuevas en `docs/images/verificacion-final-2026-12-22/` y reporte `docs/INFORME-MEJORAS-2026-12-22.html` (+ PDF, 24 páginas).
- **Verificado tras los cambios**: `npx tsc --noEmit` limpio; `npx vitest run` 26 archivos / 180 pruebas; `npm run build` OK.

### 2026-12-23 — Plan de comodidad y diseño (H1–H5, primera entrega)
- **H1 cimientos**: tokens cálidos (papel `#f7f4ee` / grafito `#141311`), `Instrument Sans` + `Geist Mono` vía `next/font` (fallback sistema), tokens `text-figure`/`text-figure-lg` y `shadow-card`/`shadow-float`; 0 gradientes, 0 sombras verdes, 0 `font-bold`/`font-extrabold`, 0 `uppercase`, 0 `transition-all`/`hover:scale`; 57 emojis sustituidos por iconos lucide (Finanzas con mapa `CategoryIcon`, Importar, Pedidos, POS, WhatsApp, correo); traducciones pendientes de Usuarios/Departamentos/Métodos de pago/Ventas; dashboard con un solo `h1` (Header), título “Hoy”, fecha sin `capitalize`, dinero con `formatCurrency`, tarjeta de ingresos neutra con línea de ticket; `Kbd` (`ui/kbd.tsx`) y helpers `formatDateShort`/`formatDateTime` en `lib/utils.ts`.
- **H2 POS**: buscador y barra de pistas en flujo (sin capas absolutas); panel derecho tipo ticket (subtotal/total con líneas punteadas, mono tabular, Total `text-figure`); selección de resultados con `↑/↓` y `Enter`; F3 enfoca “Efectivo recibido” y `Enter` confirma; “Vaciar” y `N` usan toast con **Deshacer** (8 s); **venta en espera** en `localStorage` (`pos-parked-<userId>`) con diálogo Retomar/Descartar; pistas con `<Kbd>`.
- **H3 ventas**: chips “Hoy · Ayer · 7 días · 30 días”, botón Filtrar alineado a 44 px, fecha con `formatDateTime` (una línea), textos en español.
- **H4 caja/pasos**: cierre de turno con “Esperado en caja” (apertura + efectivo neto del preview) y “Diferencia” en vivo; `OnboardingCard` descartable en el dashboard.
- **H5 paleta**: `Ctrl+K` añade acciones (Nueva venta, Nuevo cliente, Nuevo producto, Ventas de hoy, Administración, Exportar inventario CSV) filtradas por rol/ventanas; `?nuevo=1`/`?nueva=1` abren el diálogo o enfocan la búsqueda.
- **Verificado**: `npx tsc --noEmit` limpio; `npx vitest run` 26 archivos / 180 pruebas; `npm run build` OK (aviso preexistente: falta `whatsapp-bridge/node_modules/baileys` en este entorno).
- **Pendiente de este plan**: tabla de Productos (anchos/teclado/vistas), recepción de Pedidos por lista/escáner, bandeja única de Avisos, resúmenes en `CollapsibleSection` de Admin, borradores de formularios, favoritos/más vendidos y `F4` cliente, búsqueda global de productos/clientes en la paleta, video de historia opcional.

### 2026-12-23 — Identidad Helios + arte 1-bit dithering
- Decisiones **D1–D5 aprobadas** (dirección papel térmico, fuentes empaquetadas con fallback, deshacer solo local, venta en espera en localStorage, orden H1→H5).
- Renombrado visible de la app a **Helios** (metadatos/PWA, login, sidebar, header, setup, sync, correos, pedidos, Electron/NSIS, instaladores Windows, workflow de release); `package.json`: `productName`, `shortcutName`, `artifactName` y `nsis.artifactName` = Helios-Setup.
- **Logo e iconos**: sol en 1-bit dithering (Bayer 4×4, 64×64) generado en `public/icons/helios-mark.svg`, variante clara, `icon-{16..512}.png`, `icon-512.ico`, `apple-touch-icon.png`, `favicon.ico`, `og.svg` (1200×630) y `helios-watermark.svg`; el login usa marca de agua y tile papel con el sol; sidebar y placeholder de producto sin imagen usan el sol; `image-rendering: pixelated`.

### 2026-12-23 — Cierre de pendientes H2–H5 (segunda pasada)
- **Productos**: tabla compacta a 1440 (Costo/Stock mín./Proveedor visibles desde `2xl`), Precio/Stock alineados a la derecha con mono tabular, filas enfocables con teclado (`↑/↓`/`Tab`, `Enter` edita, `A` ajusta stock); vistas rápidas con contador ya existentes.
- **POS**: `F4` enfoca el buscador de cliente; pista y hoja `?` actualizadas.
- **Paleta (`Ctrl+K`)**: búsqueda global con debounce de 200 ms en `/api/products` y `/api/customers`, resultados con precio/stock o teléfono, `Enter` abre `/products?q=` o `/customers?q=`.
- **Clientes**: admite `?q=` para búsqueda directa.
- **Pendiente honesto**: bandeja única de Avisos (`NoticeCenter`), resúmenes `summary` en Admin, borradores de formularios, recepción de Pedidos como lista/escáner, favoritos/más vendidos en POS, tema automático por hora y video de historia (opcional) no se implementaron en esta pasada.

### 2026-12-23 — Pendientes H2–H5 cerrados
- **Avisos**: `NoticeCenter` en el Header (campana + contador, panel lateral con stock sin existencia, llegadas de pedidos, Atender, Posponer 1 h con localStorage, Reconoce/Confirmar); los banners de stock/entrega dejaron de renderizarse en el layout.
- **POS**: mosaicos “Más vendidos” (últimos 30 días) vía `GET /api/products/popular`; `F4` enfoca cliente (ya en commit previo); `Ctrl+K` busca productos/clientes.
- **Administración**: `CollapsibleSection` acepta `summary` y lo muestra cerrado; resúmenes en IA, Niveles, Descuentos, Ventanas, Importar, Reportes y Sincronización.
- **Pedidos**: recepción con contador “Producto X de Y”, botón “Recibir todo” y `Enter` avanza a la siguiente cantidad.
- **Clientes**: borrador automático del alta en localStorage, se restaura al abrir y se limpia al crear.
- **Tema**: botón “Automático” (oscuro 20:00–07:00) en `UserThemeToggle`, persistido en localStorage y en la BD.
- **Opcional no incluido**: video de historia (marcado como opcional en el plan).
- **Verificación**: `npx tsc --noEmit` limpio; `vitest` 26 archivos / 180 pruebas en verde.

### 2026-12-24 — Fix “Fechas inválidas” en Nuevo Pedido basado en ventas
- Causa: al cargar el rango del último pedido, `timeFrom`/`timeTo` pueden venir con segundos (`09:46:43`); el API `sales-summary` concatenaba `:00` y producía `09:46:43:00` → `new Date()` inválido → 400 “Fechas inválidas”.
- Fix: `parseLocal` en `src/app/api/orders/sales-summary/route.ts` acepta `HH:MM` o `HH:MM:SS`, valida rangos y marca fin de rango con `.999` ms; `timeFrom` del diálogo usa `step={1}`. Verificado con los valores reportados (`18/12/2026 09:46:43` → `24/12/2026 07:32:51`).

### 2026-12-24 — Paquete de cambios solicitados (v0.9.66)
- **Pedidos**: botón para eliminar pedidos (usa `DELETE /api/orders/[id]` existente, con confirmación).
- **Aviso de actualización**: contraste corregido (`text-fg`, `border-line`, error `danger-600/300`).
- **Inventario**: la cápsula de stock muestra el número real (incluye negativos, p. ej. `-1`) en mono tabular y ancho mínimo; filtros del lado del buscador rediseñados como píldoras segmentadas sin apariencia de botón.
- **Logo/Electron**: marca Helios 1:1 en sidebar/login (tile oscuro con sol claro, colores invertidos); iconos PNG/ICO/favicon/apple/OG e `installer-header.bmp` invertidos; logo de empresa (Configuración) se guarda al instante, refresca el sidebar y sustituye a Helios arriba a la izquierda con recorte 1:1.
- **Finanzas**: ventana retirada de menú, atajos y acceso; código y cálculos conservados en `finance/finance-content.tsx`; `/finance` redirige a `/`.
- **Usuarios**: teléfono de WhatsApp opcional al crear/editar, guardado en `User.whatsappPhone` (con validación y unicidad), visible en la tabla; pestaña WhatsApp ahora remite a Usuarios para vincular.
- **WhatsApp**: bridge instala `baileys`/`qrcode` y genera QR verificado localmente (petición real a `/qr` con QR); refresco del QR cada 4 s y errores visibles; número de proveedor detectado por `Supplier.phone` con respuestas de proveedor; números desconocidos siempre se atienden como clientes; avisos de pedido/corte admiten varios teléfonos separados por coma (límite 500).
- **Widgets**: `dashboard.widgets` en AppSetting; API `/api/dashboard-widgets` (GET autenticado, PUT admin); Admin → Widgets del dashboard (activar/ordenar); tarjetas del dashboard condicionadas.
- **Paisaje**: imagen 6:1 generada con `flux-3-image-klein` (prompt de campo de trigo + sol), convertida a matriz de puntos 1-bit `144×24` en `WheatField.tsx` (currentColor: negro en claro, blanco en oscuro, responsive).
- **Verificación**: `tsc` limpio, `vitest` 26/180 en verde, bridge QR probado con Baileys real.

### 2026-12-24 — Ajustes visuales finales (v0.9.67)
- **Productos**: la cápsula de stock muestra el número real (negativos incluidos, p. ej. `-1`) en mono tabular y ancho mínimo centrado, sin texto «Bajo»/«Cero» que deforme la tabla; el aviso de stock bajo queda como `title`.
- **Productos · filtros**: fila rápida rediseñada como rail de píldoras segmentadas (contenedor redondeado, punto de color por estado, contador numérico en cápsula mono, activo en tinta y hover suave), sin apariencia de botón.
- **Dashboard · widgets**: el orden guardado por el administrador ahora sí se refleja en el tablero (contenedor flex + `order` por widget según `/api/dashboard-widgets`).

### 2026-12-24 — Escáner, QR en el instalador e icono de Windows (v0.9.68)
- **POS · escáner**: al pulsar `Enter`, primero se resuelve el código exacto con `lookupExactBarcode()` (consulta `/api/products?field=barcode`) y solo si no hay código se usa el resultado resaltado; se añadió `scanGuardRef` para que el auto-agregado del debounce no duplique el producto. Antes el `Enter` del lector añadía `products[activeIdx]` (lista aún no refrescada) → siempre el mismo producto.
- **WhatsApp · QR**: verificado que `prepare-standalone.js` copia `whatsapp-bridge/` (server.mjs + node_modules de Baileys/qrcode) a `.next/standalone/whatsapp-bridge` y que el puente responde `/qr` con un QR real; el fallo visto en dev era el error de compilación de `instrumentation.ts` → `inbound.ts` que tumbaba `/api/whatsapp` mientras se editaba (corregido). La página ya muestra el error si el puente no arranca.
- **Windows**: exe con icono Helios incrustado (`win.icon: icon-512.ico` y se quitó `signAndEditExecutable: false`); ventanas de Electron con `icon: APP_ICON` y `app.setAppUserModelId('com.possystem.app')`.
- **Administración**: el índice de secciones incluye “Widgets del dashboard” (`sec-widgets`).
- **Verificación**: `tsc` limpio, `vitest` 26/180 en verde.

### 2026-12-24 — Pestañas, rediseño de filtros y Configuración (v0.9.69)
- **Proveedores + Departamentos**: una sola ventana `/suppliers` con pestañas tipo píldora (Proveedores / Departamentos); `/departments` redirige a `/suppliers?tab=departments`. El enlace de la barra lateral queda como "Proveedores y dptos." y `WINDOWS` ya no lista `/departments`.
- **Píldoras reutilizables**: `src/components/ui/pill-tabs.tsx` (`PillTabs`, `PillButton`). La píldora activa usa `bg-fg text-canvas` (se ve en tema claro y oscuro; antes el texto fijo `#f7f4ee` desaparecía en oscuro).
- **Productos**: buscador en fila exclusiva (sin botones ni selects); rail de estado en píldoras; "Más filtros", "Escanear" y "Limpiar" como píldoras; el panel "Más filtros" se rediseñó en tarjetas Clasificación (4 selects) + Rangos (8 numéricos) con botón Cerrar. Los selects de departamento/proveedor/estado/tipo viven ahora dentro de Más filtros.
- **Dashboard · paisaje**: fuente regenerada con flux-3-image-klein (panorama 4032×672 compuesto con dos laterales sin sol), dithering Floyd–Steinberg a matriz 1-bit de **432×72** (antes 144×24), guardada como máscara PNG en `src/components/wheat-mask.ts` y pintada con `bg-fg` (tinta/oscuro según el tema). Verificado por CDP: 1084×181 px, ratio 6.0.
- **Configuración**: barrido de clases legacy `ink-*` a tokens del tema (papel/grafito), tarjetas con `shadow-card`, iconos legibles en claro/oscuro y pestañas: Negocio y apariencia (solo ADMIN), Conexión, Impresora, Internet (relay).
- **Mi cuenta (ADMIN)**: sección "Barra lateral" con interruptores por ventana para ocultarla del menú; las ocultas aparecen como accesos directos en "Ventanas en Mi cuenta". Setting `sidebar.hidden` + `/api/sidebar-prefs` (GET autenticado, PUT ADMIN) + `useSidebarPrefs` + `Sidebar` las filtra.
- **Verificación**: `tsc` limpio, `vitest` 12 archivos / 98 pruebas en verde, `npm run build` OK; E2E CDP sobre copia de la BD: fila de búsqueda exclusiva (0 botones), contraste de píldora activa en claro (15.6:1) y oscuro (15.4:1), 4 selects + 8 rangos en Más filtros, tabs de proveedores/departamentos con URL, tabs de Configuración, ocultar/mostrar "Reportes" en Mi cuenta (sidebar y API) y paisaje 6:1 con máscara.

### 2026-12-24 — Subida masiva de precio público (v0.9.70)
- **Ventana**: botón "Subir precios" en la cabecera de Productos y barra de selección sobre la tabla; casillas por fila + casilla de cabecera para la selección manual (se conserva entre páginas). El diálogo `products/price-update-dialog.tsx` tiene 4 pasos: criterios, selección manual, fórmula y vista previa.
- **Criterios combinables (AND)**: texto (nombre/código), departamento, proveedor (incluye "sin proveedor" y las líneas de proveedor del producto), estado, precio, costo, stock y **margen de ganancia** mín/máx (%). La selección manual se une (OR) a los criterios. Checkbox "Omitir sin costo (costo ≤ 0)" para los que llegan por criterios; un producto sin costo elegido a mano bloquea con error explícito.
- **Fórmula segura** (`src/lib/price-update.ts`, sin `eval`, 27 pruebas): `x` = `cost`; acepta números, `+ - * / ( )`, `%` (= porcentaje del costo: `x+35%` = costo + 35 % del costo), `× ÷ −` del teclado; `x+5`, `x+35%`, `x/0.70`, `(x+2)*1.2`. Redondeo a 2 decimales por defecto o **al entero mayor** (`roundCeil`, con mitigación de coma flotante: 10·1.1 → 11, no 12). Sin redondeo se guarda con centavos.
- **API** `POST /api/products/price-update` (ADMIN; 401/403): `{ formula, roundCeil, criteria, ids, skipNoCost, allowBelowCost, dryRun, expected }`. El servidor recalcula todo con el mismo módulo puro; `dryRun:true` devuelve conteos, muestra (≤200), errores, estadísticas y `checksum`. Aplicar exige `expected:{count,checksum}` (409 `STALE_PREVIEW` si cambió algo), bloquea fórmulas inválidas (400 `INVALID_FORMULA`), productos que dan precio ≤ 0 (400 `INVALID_TARGETS`), resultados bajo costo sin `allowBelowCost` (400 `BELOW_COST`) y conjuntos vacíos/sin cambios. Escribe con `updateMany` agrupado por precio dentro de una transacción (timeout 120 s), registra `sync_log` en lote (`logChangesBulk` en sync-engine), un evento SSE `product:update {bulk:true}` y una entrada de `audit_logs` con fórmula/criterios/muestra.
- **Extras**: `GET /api/products?view=pick` (lista ligera para el buscador manual, permite `active=all`); `skipNoCost` aplica solo a criterios; margen = (precio − costo) ÷ precio; se marcan saltos >3× (aviso) y bajo costo.
- **`cn` con tokens de tamaño**: `tailwind-merge` tomaba `text-caption`/`text-small`… como COLOR y al combinarlos con `text-canvas` en `PillButton` descartaba el color (la píldora activa quedaba con texto del mismo color que el fondo). `src/lib/utils.ts` ahora extiende `font-size` con `text-caption|small|body|title|h1|figure|figure-lg` (+ `src/lib/utils.test.ts`).
- **Pruebas**: `src/lib/price-update.test.ts` (27 casos: fórmulas, redondeo, criterios, unión, errores, checksum); E2E API con copia de BD: dryRun, x+35%, x+5, x/0.70, roundCeil, unión criterios+manual, sin costo, bajo costo, checksum 409, aplicación real (37+1 productos), re-aplicación 409, allowBelowCost, 403 cajero, 401 sin sesión.

### 2026-12-24 — Historial y deshacer de la subida de precios (v0.9.71)
- **Modelo `PriceUpdateBatch`** (tabla `price_update_batches`, migración `20261224210000_price_update_batches`): cada aplicación guarda TODOS los items `{id,name,oldPrice,newPrice}` + fórmula, redondeo, criterios, conteos, totales, checksum y usuario; la fila se crea en la MISMA transacción que los precios.
- **API**: `GET /api/products/price-update/history?limit=15` (ADMIN) y `POST /api/products/price-update/history/[id]/undo` (ADMIN). `planPriceUndo` (lib pura, con pruebas) revierte solo los productos que siguen con el precio que dejó la subida (epsilon 0.005), cuenta los que ya estaban en el precio anterior y los inexistentes, y reporta como conflicto (sin tocarlos) los que cambiaron después; si no hay nada que revertir y sí conflictos → 409 `UNDO_CONFLICTS` sin marcar el lote; deshacer dos veces → 409 `ALREADY_UNDONE`. Revertir usa `updateMany` agrupado, `logChangesBulk`, broadcast `product:update {bulk:true,undo:true}` y audit con lista de conflictos.
- **UI**: botón de historial (icono `History`) junto a "Subir precios" → `products/price-update-history-dialog.tsx`: lotes con fecha, usuario, fórmula, conteos, sumas y estado (Aplicada/Deshecha); "Deshacer" pide `ConfirmDialog` y muestra los conflictos si los hay; al deshacer se refresca la tabla y se limpia la selección.
- **Última fórmula**: el diálogo recuerda fórmula, redondeo y "omitir sin costo" aplicados (`localStorage` `pos.priceUpdate.last`).
- **Migración en dev**: `prisma migrate deploy` falla por P3009 histórico (`20260819000000_add_box_management` ya figuraba como fallida); se aplicó el SQL a la BD dev con `node:sqlite` + registro en `_prisma_migrations`. En clientes la reconcilia `electron/init-db.js` (CREATE TABLE IF NOT EXISTS) al arrancar.

### 2026-12-24 — Exportar la lista de cambios de precio para el personal (v0.9.72)
- **`GET /api/products/price-update/history/[id]/export`** (ADMIN): CSV (UTF‑8 con BOM, comas, `\n`) de todos los productos del lote con columnas `codigo_barras, producto, precio_compra, precio_anterior, precio_nuevo, diferencia, variacion_pct, margen_anterior_pct, margen_nuevo_pct`, ordenado por nombre; archivo `cambio-precios-lote-<id>-<AAAA-MM-DD>.csv` (`Content-Disposition: attachment`, `Cache-Control: no-store`).
- **Items del lote**: desde v0.9.72 `price_update_batches.items` guarda también `barcode` y `cost` (precio de compra del momento); los lotes viejos se completan con el producto actual si faltan.
- **UI**: tras aplicar, el toast incluye el botón **"Descargar lista de cambios (CSV)"**; el historial tiene **"Exportar CSV"** en cada lote (aplicado o deshecho). Descarga con el helper `src/lib/download.ts` (`downloadFromUrl`, mismo patrón ancla+blob que el "Exportar CSV" de Productos, válido para navegador y Electron).

### 2026-12-24 — Tema persistente, escape de caja en el servidor, ventanas del cajero en Mi cuenta y widgets nuevos (v0.9.73)
- **Paleta/fuente del negocio desde la BD en el primer pintado**: `src/app/layout.tsx` lee `businessPalette`/`businessFont` de AppSetting y emite `<style id="pos-theme">` con `themeCss()` (`:root{…claro}` + `:root.dark{…oscuro}`) y `data-palette`/`data-font` en `<html>`. `ThemeApplier` re-aplica leyendo esos atributos (localStorage solo respaldo); Configuración actualiza los atributos al guardar y lee el tema vigente del DOM. Las fuentes distintas de "sistema" ahora sí fijan `--font-sans`. El color ya no depende de cookies/localStorage: sobrevive cerrar la app, cambiar de equipo o limpiar storage.
- **Escape del modal de inicio de caja**: nuevo `POST /api/cash-opening/escape` (valida la palabra en el servidor; antes el GET enviaba la palabra a todos los clientes y la comparación se hacía en el navegador sin auditar nada). `GET /api/cash-opening` ya no devuelve `keyword`, solo `escape.enabled`; al acertar marca `lastCashOpening` y registra auditoría `cash_escape`; incorrecta → 401; desactivado → 400 con explicación. El modal muestra SIEMPRE "Tengo una palabra clave" y, si no está activada, dice dónde activarla. `/admin`: las tarjetas de caja llevan `id="sec-caja"` / `id="sec-escape"` y aparecen en el índice de secciones.
- **Barra lateral / Mi cuenta**: `src/lib/sidebar-nav.ts` es la fuente única de enlaces (`SIDEBAR_LINKS`); `Sidebar.tsx` deriva sus grupos de ahí y `HIDEABLE_WINDOWS` solo incluye ventanas con enlace real en la barra (quedan fuera `/vencimientos`, `/importar` y `/sync`, que no hacían nada al ocultarlas). `/admin/whatsapp` añadido a `WINDOWS` (`neverCashier`) → ya se puede ocultar. `/account` añade la tarjeta **Ventanas del cajero** con `CashierWindowsSection` (atajos: Sugerida / Todas las permitidas / Ninguna + texto de la sugerencia de fábrica).
- **Dashboard**: fuera `OnboardingCard` ("Primeros pasos" con 4 tareas fijas; archivo eliminado). Widgets nuevos en `DASHBOARD_WIDGETS`: `calendar` (`AgendaWidget`: ocurrencias pendientes atrasadas + próximos 7 días, marca "para ti" si la tarea es de uno), `weekSales` (`WeekSalesWidget` + `GET /api/dashboard/sales-week`, mini barras de 7 días) y `quickActions` (atajos filtrados por las ventanas del rol). `normalizeWidgets` migra la lista antigua literal (wheat, kpis, inventoryFilters, alerts) a la nueva de 7.

### 2026-12-24 — Pasada de diseño (unslop): contraste AA, rampa oscura más profunda, menos cajas y layout responsive (v0.9.74)
- **Diagnóstico**: 151 usos de `text-(ok|warn|info|danger)-300/400` (sin variantes `dark:`) escritos para tema oscuro → en claro quedaban en 1.3–1.9:1 («Admin» 1.51, «Vencen hoy» 1.40, «-$366.00» 1.88, acciones de auditoría 1.31). Botones blancos sobre emerald-600 (3.7:1) en claro y sobre el verde claro en oscuro (`bg-brand` + `text-white`). Scrollbar con hex fijos (#d6cfc2) → clara en oscuro. Logo con fondo `#f7f7ee` fijo → cuadrado blanco en oscuro. Overlay de diálogo `bg-ink-950/45` → blanco en oscuro (la rampa ink se invierte). `bg-ink-*`/`text-ink-*` (slate frío) en setup/register/command/badges → tarjetas azul-gris sobre papel. `/setup` con tarjetas `bg-ink-800`. `/account`, `/importar` y `/calendar` con `max-w-*` centrado (espacio muerto). Tarjetas con sombra + anillo + fondo + filas en caja dentro de la tarjeta.
- **Tokens** (`globals.css`): claro `canvas #f3efe7 / surface #fffefb / surface-2 #faf7f1 (antes = surface) / surface-3 #ece6da`, `fg #1b1813`, `muted #554e44` (7:1), `subtle #6b6255` (5:1), `line #e0d9cc`, `line-strong #c9bfae`. Oscuro `canvas #0a0908 / surface #1a1815 / surface-2 #211e1a / surface-3 #2c2822` (escalones 1.12 / 1.07 / 1.21, antes 1.07/1.0/1.14), `fg #f7f3ec`, `muted #bdb5a6` (8.7:1), `subtle #9a9182` (5.7:1), `line #443e35` (~1.7:1 vs surface), `line-strong #5c5346` (~2.4:1), `shadow-card: 0 0` (en oscuro la profundidad es por escalón y pelo), `shadow-float` más profunda. Scrollbar con `color-mix(var(--color-fg))`.
- **Paletas AA** (`themes.ts`): claro emerald #047857 (5.48:1 con blanco), teal #0f766e, naranja #c2410c, rosa #be185d; `ok-700` = tono de texto (claro oscuro / oscuro claro). Oscuro violeta #a78bfa (4.18 → 6.5 en surface). Pruebas nuevas de contraste WCAG AA por paleta en `themes.test.ts`.
- **Barrido global (54 archivos)**: `text-<sem>-300/400/500/600` → `-700` (en oscuro la rampa invierte y sigue siendo claro); `bg-brand-strong` → `bg-primary`; `text-white` sobre primario → `text-primary-foreground`; chips sólidos `bg-warn-600 text-white` → `bg-warn-700 text-canvas` (auto-invierte); `bg-ink-*`/`text-ink-*` de UI activa → tokens (`bg-fg/[0.06]`, `surface-3`, `fg-subtle`); banners de aviso con tintes oscuros fijos → `bg-danger-500/10` + texto de tokens; `setup`/`login`/`register` a tokens; `dialog` overlay `bg-black/60`; `command` a `bg-surface-2`.
- **Primitivos**: Card sin sombra (`ring-1 ring-line/70`), padding 16 → 20 en `sm`; Button `bg-primary text-primary-foreground`, outline/secondary/ghost con `bg-fg/[0.0x]` (sin slate frío), foco con ring-offset; Badge con tonos de texto 700 (antes `text-ok-300` = 1.5:1 en claro), secondary sin anillo; Input/Select `h-10`, foco `ring-primary/20`; TableRow `hover:bg-fg/[0.035]`; PillTabs sin sombra; Switch `bg-primary`/`bg-line-strong`; Skeleton `bg-surface-3`.
- **Layout**: Sidebar `w-60` con borde, aparece desde `md` (antes `lg`), marca `h-14`, filas `h-8`/iconos 16; Header `h-14`; `main` `p-3 md:p-4 2xl:p-6`; `/account` grid 1/2/3 columnas (Barra lateral ocupa 2); `/importar` y `/calendar` a ancho completo.
- **Dashboard**: grid 12 columnas desde `xl` (6 desde `lg`) con `order` por widget: KPIs en UNA tarjeta con tres cifras separadas por pelos (sin chips de icono), Agenda y Ventas en columnas, Accesos rápidos en lista plana (sin recuadros por atajo), filtros y alertas lado a lado; alertas y agenda con filas `divide-y` (sin cajas por fila); gráfica de 7 días con un solo acento (hoy) y el resto en gris.

