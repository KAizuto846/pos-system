# POS System — Diseño de 13 mejoras de valor

> **Documento de diseño funcional y técnico.** Versión 1.0 · 15 de diciembre de 2026 · base: v0.9.24 (`ebf9ef3d`)
> Audiencia: Riz (producto) y quien implemente. Cada sección declara **qué existe hoy en el código**, **qué se añade**, **cómo interactúa con el resto** y **cómo se comprueba**.
> Regla de lectura: todo lo marcado como «estado actual» fue verificado en el repositorio, no supuesto.

---

## Estado de implementación (corte del 15 de diciembre de 2026)

> Este corte sustituye la lectura «qué falta»: el detalle de cada cambio está en la bitácora de `docs/MAPA-MODULOS.md`. En `main` va la versión **0.9.52**, aún **sin release** (el último tag publicado es v0.9.34). Las ideas 1–13 están implementadas en su núcleo; abajo, lo que queda de cada una.

- **Idea 1 (retiro con historial, stock dudoso, sugerencias):** hecho (v0.9.24–v0.9.27). Pendiente: nada bloqueante; el «deshacer retiro» sigue siendo manual.
- **Idea 2 (imágenes de producto):** hecho (v0.9.28).
- **Idea 3 (calendario recurrente):** hecho (v0.9.33). Pendiente: «Saltar esta»/«mover esta» en la rejilla, canales email/WhatsApp y posponer con minutos configurables.
- **Idea 4 (automatizaciones de pedidos):** hecho. Pendiente: bucle `automation-loop` con catch-up al arrancar, disparador por visita/programa, constructor visual de dos columnas y tablas viajando en `sync-engine`.
- **Idea 5 (WhatsApp + agente):** hecho: puente Baileys, agente solo lectura, `notify()` por WhatsApp, entrantes con comandos sin IA, allowlist, rate limit, cola de 24 h si el puente está caído. Pendiente: `generar_reporte` a PDF desde el agente, retención de 180 días y canal de correo genérico en `notify`.
- **Idea 6 (cierre de turno por correo/WhatsApp):** hecho el correo. Pendiente: canal WhatsApp y botón «Reenviar» en la lista de cortes; el envío SMTP real no se probó en E2E (no hay servidor en la máquina).
- **Idea 7 (publicidad, wishlist, aviso de llegada, existencias):** hecho: consentimiento con `optin`/`optout`, baja por STOP, aviso de llegada al recibir y «Reenviar aviso», consulta de existencias con búsqueda difusa, oferta que crea wishlist, `stockDetail`. Pendiente: `WhatsappContact(phoneHash, customerId)` formal, salvaguarda médica en el prompt del agente de clientes y nota propia por producto en «clientes pidiendo».
- **Idea 8 (mensajes y anuncios):** hecho: motor de propuestas, campañas con segmento y envío por ventana/tope, controles lanzar/pausar/reanudar/reintentar, imagen de campaña (modelo o canvas), filtros y detalle en la bitácora. Pendiente: plantillas semilla, editor de segmento con conteo en vivo, «Reanudar» tras terminar, atribución de ventas por `Sale.campaignId` en reportes, imagen como adjunto en el mensaje y envío de imagen en la pieza de canvas con foto real.
- **Idea 9 (descuentos):** hecho: reglas, motor `priceCart`, `/api/pricing/preview`, conexión al cobro con `SaleDiscount`/`couponCode`, `cashierAllowed` y tope de descuento manual. Pendiente: `requireAdminPin` real (hoy se rechaza el exceso en vez de pedir PIN), simulador con margen y generador de códigos en la UI.
- **Idea 10 (niveles de cliente):** hecho (v0.9.25).
- **Idea 11 (inventario):** hecho 11.3 (filtros de API, cambios en lote, motivo obligatorio). Los chips de filtro con contador y `?vista=` en la URL ya están; pendiente: panel lateral por producto con pestañas, selección múltiple en la tabla y columna de rotación.
- **Idea 12 (rentabilidad):** hecho (v0.9.29). Pendiente: tarjeta automática «subir precio si |e| < 1», `DailyMetric` materializada y botones «aplicar».
- **Idea 13 (navegación y teclado):** hecho (v0.9.30). El `N`, la barra de pistas y la selección de línea del carrito con `Supr`/`+`/`−` ya están (esta última sin prueba de navegador). Pendiente: `Ctrl+S`, `F8` (cierre de turno: falta ventana y API) y acciones de productos/clientes dentro de la paleta.
- **Windows / empaquetado (pedido explícito del 15 dic):** `.next/node_modules/@prisma/client-<hash>` y `sharp-<hash>` son symlinks que el paquete no llevaba → fuera del repo el servidor moría al cargar el instrumentation hook. `prepare-standalone.js` ahora los copia dereferenciados y **rompe el build si faltan**; `verifyStandaloneIntegrity()` en `electron/main.js` los verifica al arrancar y avisa claro si faltan. Verificado con el standalone copiado fuera del repo (login 200, puente con QR). **Causa raíz del «no abre»**: `electron/main.js` buscaba `standalone/server.js`, pero el build de Next 16 de este repo deja `.next/standalone/pos-system/server.js`; el paquete mostraba «Instalación incompleta: Falta el servidor (standalone/server.js)». Se añadió `resolveServerDir()` (plano o subcarpeta) y se comprobó con Electron real bajo Xvfb: servidor en :3004, 42 migraciones sin error, `/login` 200 y ventana conectada por SSE. Se añadió además `windowsHide: true` al proceso hijo del puente y un enfriamiento tras fallo (5 min si falta el script, 60 s si no anuncia puerto, 30 s si se cae) para que no lo relance cada 6 s. **No se pudo ejecutar el `.exe` real** (máquina Linux sin wine): queda probar el instalador en Windows.

---

## 0. Marco transversal (aplica a las 13 ideas)

### 0.1 Cinco principios que ninguna idea puede violar

1. **El historial no se borra.** Una venta, un reembolso o un corte son documentos contables. Ninguna función de este documento elimina filas referenciadas por `sale_items`, `refunds`, `supplier_order_items` o `stock_movements`. «Borrar» un producto significa **retirarlo** (conservar la fila, ocultarlo de la operación).
2. **El stock es un libro mayor, no un número.** `StockMovement` es append-only; `Product.stock` es caché (ya documentado en `src/lib/stock-movements.ts`). Cualquier ajuste nuevo escribe movimientos con `reason` y `idempotencyKey`; ninguno escribe `Product.stock` a mano.
3. **El dinero se congela al ocurrir.** Igual que `SaleItem.unitCost` guarda el costo del momento, todo descuento aplicado, precio de promoción o nivel de cliente usado en una venta se **copia** en la venta. Cambiar una regla mañana no reescribe ayer.
4. **Nada de funciones mudas.** Toda capacidad nueva llega con: migración aditiva, API con `auth()` + `logAudit()`, UI, registro en sync/backup, y una prueba real (BD nueva + BD existente + segunda pasada).
5. **Las integraciones externas son opcionales y degradables.** El POS debe operar completo sin WhatsApp, sin correo y sin agente de IA. Si el canal falla, la venta, el cierre o la consulta siguen funcionando y se encola el aviso.

### 0.2 Capa de eventos de dominio (pieza que comparten 6 ideas)

Hoy el POS emite SSE genérico (`src/lib/broadcast.ts`, `/api/events`) y escribe `AuditLog`. Las ideas 3, 4, 6, 7 y 8 necesitan reaccionar a hechos («venta cerrada», «pedido recibido», «lote por vencer», «stock bajo», «corte de turno creado»). Se propone un **bus interno mínimo**:

- `src/lib/domain-events.ts`: `emitDomainEvent(name, payload)` → persiste en tabla `DomainEvent` (id, name, payload JSON, createdAt, processedAt) y hace `broadcast` SSE.
- Consumidores idempotentes (`processedAt` con marca optimista) en un loop en `instrumentation.ts`, igual que `email-report-loop` corre cada 10 min: `whatsapp-loop`, `automation-loop`, `reminder-loop`.
- Motivo de persistir y no solo emitir: el POS corre en equipos que se apagan; un aviso de «producto llegó» no puede perderse porque el equipo estaba apagado. Al arrancar, el loop reprocesa lo pendiente.

Eventos mínimos: `sale.created`, `sale.refunded`, `order.created`, `order.received`, `shift.closed`, `stock.low`, `stock.adjusted`, `batch.expiring`, `stock.suspect`, `calendar.due`.

### 0.3 Registro obligatorio de entidades nuevas

Cada tabla nueva entra en: **(a)** migración con comentarios `--` y solo sentencias aditivas; **(b)** `electron/init-db.js` la reconcilia por DDL solo si es aditiva; **(c)** `prisma/schema.prisma`; **(d)** `src/lib/sync-engine.ts` (caso en el `switch`) si debe viajar entre dispositivos, o declararla explícitamente como **local al equipo** (p. ej. credenciales); **(e)** `src/lib/full-db.ts` y `backup.ts` para respaldo/restauración; **(f)** `scripts/check-schema-drift.sh` en verde; **(g)** prueba de los 4 escenarios de `pos-workflow-checklist` antes de publicar.

### 0.4 Roles y permisos

Roles existentes: `ADMIN`, `CASHIER`, `HELPER` (`src/lib/roles.ts`). Criterio para todo lo nuevo:

- **ADMIN**: configuración (WhatsApp, agente, automatizaciones, niveles, descuentos, promociones), borrado/retiro de productos, ver reportes y campañas.
- **CASHIER**: consultar, vender, recibir pedidos, ver sus propios avisos. No configura ni retira.
- **HELPER**: sin inventario ni pedidos (regla actual del sidebar); solo lo que ya ve.

---

## 1. Retiro de productos con historial y predicción de stock desactualizado

### 1.1 Estado actual (verificado)

- `Product` tiene `active`; el POS filtra `active = true` y `POST /api/sales` rechaza inactivos (v0.9.11).
- `SaleItem.productId` es **obligatorio**; `SupplierOrderItem.productId` es opcional; `StockAlert` y `Refund` referencian producto. Un borrado físico con ventas rompería el ticket → hoy el «delete» de `/api/products/[id]` ya solo borra cuando no hay historial.
- `StockMovement` (append-only) existe con `reason`, `refType`, `refId`, `idempotencyKey`. `StockAlert` registra ventas sin existencia (shortage). `ProductBatch` lleva lotes con caducidad.
- No existe retiro con fecha/motivo, ni detección de descuadre, ni sugerencia de baja.

### 1.2 Retiro, no borrado

Campos nuevos en `Product` (todos aditivos, nullable):

| Campo | Tipo | Para qué |
|---|---|---|
| `retiredAt` | DateTime? | fecha de retiro; null = vigente |
| `retiredBy` | Int? → `User.id` | autor |
| `retireReason` | String `""` | `unsold` (no se surte), `duplicate`, `error`, `discontinued`, `other` |
| `retireNote` | String `""` | texto libre |
| `archived` | Boolean default false | «oculto también para reportes de catálogo» (solo cambia visibilidad, nunca borra) |

**Definición de «retirado»** = `active = false` **y** `retiredAt != null`. El borrado físico queda reservado a productos **sin** ninguna referencia (ventas, pedidos, reembolsos, lotes con movimiento, alertas, wishlist, movimientos de stock). Antes de cualquier borrado físico, el endpoint responde con el inventario de referencias (`GET /api/products/[id]/references`) y solo procede si todas son cero.

Reglas derivadas (todas alineadas con v0.9.11):

1. Al retirar → barcode se libera (`barcode = ""`), igual que hoy con la baja, para que otro producto pueda tomarlo.
2. El producto retirado **sigue** unido a `SaleItem` y aparece en reportes históricos por nombre (que ya snapshotea nombre en ticket; `SaleItem` no guarda nombre — ver 1.5).
3. `GET /api/products?view=pos` excluye `retiredAt != null`; el historial (`/api/sales`, `/api/reports`) no excluye nada.
4. Los reportes nuevos caminan `SaleItem → Product` e incluyen retirados **por defecto** (son historia), con una casilla «solo vigentes» para quien quiera limpiar.
5. `init-db`/reconciliación: `ADD COLUMN` de los 5 campos; ningún `UPDATE` masivo.

**Lo que se gana**: desaparece la necesidad real de borrar filas y se puede ofrecer «dar de baja» con motivo como acción normal (no oculta en un menú de tres puntos).

### 1.3 Algoritmo de sugerencia de retiro (score de baja)

Se ejecuta en `/api/products/retire-suggestions` (ADMIN) sobre una ventana configurable (por defecto 180 días) y sobre productos `active = true`. La sugerencia **no retira**; la UI presenta «retirar / ignorar / revisar».

Para cada producto, con ventas netas en la ventana:

- `v` = unidades vendidas (ventas − reembolsos) en días.
- `u` = unidades recibidas de pedidos en la ventana (o `stock actual + v` si no hay recepciones).
- `última venta` = fecha del último `SaleItem` del producto.
- `d` = días desde la última venta.
- `m` = margen unitario (`price − cost`).
- `s` = stock actual; `min` = `minStock`; `cap` = `max(10, s + v)` para normalizar.
- `días de cobertura` = `s / (v/ventana)` si `v > 0`.
- `tracción` = ventas de los últimos 30 días / ventas del período equivalente anterior.

**Score de candidato a retiro (0–100, mayor = más candidato):**

```
score = 100 * [ 0.30 * (d / D)                       // abandono
              + 0.20 * (1 - min(1, v / (ventana/30))) // poca venta
              + 0.25 * (s / cap)                     // stock atorado
              + 0.15 * (1 - min(1, tracción))         // cayendo
              + 0.10 * (1 - max(0,m/price)) ]         // margen flojo
      − penalizaciones
```

Penalizaciones: −20 si `s == 0` (sin inventario no hay qué retirar; es candidato a «descontinuar», no a retirar), −15 si tiene pedidos `pending` con ese producto, −10 si está en wishlists activas (hay demanda), −10 si es pieza de una caja activa (retirar la caja arrastra la pieza), −15 si su venta en los últimos 30 días es la más alta de su departamento. La salida se clasifica: ≥70 «retirar», 40–69 «revisar», <40 «conservar». `D = 90` (días de abandono que satura el score).

**Por qué este score y no un umbral simple de “sin ventas en X”**: un producto caro sin ventas pero con stock enorme es una decisión distinta a uno barato con tres piezas; separar abandono, stock y margen permite explicar la sugerencia al dueño («$4 200 parados en 18 piezas, sin venta hace 210 días, margen 6%»). La UI siempre muestra los tres números que la producen.

**Acción en bloque**: `/api/products/bulk-retire` con `ids`, `reason`, `note`; cada uno pasa por la misma regla de referencias y auditoría (`entity: product`, `action: retire`). Nunca borra.

### 1.4 Predicción de stock desactualizado (aunque el sistema diga que hay 2, en físico 0)

El insumo más valioso ya existe: **cada venta sin existencia se registra en `StockAlert`** y **cada ajuste es un `StockMovement`**. La señal de desactualización no puede ser solo «stock ≤ 0» (eso es un hecho, no una predicción); se buscan **patrones que preceden** al descuadre:

**Señales por producto (ventana 60 días, normalizadas):**

| Señal | Fuente | Intuición |
|---|---|---|
| `tasa_quiebre` | `StockAlert.shortage` / ventas | vender con stock 0 dos veces en una semana: probablemente el conteo está mal |
| `venta_antes_de_cero` | `SaleItem` cuando `stockBefore < quantity` | ventas que excedieron lo registrado |
| `descuadre_libro` | `sum(StockMovement.delta)` vs `Product.stock` | si difieren > 0, la caché miente (debe ser cero; cualquier valor es bug) |
| `ajustes_frecuentes` | `StockMovement reason in ('adjust','manual')` | mucho ajuste manual = inventario que no se confía |
| `recepción_parcial` | `SupplierOrderItem` con `receivedQuantity ≠ quantity` y sin `received = true` | lo recibido se registró incompleto |
| `reembolsos_al_alza` | `Refund` del producto | devoluciones repetidas sugieren conteo malo |
| `estacionalidad_del_quiebre` | `stock` actual vs vendido 30 d | stock 0 con ventas diarias = no desactualizado, es quiebre real |
| `lote_vencido_no_purgado` | `ProductBatch` con `expiresAt` pasada y `quantity > 0` | el libro cree que hay, físicamente caducó (E)

**Modelo de probabilidad (logístico explicable, no caja negra):**

```
z = b0 + Σ b_i · f_i                          (f_i señales normalizadas 0–1)
p(desactualizado) = 1 / (1 + e^(−z))
```

Coeficientes iniciales propuestos (`b`), fijados por regla y revisables en Administración (ver 1.6):

| Señal | b inicial |
|---|---|
| `tasa_quiebre` | 2.4 |
| `venta_antes_de_cero` | 2.0 |
| `descuadre_libro` | 4.0 |
| `ajustes_frecuentes` | 1.2 |
| `recepción_parcial` | 0.9 |
| `lote_vencido_no_purgado` | 1.5 |
| `estacionalidad_del_quiebre` | −1.6 |
| `reembolsos_al_alza` | 0.6 |
| `b0` | −2.2 |

Con `p ≥ 0.65` se marca `stock_suspect = true` (tabla `StockSuspect`: productId, p, signals JSON, since, status `open|confirmed|dismissed`, evidence, resolvedAt, resolvedBy). El POS muestra un punto ámbar junto al stock en el inventario y una tarjeta en el dashboard «5 productos con stock dudoso» — nunca bloquea la venta; la venta sigue su curso.

**Recalibración sin datos etiquetados**: cuando el admin ejecuta un conteo y corrige (`confirm` en `StockSuspect`), se guarda `y=1` y las señales del momento. Con ≥ 30 confirmaciones, un script `scripts/stock-suspect-calibrate.mjs` corre una regresión logística simple (Newton-Raphson, 4 iteraciones) y propone `b` nuevos en `AppSetting stock.suspect_weights`; el admin ve la propuesta y acepta. Sin datos, se usan los iniciales. No hay promesa de «IA»: es un modelo lineal auditado.

**Refuerzo online (opcional, barato):** `stock.suspect_threshold` (por defecto 0.65) y `stock.suspect_min_evidence` (≥ 2 señales activas) para evitar falsos positivos por una sola venta rara.

### 1.5 Integración y errores

- Al retirar un producto que es **caja** con hijas (`pieceChildren`), se retira también la pieza hija y se avisa; si la caja se reactiva, no se reactiva sola la pieza.
- `SaleItem` gana `productName` (snapshot, migración aditiva) para que un ticket reimpreso en 2028 muestre el nombre aunque el producto cambie de nombre o se retire. Igual `SaleItem.productBarcode` opcional. Esto además endurece la reportística histórica (idea 12).
- Pedidos `pending` que contengan un producto retirado: la sugerencia lo penaliza; el retiro no cancela pedidos, pero recibir un producto retirado muestra «producto retirado» y deja stock igual. Regla: producto retirado no puede añadirse a pedidos nuevos (400).
- Oferta/promoción que referencia un producto retirado: la promoción se marca `paused` automáticamente (idea 9).
- Sync: los campos nuevos de `Product` viajan por el caso `product` existente; `StockSuspect` y `StockRetireSuggestion` son locales al equipo (no viajan) y se recalculan.
- Migración: `ALTER TABLE products ADD COLUMN retired_at DATETIME; ...` con índices `(active, retired_at)` y tabla `stock_suspects`.

### 1.6 Criterios de aceptación

1. Producto con ventas: «retirar» → `active=false`, `retiredAt`, barcode vacío; aparece en historial de ventas y NO en POS; un `POST /api/sales` con su id → 400.
2. Producto sin referencias: el borrado físico sigue disponible y se registra en auditoría.
3. `GET /api/products/retire-suggestions` devuelve los 3 números (días sin venta, stock parado, margen) y un motivo legible.
4. Con 2 `StockAlert` en 7 días + `stock=2`, el producto queda `stock_suspect` y el inventario lo marca; con solo `stock=0` y venta diaria (quiebre real) NO se marca.
5. `sum(StockMovement.delta) - Product.stock != 0` → el producto se reporta siempre (señal dura, sin depender de los pesos).
6. Conteo confirmado actualiza señales; con 30 confirmaciones el script propone pesos nuevos sin aplicarlos solo.

---

## 2. Imágenes sugeridas para productos

### 2.1 Estado actual (verificado)

- `Product` no tiene imagen.
- **Dónde se crean productos** (los 5 puntos reales del código): `POST /api/products` (manual); `POST /api/orders/[id]/receive` (productos fantasma, dos bloques de `product.create`); `POST /api/import/execute` (`createMany` de CSV/XLSX/DBF); `src/app/api/import/route.ts` (alta de importación antigua); `src/lib/pieces.ts` (hija «Pieza de…» generada automáticamente). Cualquier idea de imagen debe cubrir **los cinco**, no solo el formulario.
- POS solo muestra nombre y precio en la búsqueda/tarjeta (`pos/page.tsx`); el carrito muestra líneas. No hay tarjeta con foto.

### 2.2 Modelo y almacenamiento

Un producto puede tener varias candidatas y una elegida. Tablas:

- `ProductImage` (id, productId, source `google|bing|openverse|wikipedia|custom|ai`, url, thumbUrl, title, author, license, licenseUrl, score Float, chosen Boolean, rejected Boolean, createdAt). `url` es la remota; al elegir una, se **descarga y guarda local** (ver 2.4).
- `Product.imagePath` (String nullable) + `Product.imageUpdatedAt`; la imagen servida sale de `public/products/` no de un servicio externo, para que el POS funcione sin internet (requisito del instalador).
- Tamaño: 512×512 máx, JPEG/WebP ≤ 120 KB; se reescala **en el cliente con canvas** al elegir (misma lección de v0.9.8: `sharp` rompía el `.exe` de Windows). En servidor se valida firma y tamaño, nunca se usa `sharp`.

### 2.3 Algoritmo de sugerencia

1. **Consulta limpia**: normalizar el nombre del producto: quitar presentación (`CT/10`, `CAJA`, `SOL 60 ML`, `TAB 20`), marca + sustantivo + dosis. Dejar `nombreBase` y `variante` (`jarabe`, `tableta`, `cápsula`).
2. **Fuentes gratuitas, sin API paga**: Openverse (API gratuita, licencias CC), Wikimedia Commons (API), Bing Image Search API (requiere clave — se omite), Pexels/Unsplash (solo genéricos, no medicamentos), y **fallback generado**: icono por departamento + inicial (SVG propio) cuando no hay resultados con licencia claro.
3. **Puntuación de candidatas** (0–100): `0.40·similitud_texto` (Jaccard de tokens y trigramas del título), `0.20·coincidencia_variante` (jarabe vs tableta), `0.15·resolución_adecuada`, `0.15·licencia_segura` (CC0/CC BY preferidas; no NC si el uso es comercial del negocio), `0.10·sin_marca_registrada_detectada`. Las sugerencias por debajo de 45 no se muestran.
4. **Privacidad de licencia**: para medicamentos se prioriza imagen genérica (caja genérica, frasco) sobre logos de marca; guardar siempre `license`, `author` y `licenseUrl` en `ProductImage` para atribución. La UI muestra «© autor · CC BY 4.0».
5. **Autoasignación controlada**: al crear por importación masiva o recepción de pedido, si la similitud ≥ 75, se asigna la mejor candidata y se guarda como `chosen=true, source=auto`; por debajo, queda pendiente en una bandeja «Productos sin imagen» (no se interrumpe la importación de 500 productos).

### 2.4 Flujo en la UI

- **Crear/editar producto**: bloque «Imagen» con 3–6 miniaturas sugeridas en una tira, un botón «Ver más» que abre un diálogo con búsqueda manual (reutiliza la misma puntuación, pero texto editable) y «Subir mía». Escoger una marca `chosen` y descarga local. En `edges`: ninguna carga masiva en el alta manual.
- **Alta durante pedido**: al recibir un pedido con productos fantasma, el flujo actual crea el producto dentro de la transacción. La imagen se **encola** (`ProductImageJob` o campo `imagePending=true`) y se resuelve después del commit, para no alargar ni romper la transacción (un fallo de red no debe revertir una recepción). El recebedor ve un aviso no bloqueante: «3 productos nuevos sin imagen · revisar».
- **Los otros puntos**: `pieces.ts` hereda la imagen de la caja padre al crear la pieza hija; `import/execute` y `import/route.ts` copian el mismo patrón de encolado y no bloquean la importación.
- **Dónde se ve la imagen** (requisito explícito): solo al **buscar** en la barra de navegación/venta (resultado con miniatura) y en el **carrito**. No en el inventario, no en pedidos, no en el ticket. Esto reduce peso de render y protege contra «fotos que ensucian» una tabla densa; es una decisión de producto y se documenta en `MAPA-MODULOS.md`.

### 2.5 Errores y bordes

- No hay internet: se usa la imagen local si existe; si no, icono de departamento. El job de cola reintenta con backoff (3 veces) y luego deja `pending` visible.
- Imagen remota caída: se valida antes de guardar (`HEAD`/GET con timeout 5 s); si falla, siguiente candidata.
- Placeholder legal: no descargar imágenes de tiendas o con copyright; las fuentes permitidas están en una constante y toda candidata sin `license` se descarta.
- Tamaño de la BD: 500 productos × 100 KB ≈ 50 MB; los archivos van en disco (`public/products/<id>.webp`), no en SQLite. Respaldo: `backup.ts` ya respalda `public/`? **verificar**; si no, incluir `public/products/` en el backup y en `full-db-copy` (excluirlo de la BD evita inflar el standalone).

### 2.6 Aceptación

1. Alta manual muestra sugerencias y permite elegir o subir; la imagen elegida aparece en la búsqueda del POS y en el carrito, y en ningún otro listado.
2. Recepción de pedido con producto fantasma no falla si la búsqueda de imagen no responde (probar con red apagada).
3. Importar CSV con 50 productos no bloquea ni aumenta el tiempo linealmente por imágenes (la cola trabaja después).
4. `Product.imagePath` inexistente → fallback de icono, sin 404 repetidos en consola.
5. Cada imagen guardada conserva licencia/autor; la UI lo muestra.

---

## 3. Calendario recurrente y recordatorios insistentes

### 3.1 Estado actual (verificado)

- `CalendarEvent` (title, description, date, type task|reminder, createdById, assignedToId, done, supplierId). API CRUD en `/api/calendar/route.ts`; UI `/calendar` de 595 líneas. **No hay recurrencia ni notificaciones propias del calendario.**
- Existe `Notification` (para vencimientos) pero sin UI consumidora; `DeliveryNoticeBanner` y `StockAlertBanner` sí son banners en el layout. No hay campana ni toasts persistentes.
- `SupplierVisitOverride` ya resuelve recurrencia con excepciones para visitas de proveedor (patrón a reutilizar).

### 3.2 Modelo

Extender `CalendarEvent` (aditivo): `recurrenceKind` (`none|daily|weekly|monthly|yearly|interval`), `recurrenceInterval` Int?, `recurrenceWeekday` Int?, `recurrenceDayOfMonth` Int?, `recurrenceUntil` DateTime?, `seriesId` Int? (apunta al evento padre), `notifyUntilDone` Boolean default true, `notifyChannels` String default `"inapp"` (`inapp,email,whatsapp`), `completedAt` DateTime?.

- **Materialización**: el evento padre guarda la regla; las ocurrencias futuras se generan bajo demanda (vista del mes) hasta `recurrenceUntil`, y se **persisten** como `CalendarOccurrence` (id, eventId, scheduledAt, originalScheduledAt, status `pending|done|skipped|moved`, completedAt, completedBy) para poder marcar «esta sí, esta no». Es el mismo principio que `SupplierVisitOverride`: la regla no se mutila.
- «Saltar esta» → `status=skipped`; «mover esta» → `scheduledAt` cambia y se guarda `originalScheduledAt`. «Terminar serie» → `recurrenceUntil = ahora`.
- La serie es del creador y visible para todos (regla actual); `assignedToId` determina quién la recibe.

### 3.3 Recordatorio molesto (no se va hasta marcar)

- **Canal in-app**: `PersistentReminder` o derivarlo de `CalendarOccurrence pending` + `notifyUntilDone`: el componente `ReminderStack` en esquina **superior derecha**, por encima del contenido (z-index alto, fuera del `main` scrolleable), tarjeta verde/ámbar con título, hora, botones «Hecho» y «Posponer 10 min / 1 h». No tiene X. Se va **solo** al pulsar «Hecho» (o al marcarse el evento desde el calendario). Varias a la vez se apilan; se puede reproducir un sonido corto (Web Audio, sin archivo, desactivable).
- **Insistencia**: si no se marca, cada `reminderRepeatMinutes` (por defecto 10) reaparece/parpadea; `reminderMaxDays` (por defecto 3) evita una pila eterna si nadie usa el equipo; pasados esos días el recordatorio pasa a «vencido» visible en el calendario, pero deja de sonar.
- **Persistencia de estado**: el front consulta `GET /api/reminders/due` al cargar y escucha un evento SSE `reminder.due` (se emite desde el loop cuando `scheduledAt <= now` y `status=pending`). Si el navegador se recarga, sigue apareciendo (no es un toast que se pierde).
- **Otros canales** (email/WhatsApp): si el evento trae `notifyChannels`, el loop envía por esa vía con el mismo formato; útil para recordatorios de tareas a un cajero que no tiene la sesión abierta. WhatsApp reutiliza la infraestructura de la idea 5.

### 3.4 Integración

- Visitas de proveedor: no se convierten en `CalendarEvent` recurrentes; siguen en `SupplierVisitOverride` y solo *proponen* un recordatorio opcional («crear recordatorio para…»).
- Calendario y tareas del POS comparten el mismo `done`/`completedAt`; hoy `done` está en `CalendarEvent` — al migrar a ocurrencias, `done` del padre significa «toda la serie» (no recomendado) y lo normal es marcar ocurrencia.
- La campana existente del header (si existe en el diseño) puede mostrar el contador de vencidos; si no, el componente se auto-contiene.

### 3.5 Aceptación

1. «Cada 7 días, martes, hasta 2027-03-01» genera las ocurrencias correctas y permite saltar una sin afectar el resto.
2. Un recordatorio programado a las 10:00 aparece en la esquina superior derecha a las 10:00, reaparece cada 10 min si no se marca, y solo desaparece al marcar «Hecho».
3. Recargar la página no lo elimina; completarlo desde el calendario lo quita del stack.
4. Un evento «interval» con intervalo 0 o fecha pasada se rechaza en API con 400 (no se crea serie inválida).
5. Marcar hecho en una ocurrencia futura solo afecta esa ocurrencia.

---

## 4. Automatizaciones de creación de pedidos

### 4.1 Estado actual (verificado)

- `SupplierOrder` + `SupplierOrderItem`; el precio/ cantidades se sugieren con `/api/orders/last-range`, `/api/orders/sales-summary`, `/api/orders/pending-items` (rango automático según último pedido del proveedor). El pedido se crea en `POST /api/orders` y **envía correo** automático al crearse (`sendOrderEmail`, línea 219 del route, con `order_email.to`).
- `Supplier` tiene `frequencyType` (days/dates) y `frequencyAnchorDate`/`SupplierVisitOverride`.
- No hay automatizaciones de pedido guardadas: todo se crea a mano cada vez.

### 4.2 Modelo de automatización

- `OrderAutomation`: nombre, activa, proveedor(es) (1+), disparador, filtro y acción.
- `OrderAutomationRule` (o JSON validado `config`): lista ordenada de condiciones y acciones con **lógica explícita**.
- `OrderAutomationRun`: id, automationId, triggeredAt, triggerRef, status `ok|needs_review|skipped|failed`, orderId (si creó), summary JSON (líneas), error.
- `OrderAutomationSchedule` si las acciones son temporales (p. ej. «cada lunes 08:00»).

### 4.3 Disparadores (pensados para el flujo real del POS)

1. **Visita de proveedor** (`supplier.visit` el día indicado por `supplier-visits.ts`) → crear borrador de pedido; el cajero lo revisa y confirma.
2. **Stock al día** (cron diario): productos con `stock ≤ minStock × factor` o cobertura < `N días` (venta media 30 d) → borrador con cantidades propuestas.
3. **Por programa**: semanal/mensual/quincenal a hora fija (`dayOfWeek`, `time`).
4. **Al recibir**: al cerrar la recepción de un pedido, si un producto quedó bajo el umbral, proponer el siguiente (encadena con `reorder-missing` existente).

### 4.4 Reglas de cantidad (matemática simple y auditable)

Para cada producto: `ventaMediaDiaria = unidades netas (ventas−reembolsos) últimos 30 días / 30`; `coberturaDeseada = leadTimeDias + safetyDias` (configurables por proveedor o globales); `cantidadSugerida = ceil((ventaMediaDiaria × coberturaDeseada) − stockDisponible − enCamino)`, con mínimo `minStock` y redondeo a `unitsPerBox` si `isBox`. `enCamino` = pedidos `pending` no recibidos. `coberturaDeseada` por defecto 14/7 días (lead 7, seguridad 7). Si `ventaMediaDiaria = 0`, usa `minStock − stock` si está bajo mínimo. Si no hay ventas y stock alto, **no** propone.

Se explica cada línea en la UI: «Vendido 2.3/día · cobertura 7 días · stock 4 · en camino 0 → pedir 12 (1 caja de 12)».

### 4.5 Control detallado y UI atractiva

- Página `/automatizaciones` (ADMIN, en `adminLinks`): lista de tarjetas con nombre, proveedor, próximo disparo, estado, último resultado y un interruptor; al abrir, un **constructor visual** de flujo en dos columnas: «Cuándo» → «Qué hago».
  - «Cuándo»: tarjetas de disparador (visita, stock bajo, calendario) con selectores; vista previa «se ejecutaría el mar 17 feb 07:00».
  - «Qué hago»: filtros (departamento, proveedor, etiqueta, margen mínimo, excluir sin ventas), cantidades (fórmula visible y editable: coeficiente, días de seguridad), enumeración de productos sugeridos que se puede editar/quitar.
  - Modo de ejecución: `borrador` (crea pedido en `pending` sin enviar correo), `borrador+correo` (correo de nota de pedido, reutiliza `sendOrderEmail`), `solo aviso` (notifica sin pedido).
  - Nota: el correo solo se manda con la acción explícita; no hay envío silencioso por defecto.
- Botón «Probar» (dry-run) que ejecuta las reglas sobre datos reales sin crear nada y muestra la tabla resultante: clave para confiar.
- Historial: última ejecución y sus `OrderAutomationRun` en un panel lateral.

### 4.6 Integración y errores

- Pedidos creados por automatización se marcan `supplier_orders.created_by_id` = null o usuario `SYSTEM`; se añade `source` (`manual|automation`) y `automation_id` en `SupplierOrder` para trazabilidad (aditivo).
- Si dos automatizaciones eligen el mismo producto para el mismo día, se unifican en un pedido por proveedor (regla de dedupe: mismo `supplierId` + mismo día → suma, no dos pedidos). Si existe un pedido `pending` del proveedor de hoy, se añade a él en vez de crear otro.
- Correo: `order_email.to` ya existe; si está vacío, la automatización queda «sin destinatario» y avisa en la UI (no falla).
- Recurrencias: `automation-loop` en `instrumentation.ts` revisa, al igual que `email-report-loop`, cada 10 min, con lock en memoria y marca `lastRunAt`; idempotencia por `runKey = automationId + YYYY-MM-DD` en `OrderAutomationRun` (`@@unique`). Si el equipo estaba apagado a la hora, se ejecuta al arrancar solo si `runKey` no existe y `catchUpOnBoot` está activo.
- Sync: automatizaciones viajan (tabla nueva con caso en `sync-engine`); `OrderAutomationRun` también para historia.

### 4.7 Aceptación

1. Crear automatización «visita del proveedor → borrador con productos bajo mínimo» y ver la tabla propuesta antes de guardar.
2. Dry-run no crea pedidos; «ejecutar ahora» crea uno y un segundo intento hoy no duplica.
3. Configurar correo y recibir la nota de pedido del borrador cuando se elige `borrador+correo`.
4. Con el equipo apagado a la hora del disparo, al arrancar se ejecuta una vez (y no dos).
5. Proveedor con `frequencyType=none` no aparece como disparador disponible.


---

## 5. Canal de WhatsApp y agente de IA propio del POS

### 5.1 Decisión de arquitectura

Se pide: (a) que el número que dé Riz sirva para leer/responder por el agente; (b) que el administrador escriba **modelo, URL compatible con OpenAI y API key**; (c) que el agente consulte y genere reportes, sin modificar/borrar datos; (d) que además envíe por WhatsApp lo que hoy sale por correo; (e) que el consultor atienda a usuarios si le escriben.

**Recomendación: agente propio embebido en el POS + puente WhatsApp como proceso hijo**, no incrustar Hermes entero. Razón: Hermes trae modelo, memoria, skills, gateway, cron y ~20 plataformas para el caso «asistente personal»; meterlo en el instalador de Windows multiplica tamaño, dependencias (Node, Python) y superficie de fallo, y el POS necesita un agente **con permisos acotados y sin escritura**. El agente embebido son ~600–900 líneas de TypeScript, usa el mismo SQLite/Prisma y las mismas APIs que la UI, por lo que respeta reglas de negocio (no puede vender, por ejemplo).

Se conserva como alternativa documentada: usar un Hermes externo (su gateway Baileys o Cloud API) y que el POS solo publique tools HTTP; va en el Anexo A del documento, no es la implementación por defecto.

### 5.2 Componentes

1. **`AiProviderConfig`** (AppSetting, solo ADMIN): `baseUrl`, `apiKey` (cifrada en reposo con AES-256-GCM y clave derivada de `AUTH_SECRET`; nunca en logs), `model`, `visionModel` (opcional), `imageModel` (opcional), `temperature`, `maxTokens`, `enabled`. Pantalla en `/admin` → «Agente de IA» con botón «Probar conexión» (`GET {baseUrl}/models` o una completación de 1 token) y muestra de lo que devuelve el endpoint (valida que sea compatible OpenAI). `apiKey` se guarda en `AppSetting` con prefijo `ai.` y nunca sale completa al cliente (se devuelve enmascarada).
2. **`src/lib/agent/tools.ts` — catálogo de herramientas** (solo lectura y reportes):

| Tool | Qué devuelve | Rol mínimo |
|---|---|---|
| `buscar_producto(q\|barcode)` | nombre, precio, stock, ubicación, si está retirado | todos |
| `stock_bajo` | productos bajo mínimo / cobertura | todos |
| `ventas_periodo(desde,hasta)` | total, transacciones, ticket promedio | CASHIER: solo las suyas; ADMIN: todas |
| `desglose_pagos(desde,hasta)` | por método de pago | CASHIER/ADMIN con su alcance |
| `top_productos(desde,hasta,limite)` | ranking por unidades y margen | ADMIN |
| `pedidos_pendientes(supplier?)` | pedidos y productos | ADMIN/CASHIER |
| `lote_por_vencer(dias)` | lotes y fechas | ADMIN |
| `generar_reporte(tipo,desde,hasta)` | crea `Report` (PDF/CSV) y devuelve ruta/enlace | ADMIN |
| `estado_turno` | turno abierto del usuario | CASHIER/ADMIN |
| `consultar_cliente(tel\|nombre)` | datos y wishlist | ADMIN |

**Prohibido**: cualquier tool de escritura (venta, ajuste de stock, alta/edición/borrado de productos, precios, usuarios, niveles, configuración). El agente no tiene credenciales que escriban: sus tools llaman a funciones de lectura del dominio, no a `POST` internos. La única escritura permitida es crear el artefacto de reporte y registrar la conversación/auditoría (`AgentConversation`, `AgentMessage`).

3. **`src/lib/agent/loop.ts`**: bucle de tool-calling compatible OpenAI `POST {baseUrl}/chat/completions` con `tools` y `tool_choice: auto` (sin dependencia del SDK de OpenAI; `fetch` + JSON). Máximo de pasos `agent.maxSteps` (por defecto 6), timeout 30 s por llamada, y resumen de salida ≤ 4 000 caracteres (los mensajes largos se parten en WhatsApp). Si el modelo no soporta tools, degrada a «sin herramientas» y responde que el modelo configurado no sirve para consultas.
4. **`src/lib/agent/guard.ts`**: el texto del usuario nunca se concatena a SQL; todas las tools reciben parámetros validados (zod). El modelo no ve la BD. Prompt de sistema fijo (cacheable) con fecha del día, nombre del negocio y política (no inventar cifras, pedir rango si falta).
5. **`src/lib/agent/permissions.ts`**: identidad del remitente (número de WhatsApp → `User` con `whatsappPhone` o `allowlist`). Un CASHIER que escribe recibe solo SUS ventas y datos públicos de catálogo; no ve márgenes ni costos. Un número desconocido sin allowlist → silencio/pairing. Un ADMIN puede pedir reportes.
6. **`src/lib/agent/log.ts`**: `AgentConversation`, `AgentMessage(id, conversationId, role, content, toolName, toolArgs, toolResultSummary, createdAt, tokens)`. `logAudit(action:"agent.query")`. Retención 180 días. Privacidad: no se guarda la `apiKey`; se guarda un hash del número, no el número (ver 6.4).

### 5.3 Transporte WhatsApp

- **`whatsapp-bridge/`**: proceso Node independiente con **Baileys** (la misma librería que Hermes usa) que expone en localhost (solo 127.0.0.1, puerto aleatorio) endpoints: `GET /status`, `POST /send {to,text,media?}`, `GET /qr` (PNG) y `WS /incoming`. Arrancado por Electron (`spawn`) y por el dev server vía script `scripts/whatsapp-bridge.js` (mismo patrón que el bridge de Hermes). Se instala en `node_modules/whatsapp-bridge` (o carpeta `bridge/` con `package.json` propio y `npm i` en `prepare-standalone`). **Verificación obligatoria** del empaquetado: los módulos del bridge deben estar en `outputFileTracingIncludes` o en `extraResources` de electron-builder; si no, el `.exe` saldrá sin bridge y en dev sí funciona (lección de `sharp`/`dbffile`).
- **Emparejamiento en la UI**: `/admin` → «WhatsApp» → `whatsapp-bridge` muestra QR (`/qr`) refrescado cada 20 s; al escanear se guarda sesión en `%APPDATA%/POS System/whatsapp-session/` (fuera del repo y del instalador). Botón «Desvincular». Si el número ya está vinculado a WhatsApp Web, Baileys toma una sesión nueva; no se recomienda vincular el número personal: se documenta el riesgo de restricción del número y se recomienda **chip dedicado** y uso conversacional.
- **Allowlist**: `whatsapp.allowedPhones` (CSV de E.164), `whatsapp.mode` (`self-chat` = el admin escribe a su propio número; `bot` = número dedicado). Sellos de seguridad: ignorar grupos por defecto, ignorar broadcasts, ignorar autores no permitidos; rate limit 20 mensajes/hora por número y 300/día (defensa contra bucles y contra el propio modelo).
- **Comandos sin IA** (rápidos y de bajo costo): `/producto CODIGO` o `/p 750…`, `/stock`, `/reporte hoy|semana`, `/ayuda`. La intención se detecta antes del modelo; estos comandos responden con datos directos. El resto va al agente.
- **Fallback de versión de WhatsApp**: Baileys se rompe con cambios de protocolo (ya documentado en Hermes). `whatsapp-bridge` registra el error; el POS lo muestra en `/admin` («bridge desconectado: re-vincular») y encola los avisos hasta 24 h.

### 5.4 Servicio y correo → WhatsApp

`src/lib/notify.ts` — fachada única `notify(event, payload)` que decide canales desde `NotificationRule` (tabla `NotificationRule`: event, channel inapp|email|whatsapp, target). Se conecta a los dos `sendMail` existentes por envoltura, no por reescritura:

| Evento/correo actual | Función | Añadir WhatsApp |
|---|---|---|
| Corte de turno (auto por loop y botón manual) | `sendShiftReportEmail` (`/api/admin/email-reports`, `email-report-loop.ts`) | sí — mismo resumen, texto + PDF si es pequeño |
| Nota de pedido | `sendOrderEmail` (`/api/orders` al crear, línea 219) | sí — texto con total y enlace al reporte |
| Reporte del agente | `generateReport` | sí — texto + archivo |

Regla de oro: el envío por WhatsApp **no condiciona** el flujo; si el bridge no está, se reporta `skipped` y no bloquea la venta ni el cierre. `Email` y WhatsApp se configuran con su propio destinatario; una regla puede tener ambos.

### 5.5 Aceptación

1. Configurar URL, modelo y API; «Probar conexión» distingue 401, 404, 400 y timeout con mensaje claro; la key se ve enmascarada tras guardar.
2. Escanear QR en `/admin` y recibir un mensaje de prueba; desconectar el teléfono y reconectar sin re-vincular (reconexión automática).
3. Un CASHIER pregunta «¿cuánto vendí hoy?» → solo sus ventas; un ADMIN lo mismo → total del negocio. Un desconocido no recibe respuesta.
4. «Genera el reporte de ventas de la semana» → archivo PDF y ruta/link; no aparece ninguna tool de escritura en el catálogo.
5. Pedido creado con correo configurado → llega correo y WhatsApp (si la regla lo pide). Sin bridge → pedido creado, error visible solo en `/admin`.
6. En el `.exe` de Windows: el bridge está presente, el QR se genera y el envío funciona (probar desde instalador real).

---

## 6. Reporte de cierre de turno a WhatsApp o correo

### 6.1 Estado actual

`ShiftReport` ya guarda: `totalSales`, `totalAmount`, `totalCost`, `totalRefunds`, `refundAmount`, `netAmount`, `totalTax`, `openingAmount`, `cashDelivered`, `cashLeft`, `byPaymentMethod` (JSON), `details`. El cierre se hace desde el botón «Cerrar Turno» del Sidebar (`preview` → confirm) y desde `/api/shift-reports`; el correo ya existe pero el formato actual manda **la tabla de todos los cortes del rango** y adjunta CSV+PNG, no un corte individual.

### 6.2 Diseño

1. **`ShiftReport` + `sentChannels`** (String default `""`), `sentAt` (DateTime?): permite reintentar sin duplicar.
2. **Resumen enriquecido (calculado, no almacenado)**: `src/lib/shift-summary.ts` → `buildShiftSummary(shiftId)` devuelve: ventas, ganancias (netAmount), n.º de transacciones, ticket promedio, desglose por método de pago (%), impuestos, reembolsos, efectivo esperado en caja (`openingAmount + efectivo vendido − retiros`) vs `cashLeft` (diferencia), y top 5 productos del turno. Todo derivado de `Sale`/`SaleItem` + el JSON del corte.
3. **Disparador**: al crear el `ShiftReport`, tras responder 201, `notify('shift.closed', {shiftId})` no bloqueante. En el modal de cierre, casilla «Enviar a…» con canales (correo, WhatsApp) y destinatario (por defecto los de la regla). El envío manual por `POST /api/shift-reports/[id]/send {channels}`.
4. **Correo**: se reutiliza `createTransporter`/`getEmailReportConfig` (mismo SMTP). El cuerpo HTML: tarjetas de KPIs + tabla de métodos de pago. Adjunta PDF (generado con el mismo patrón SVG→PNG ya usado o HTML simple) y CSV del detalle.
5. **WhatsApp**: mensaje corto y legible (negritas `*…*`):

```
*Cierre de turno · 15 dic 2026 · Ana*
Ventas: 34 ($2,480.00)
Ganancias: $640.50 · Impuestos: $120.00
Reembolsos: 1 (−$85.00)
Ticket promedio: $72.94
Pagos: Efectivo $1,200 · Tarjeta $980 · Transf. $300
Caja: abrió $500 · entregó $1,450 · diferencias $0
```
   El detalle largo (por producto) va en PDF adjunto si el bridge lo permite; alternativamente enlace al reporte en el POS.

### 6.3 Integración y bordes

- Reenvío: `sentChannels` + botón «Reenviar» en la lista de cortes; si ya se envió a un canal, se avisa antes de duplicar.
- Sin SMTP configurado: el botón de correo aparece deshabilitado con causa («falta configurar SMTP»). Sin bridge: igual.
- Datos faltantes: si `cashDelivered`/`cashLeft` son null (cierre sin arqueo), el resumen omite la línea de caja en lugar de mostrar «—» engañoso.
- Turnos de varias cajas: el correo es **por corte** (no la tabla de todos), con filtro por `userId` y `startDate`.
- Seguridad: el enlace de WhatsApp/correo va solo a destinatarios configurados por ADMIN; el mensaje no incluye costos ni márgenes si la regla se dirige a un CASHIER.

### 6.4 Aceptación

1. Cerrar turno con casilla «WhatsApp» → llega el resumen con los cinco KPIs y el desglose de pagos; el corte queda con `sentChannels=whatsapp`.
2. Reenviar no duplica el mensaje si ya consta como enviado (o pide confirmación).
3. Turno sin arqueo se envía sin la línea de caja.
4. Falla el bridge → el corte se guarda, la UI muestra «no enviado» con motivo y se puede reintentar.
5. El correo incluye PDF/CSV y el HTML con links al POS.

---

## 7. Publicidad a clientes, wishlist, aviso de llegada y consulta de existencias

### 7.1 Estado actual (verificado)

- `Customer` tiene `phone`, `email`, `tier`, `totalSpent`, `purchaseCount`, `lastPurchaseAt`, `active`. No hay consentimiento de marketing.
- `CustomerWishlistItem` (productId nullable, name, quantity) ya existe, pero **no se usa en ninguna pantalla** (grep) — es la base perfecta para «producto que pide»; `DeliveryNotice` + `DeliveryNoticeBanner` + `/api/delivery-notices/[id]/confirm` ya existen y se crean al recibir pedido (receive/route.ts:541–551) cuando coincide algo de la lista de un cliente.
- No hay consulta pública de existencia por WhatsApp.

### 7.2 Consentimiento y cumplimiento

Antes de cualquier envío promocional, `Customer` gana: `marketingOptIn Boolean default false`, `marketingOptInAt`, `marketingOptInSource` (`venta|whatsapp|manual`), `marketingOptOutAt`, `whatsappVerifiedAt`. Sin `marketingOptIn=true` **no** se envía promoción (sí se puede avisar «tu producto llegó», que es el interés del cliente que lo pidió, y responder consultas entradas por el propio cliente). La baja (`STOP` / «no gracias») responde con confirmación y marca `optOut`. En México aplica además la Ley Federal de Protección de Datos en Posesión de los Particulares (aviso de privacidad y finalidad) — se añade una nota en el aviso de privacidad del negocio, no se inventa texto legal excesivo. Envíos solo a `phone` no vacío y con `whatsappVerifiedAt` cuando sea primer contacto fuera de venta.

### 7.3 «Producto que pide» en el pedido

Flujo:
1. En `/customers`, el panel del cliente ya no tendrá la wishlist oculta: pestaña «Productos que pide» con búsqueda y alta manual (nombre libre o producto del inventario).
2. En el **pedido** (crear/editar pedido), un panel lateral «Clientes pidiendo» lista los clientes que han pedido en los últimos 90 días productos de este proveedor, con chips de producto y cantidad. Es informativo y opcional: «añadir a este pedido» suma la línea con `notes = Cliente: X (avisar)`.
3. Al **recibir** el pedido, el código existente de `DeliveryNotice` se encarga: crea el notice (ya lo hace) — ahora, si hay bridge y consentimiento de aviso, **envía WhatsApp al cliente** «Tu producto [nombre] ya llegó. Te lo apartamos 48 h» y marca `DeliveryNotice.status = notified`, `notifiedAt`. El banner actual sigue apareciendo en el POS para que el personal lo entregue y confirme (`/api/delivery-notices/[id]/confirm`).
4. `DeliveryNotice` gana `channel` y `sentAt`; un botón «Reenviar aviso» en el banner. Si el cliente no tiene teléfono, queda el flujo actual sin envío.

### 7.4 Consulta de existencias desde WhatsApp (clientes)

- Número del negocio (allowlist ampliada a clientes registrados por `phone` viene de `Customer.phone`; los números no registrados pueden consultar solo catálogo y stock binario).
- **Comandos**: «¿tienen [producto]?» → busca por nombre + coincidencia difusa (trigramas, sin inventar) y responde: nombre, precio, «sí hay (N disponibles)» o «no hay, ¿te aviso cuando llegue?» (ofrece registrar en wishlist si el usuario se identifica por número registrado). **No expone** costo, margen, ni conteos exactos si el negocio así lo configura (`whatsapp.stockDetail = boolean`).
- Privacidad: el bot no confirma si un número pertenece a un cliente sin que el cliente escriba primero desde ese número; la identidad es «el número que escribe». `whatsappVerifiedAt` se sella en el primer mensaje saliente/no coincidente. Se guarda `WhatsappContact(phoneHash, customerId?)` — no se guarda el número en claro en logs; se mantiene el `Customer.phone` (ya existente) como fuente de verdad y se hashea para indexar.
- IA: las preguntas libres («¿tienen algo para la gripa?») van al agente con tools `buscar_producto` y `stock_bajo` restringidas; jamás recomienda dosis (salvaguarda de medicamentos: el prompt del agente no da consejo médico; responde con productos existentes y remite a consultar).

### 7.5 Campañas y anuncios (base de 8)

No se envían promociones sueltas desde esta idea: se crean **campañas** (idea 8) con segmento (tier, inactivos ≥ 60 días, clientes con wishlist del producto, compradores de un departamento), ventana horaria, límite diario y opt-in. El envío se hace por el mismo `whatsapp-bridge` con plantilla de texto (no imagen al inicio; imagen en 8) y registro en `MessageLog` (idea 8).

### 7.6 Aceptación

1. Cliente con `marketingOptIn=false` no recibe promoción; con `true` sí.
2. Pedido con producto de wishlist de cliente → al recibir, se crea notice, se envía WhatsApp y el banner lo refleja; «confirmar» cierra el ciclo.
3. «¿Tienen paracetamol?» desde un número registrado → respuesta correcta con stock; desde número no registrado → respuesta de catálogo sin datos internos.
4. Player de no-registrado con «¿me avisas cuando llegue?» → crea `CustomerWishlistItem` solo si se captura nombre/teléfono y lo confirma; no inventa cliente.
5. STOP/baja → deja de recibir promociones y queda registrado.

---

## 8. Ventana de gestión de mensajes y anuncios con propuestas automáticas

### 8.1 Estado actual

No existe. `Notification` (vencimientos) sin UI, `DeliveryNoticeBanner`, `StockAlertBanner` son banners. El correo no lleva historial de envíos salvo `email_report.last_sent`. Sin tablas de mensajes.

### 8.2 Modelo

- **`MessageTemplate`**: nombre, tipo (`promo|aviso_llegada|bienvenida|cobranza|intercambio`), texto con variables `{{nombre}}`, `{{producto}}`, `{{precio}}`, `{{negocio}}`, `{{fecha}}`, activa. Semilla: 4 plantillas base.
- **`Campaign`** (anuncio): nombre, objetivo (`liquidar_stock|atraer_inactivos|dar_a_conocer|aclarar_vencimiento`), estado (`draft|scheduled|running|paused|done|cancelled`), canal (`whatsapp|email|ambos`), segmento JSON (ver 8.3), plantilla y `mediaId` (imagen generada o existente, idea 8.5), ventana horaria (`sendFrom`–`sendTo`), límite diario (`dailyCap`), `scheduledAt`, `startedAt`, `finishedAt`, `stats` (JSON: enviados, fallidos, respuestas, ventas atribuidas por `Sale.campaignId`).
- **`CampaignRecipient`**: campaignId, customerId, status (`pending|sent|failed|opted_out`), messageId, sentAt.
- **`MessageLog`**: canal, dirección (`out|in`), teléfono/enmascarado, texto (recortado o completo si no es sensible), plantillaId, campaignId, `result` (ok/error), `providerMessageId`, createdAt. Retención 1 año. Es el registro que pide «gestión de mensajes enviados».
- **`Sale.campaignId`** (nullable) para atribución de ingresos a una campaña.

### 8.3 Segmentos (combinables, vista previa siempre)

`tier = X`, `inactivo >= N días`, `hasWishlist(productId|department)`, `compró department/supplier`, `gastoTotal >= X`, `últimaCompra <= fecha`, `consintió marketing`, `nunca contactado en N días`. Cada segmento se traduce a un `where` de Prisma; la UI muestra «alcanzable: 148 clientes · con teléfono: 91 · con opt-in: 64» antes de guardar. **Nunca** se envía a quien no esté en el conteo final.

### 8.4 Algoritmo de propuesta de promociones (explicable)

El motor `src/lib/promo-engine.ts` corre en `/api/promotions/suggestions` (ADMIN) y devuelve tarjetas con motivo y números. Combina cinco detectores:

1. **Caducidad (FEFO)**: por lote con `expiresAt ≤ 60 días`, riesgo = `valorEnRiesgo = quantity × cost`, urgencia = días restantes. Propone descuento sugerido `d% = clamp(10, 50, 100 × (1 − días/60) × 0.5)` y un texto de campaña («Vence el 15 feb · −35%»). Prioriza lotes por valor en riesgo.
2. **Baja rotación**: `cobertura = stock / ventaMediaDiaria > 2× coberturaDeseada` con `ventaMedia > 0` o `últimaVenta > 60 días`. Sugiere «promo de liquidación» con descuento para alcanzar cobertura objetivo: `d% = 1 − (coberturaDeseada / cobertura)` acotado a [5, 40] y margen objetivo: nunca por debajo de `costo + margenMinimo`.
3. **Stock parado / capital inmovilizado**: `valorInventarioParado = Σ(stock × cost)` por departamento; propone «2×1 / pack» si la unidad es de bajo costo (< $50) y «descuento %» si es de alto.
4. **Clientes inactivos**: si hay ≥ N clientes con `lastPurchaseAt > 60 días` y un departamento comprado por ese grupo, propone campaña de reactivación con el producto más vendido del departamento.
5. **Opción del administrador** («quiero promocionar X»): valida margen, muestra la combinación mínima de descuento y audiencia.

Cada sugerencia es un objeto: `{tipo, producto(s), cifras, descuentoPropuesto, margenResultante, audiencia, plantilla, urgencia}`. **No ejecuta**: al pulsar «Crear campaña», el sistema abre el editor con todo precargado. La ganancia marginal se simula con la elasticidad estimada: `ventasEstimadas = ventasBase × (1 + e × d%)` con `e = 1.5` por defecto y editable; se muestra «si el precio baja 20%, se espera vender +30%; resultaría $X de margen vs $Y actual». Es un supuesto etiquetado, no una promesa.

### 8.5 Imágenes de campaña (agente de IA del punto 5)

- `src/lib/agent/image.ts`: si el admin configuró `imageModel` en `AiProviderConfig` (compatible con el endpoint images: `POST {baseUrl}/images/generations`, body `{model, prompt, size, n}`), el botón «Generar imagen» crea una pieza 1080×1080 (o 1200×628) con: prompt armado desde `producto + beneficio`, y **texto del precio/descuento compuesto en cliente con canvas** (no pedirle texto al generador, que lo escribe mal). La imagen se guarda en `public/campaigns/` y se referencia desde `Campaign.mediaId`.
- Si el endpoint no soporta generación de imágenes (no hay `imageModel`), el editor produce una **pieza HTML/canvas** con foto del producto (idea 2), nombre, precio tachado y precio nuevo; exportable a PNG. No se exige proveedor de imágenes.
- El agente del punto 5 también puede redactar el copy de la campaña (tool `redactar_anuncio(producto,beneficio,tono)` sin herramientas de ejecución).

### 8.6 UI `/mensajes` (ADMIN; CASHIER solo lectura de avisos)

Tres pestañas: **Campañas** (tarjetas con estado, programación, barras de enviados/fallidos/respuestas; editor de segmento con conteo en vivo); **Mensajes** (tabla cronológica de `MessageLog` con filtro por canal/cliente/estado, «reintentar fallidos» y detalle); **Propuestas** (tarjetas del motor con su explicación numérica y botón «convertir en campaña»). Un panel lateral vivo muestra conexión del bridge y cuota restante.

### 8.7 Aceptación

1. Crear campaña con segmento «inactivos 60 d con opt-in»: vista previa muestra el conteo real y al lanzar se registran `CampaignRecipient` y `MessageLog`; un cliente sin opt-in no aparece.
2. Programar campaña y verla ejecutarse en la ventana horaria; pausarla detiene el envío y «reanudar» no reenvía a los ya enviados.
3. Propuesta de «caducidad» muestra valor en riesgo, descuento sugerido y margen resultante; «convertir en campaña» precarga todo y requiere confirmación humana.
4. Generar imagen sin `imageModel` funciona con canvas; con modelo configurado, se guarda y se envía como adjunto.
5. «Reintentar fallidos» no duplica mensajes enviados.
6. `Sale.campaignId` permite ver ingresos atribuidos en reportes.


---

## 9. Ventana de gestión de descuentos

### 9.1 Estado actual

- Descuentos existentes: (a) fidelización por tier solo sobre productos con `loyaltyDiscount=true`, con tope `min(tierPct del margen, margen/3)` — hardcodeado en `pos/page.tsx` (líneas 380–397); (b) `Sale.discountTotal` guarda el monto; (c) no existe descuento manual general, ni cupones, ni promociones por cantidad/fecha, ni ventana de administración.
- `Sale` no guarda **qué regla** produjo el descuento ni el cupón usado.

### 9.2 Modelo unificado de descuento

Un solo motor, `src/lib/pricing.ts`, que aplica reglas en orden determinista y deja rastro. Tabla `DiscountRule`:

| Campo | Notas |
|---|---|
| `id`, `name`, `active`, `priority` | se aplican por prioridad; a igual prioridad, mayor monto primero |
| `kind` | `percent` (%), `fixed` ($), `price` (precio fijo), `bogo` (2×1 / N×M), `pack` (lleva N paga M) |
| `value` | número (% o $) o JSON para bogo/pack `{buy, pay}` |
| `scope` | `all|product|department|supplier|tier|cart` + `scopeIds` JSON |
| `conditions` | JSON: `minTotal`, `minQty`, `maxQty`, `daysOfWeek[]`, `dateFrom/To`, `timeFrom/To`, `paymentMethods[]`, `customerTier[]`, `firstPurchaseOnly`, `maxUsesPerCustomer`, `maxUsesTotal`, `onePerSale` |
| `customerTier` | (puede ir en conditions) segmento |
| `couponCode` | nullable; si existe, exige captura |
| `autoApply` | true = se aplica sola cuando se cumple (como hoy el tier); false = requiere botón/código |
| `maxDiscountAmount` | tope por venta o por unidad |
| `priority`, `stackable` | si `stackable=false` excluye otras reglas de la misma categoría (`discount:loyalty`) |
| `costGuard` | `marginPctMin` (no dejar margen por debajo de X del precio) |

**Orden de aplicación** en una venta (documentado y mostrado en el ticket):
1. Precio base por producto (sin impuesto) → 2. Descuentos por producto (promo/pack/bogo, cupón) → 3. Descuentos por carrito (mínimo de compra, primer cómputo) → 4. Descuento de nivel de cliente (idea 10) → 5. Impuestos por regla (ya existente, `tax-rule.ts`), aplicados **después** de descuentos sobre el precio ya rebajado, salvo que la regla de impuesto diga lo contrario (campo `taxOnDiscounted` — hoy el impuesto se calcula sobre precio con descuento final en `pos/page.tsx`; se conserva esa semántica para no alterar históricos) → 6. Total.

Cada aplicación se persiste en `SaleDiscount` (saleId, ruleId, name, kind, valueApplied, amount, base, scopeRef). `Sale.discountTotal` sigue siendo la suma. `Sale.couponCode` (nullable). `SaleItem.discountAmount` y `SaleItem.discountRuleId` opcionales para trazabilidad por línea.

**No romper el histórico**: las ventas viejas sin `SaleDiscount` se leen con `discountTotal` (ya existe). Los reportes de descuentos usan `SaleDiscount` cuando existe y caen a `Sale.discountTotal` cuando no. Migración aditiva.

### 9.3 Integración con el POS

- `GET /api/pricing/rules?for=pos&customerId=…&cart=…` → reglas aplicables y copia del cálculo (el POS no duplica la lógica: llama a un endpoint o importa `src/lib/pricing.ts`; mejor un módulo compartido puro para preview instantáneo, con la misma función en servidor al cobrar).
- El checkout muestra el desglose línea por línea: «2×1 · Ahorras $24» y el desglose final. Si dos reglas chocan (`stackable=false`), se muestra la que gana y por qué.
- Cupones: campo en checkout «Código de cupón» (validación en servidor al cobrar; no rechazar en cliente por precio). `maxUses` se cuenta en `SaleDiscount`.
- **CASHIER** puede aplicar descuentos `autoApply` y los que el ADMIN marque `cashierAllowed`; crear/editar reglas es solo ADMIN.
- **Tope de seguridad**: `maxManualDiscountPercent` global (por defecto 15%) y `requireAdminPin` si se supera (usar el mismo PIN/escape de caja existente o rol ADMIN). Evita descuentos sorpresa.

### 9.4 UI `/descuentos` (ADMIN)

- Lista de reglas activas con chip de tipo, alcance, vigencia, «aplicada 42 veces este mes · $1,240» (consulta agregada). Interruptor activo/pausado.
- Editor de reglas en dos columnas: «Se aplica a…» (productos/departamentos/proveedor con selector y búsqueda, o carrito) y «Cuándo» (constructor de condiciones del mismo estilo que `/taxes`), con **simulador**: «Producto $120, 2 pzas, cliente Oro, hoy 18:00 → precio final $86.40, margen $20.10 (24%)». Si el margen resultante < 0, la UI bloquea con aviso.
- Códigos: generador de cupón (p. ej. 8 caracteres), vencimiento, usos; tabla de cupones.
- Resumen visual: tarjeta «dinero dado en descuentos (mes)» y «% sobre ventas», que enlaza con reportes.

### 9.5 Aceptación

1. Regla «10% en departamento X, lunes a jueves, compra ≥ $300» se aplica sola y queda `SaleDiscount` con monto exacto.
2. BOGO «lleva 2 paga 1» deja precio correcto (la unidad más barata gratis) y trazabilidad por línea.
3. Cupón de un uso: segundo intento → 400 «código usado»; el contador no se incrementa en ventas fallidas.
4. Dos reglas no stackables: solo se aplica la de mayor prioridad/monto y la UI lo explica.
5. Ventas anteriores al cambio se reportan igual (caída a `Sale.discountTotal`).
6. Regla que dejaría margen negativo se rechaza al guardar con el número exacto.

---

## 10. Niveles de cliente configurables y condiciones de beneficio

### 10.1 Estado actual (hardcodeo triple — hay que centralizar)

- `src/lib/loyalty.ts`: `LOYALTY_TIERS` bronce(0)/plata(10)/oro(30) con `maxDiscountPercent` 10/20/33.33; `calculateTier`, `calculateMaxDiscount` (tope `margen/3`), progreso.
- `pos/page.tsx` (líneas 383–388) **repite** los porcentajes con un ternario: `gold ? 33.33 : silver ? 20 : 10`.
- `src/app/api/sales/route.ts` (líneas 387–389) **repite** los umbrales para el ascenso de tier: `>=30 gold`, `>=10 silver`.
- `customers/page.tsx`: etiquetas/colores fijos (`bronze: 'Bronce'…`) y texto «x/10 hacia Plata, x/30 hacia Oro».
- `Customer.tier` es un String libre; `Sale` no guarda el nivel ni el porcentaje aplicado.

Cualquier cambio en esta idea **debe** eliminar las copias, no añadir una cuarta.

### 10.2 Modelo

- `LoyaltyTier` (id, `key` slug único, `label`, `minSpent` Float?, `minPurchases` Int?, `minPoints` Int?, `discountPercent` Float, `marginFloorPct` Float default 33.33, `color` string, `sortOrder`, `active`, `isDefault`). Se siembra con los tres actuales (bronce/plata/oro) para no romper; `key` sigue siendo `bronze|silver|gold` en `Customer.tier`.
- `LoyaltyCondition` (id, tierId, `kind`: `productFlag`|`department`|`supplier`|`minPrice`|`maxPrice`|`minMarginPct`|`paymentMethod`|`firstPurchase`|`dayOfWeek`|`hourRange`|`minQty`, `value`, `include` bool). Sustituye al booleano `Product.loyaltyDiscount` (se conserva por compatibilidad y se sincroniza: `true` = sin restricción de producto). `Product.loyaltyDiscount=false` deja de ser el único interruptor: hay condiciones globales por nivel.
- `LoyaltySnapshot` en `Sale`: `customerTier` String?, `loyaltyDiscountAmount` Float default 0 — el porcentaje efectivo se conserva en `SaleDiscount` (regla `loyalty`), con `tierKey` y `percentApplied`.
- `Customer` gana `tierSince` DateTime? y `tierOverride` String? (forzar nivel manual con motivo; p. ej. cliente VIP). `tier` se recalcula al cerrar venta según `LoyaltyTier`; `tierOverride` gana hasta que se limpie.

### 10.3 Reglas de cálculo (una sola fuente)

`src/lib/loyalty.ts` pasa a leer de BD (con caché en memoria invalidada por `loyalty:change` SSE, TTL 60 s). Expone `getLoyaltyConfig()`, `resolveTier(customer, config)`, `maxDiscountFor(product, customer, tier, config)`.

- Elegibilidad del producto: se cumplen **todas** las condiciones `include` y ninguna `exclude`; si no hay condiciones, aplica a todo (y `loyaltyDiscount` queda como condición “flag” opcional).
- Descuento por unidad: `pct = tier.discountPercent`; `monto = min(precio × pct/100, margen × tier.marginFloorPct/100)` (se conserva el tope actual expresado como % del margen); nunca deja `precio − monto < costo`. El POS muestra el cálculo si se pide.
- Ascenso/descenso de nivel: por `minSpent` **o** `minPurchases` (el que se cumpla; condiciones OR entre criterios de nivel, AND con las de beneficio). El descenso se evalúa en ventana móvil solo si el admin marca `downgradeEnabled` (por defecto no: un cliente no pierde nivel por no comprar).
- Nivel por defecto: `bronze`. Un cliente con nivel desconocido cae al por defecto con log de advertencia (no rompe la venta).
- `getNextTier` y progreso se calculan con la lista ordenada; el texto de `customers` cambia a dinámico («x yenes para Plata» ya no: «Te faltan 2 compras o $450 para Plata»).

### 10.4 UI `/niveles` (ADMIN) y `/customers`

- **Niveles** (`/admin` o sección en `/customers`): tabla ordenable con label, umbrales (compras o gasto), `% descuento`, tope de margen, color, estado; arrastrar para cambiar `sortOrder` (define progresión). Añadir/duplicar/borrar (borrar solo si no hay clientes en ese nivel o reasignar al por defecto, con confirmación). Vista previa «con estas reglas, 128 clientes son Plata y 12 Oro» recalculada al editar.
- **Condiciones de beneficio** por nivel: constructor visual (reutiliza patrón de `/taxes`): «Aplica a: departamento X, productos con margen ≥ 20%, pago en efectivo»; chips que se leen en español.
- **Clientes**: badge de nivel con color de la BD; al abrir un cliente, panel «Por qué es Oro: 32 compras, $8 400» y opción «Forzar nivel» (solo ADMIN, con motivo, auditado). Barra de progreso al siguiente nivel.
- Al crear un nivel nuevo, se marca `active` y se recalcula el nivel de todos los clientes en un job (`recalculateTiers()`), no en cada request.

### 10.5 Interacción con otras ideas

- **9 (descuentos)**: el descuento de nivel es una regla más del motor (`DiscountRule kind: tier` o generada virtualmente); no se suma dos veces: se registra como `SaleDiscount` con `ruleKey: 'loyalty'`. Si una promoción es `stackable=false` con fidelidad, la de mayor prioridad decide; por defecto **sí** son stackables pero el tope de margen se aplica global al final.
- **1 (retiro)**: un producto retirado no aplica fidelidad (no se vende).
- **6 (reportes)**: los reportes por nivel y el monto de fidelidad salen de `SaleDiscount`.
- **12 (maximización)**: valor de por vida del cliente y rentabilidad por nivel se leen de aquí.

### 10.6 Aceptación

1. Cambiar el % de Oro de 33.33 a 25 y el umbral a 25 compras: una venta nueva usa 25% y el cliente con 26 compras es Oro; no hay copias de «33.33» ni «30» en `pos/page.tsx` ni en `sales/route.ts` (grep = 0).
2. Nivel nuevo «Platino» (50 compras, 15%, condiciones: departamento Farmacia): el cliente lo obtiene al llegar a 50 compras; la venta de un producto fuera de Farmacia no recibe descuento.
3. Borrar un nivel con clientes pide reasignación; no deja clientes huérfanos.
4. Tope de margen: producto con margen $9 no da más que el margen/3 aunque el % dé más; el ticket lo refleja.
5. `tierOverride` muestra «Forzado» en clientes y queda en auditoría.
6. Ventas anteriores conservan su `discountTotal`; no se recalculan.

---

## 11. Ventana de inventario: botones, interfaz y filtros

### 11.1 Estado actual (verificado)

`src/app/(dashboard)/products/page.tsx` (1 562 líneas) cubre CRUD, cajas/piezas, lotes, stock por tienda; ya tiene filtros «Solo activos / inactivos / piezas sueltas», export CSV, badges de stock. API `/api/products` (GET con `view=pos` para POS), `[id]/stock`, export. Depende de `ProductBatch`, `StockAlert`, `StockMovement`.

### 11.2 Rediseño de la ventana (sin romper lógica)

Tres zonas: **barra de acciones** fija (buscar, filtros, «Retirar seleccionados», «Nuevo producto», «Importar» oculto en menú), **lista** con filas densas (nombre, código, precio, costo, stock semáforo, margen %, rotación 30 d, estado), **panel lateral** del producto (stock, lotes, movimientos, referencia a imagen).

Mejoras concretas:
- **Filtros**: chips de quick-filter con contador: «Stock bajo», «Sin ventas 60 d», «Stock dudoso» (idea 1), «Por vencer 60 d», «Sin imagen» (idea 2), «Retirados», «Pieza de caja», rango de precios/margen, departamento y proveedor multi-select. Combinables con `AND` y visibles como chips removibles; el estado se guarda en la URL (`?f=low&dept=3`) para compartir/enlazar.
- **Orden** por columna (nombre, stock, margen, rotación, última venta) y **selección múltiple** con acciones en lote: retirar, cambiar departamento/proveedor, ajustar precio por porcentaje (con vista previa y confirmación de margen), exportar selección.
- **Botones primarios**: «Nuevo producto» (primario), «Ajustar stock» (secundario en el panel, con motivo obligatorio y referencia a `StockMovement`), «Retirar» (destructivo, con `reason` y confirmación que dice «se conserva el historial»), «Editar».
- **Detalle**: pestañas «Datos», «Stock y lotes», «Movimientos» (tabla de `StockMovement` con delta, motivo, fecha, usuario), «Ventas» (últimas 10). La tabla de movimientos es nueva y da confianza a la idea 1.
- **Accesibilidad y teclado**: ver 13; foco visible, `Esc` cierra panel, `/` enfoca la búsqueda.
- **Móvil/tablet**: la fila se colapsa en tarjeta; no se pierde ninguna acción.
- **«Piezas»**: el filtro «Piezas sueltas» se conserva; las hijas se agrupan visualmente bajo la caja (indentadas) con contador.

### 11.3 API que se añade

- `GET /api/products?filters=...` (nuevos parámetros: `lowStock`, `noSalesDays`, `suspect`, `expiringDays`, `noImage`, `sort`, `dir`, `page`) — respuesta paginada con `total`; `view=pos` sigue devolviendo forma ligera.
- `GET /api/products/[id]/movements` (paginado), `GET /api/products/[id]/sales-summary`, `POST /api/products/bulk-retire`, `PATCH /api/products/bulk` (departamento/proveedor/precio con `dryRun`).
- `POST /api/products/[id]/stock` existente: exigir `reason` y `note` opcional, y registrar `refType:'adjust'`.

### 11.4 Aceptación

1. Un filtro combinado («stock bajo + sin imagen») devuelve exactamente los productos esperados y sobrevive a recargar la página (URL).
2. Seleccionar 3 productos y «Retirar» pide motivo, lista referencias y deja los tres con `retiredAt`; ninguno borrado si tiene ventas.
3. El panel de movimientos muestra el ajuste recién hecho con delta y usuario.
4. `?view=pos` no trae campos de costo/márgenes; la lista de inventario sí (solo roles con permiso).
5. Con 4520 productos la tabla no renderiza todos de golpe (paginación real; medir tiempo de respuesta < 1 s).

---

## 12. Rentabilidad y maximización de ventas (matemáticas aplicadas)

### 12.1 Estado actual

- `Finance` (ingresos/gastos, `CashEntry`), `FixedExpense`, `Sale`/`SaleItem.unitCost` (costo congelado), reportes por rango, dashboard con métricas del día. No hay margen de contribución, punto de equilibrio dinámico, elasticidad, ni recomendaciones.

### 12.2 Los cinco indicadores que se añaden (dashboard ADMIN, pestaña «Rentabilidad»)

1. **Margen bruto y de contribución diario/semanal**: `ingresos netos de reembolsos − costo de lo vendido` (con `unitCost`), y `contribución = ingresos − costos variables` (costo de producto + comisiones/tarjeta si se captura `paymentMethod.feePct` opcional). Tendencia de 30/90 días, comparativa con periodo anterior (ya existe en Finanzas hero; se generaliza).
2. **Punto de equilibrio mensual** (en unidades y pesos): `PE_$ = (costos fijos del mes) / (1 − costoVariable/ingreso)`, con `FixedExpense` ya capturado y el ratio histórico de costo de ventas. Muestra «faltan $X o 34 transacciones para cubrir gastos». Se actualiza con el mes en curso y proyección a fin de mes (lineal simple, etiquetado como proyección).
3. **Cobertura / rotación**: `rotación = unidades vendidas 30 d / stock medio` (días de cobertura = 30/rotación). Semáforo por producto y capital inmovilizado (`stock × cost` por días de cobertura). Encadena con idea 1 (retiro) y 8 (promos).
4. **Precio y elasticidad**: con variaciones de precio registradas (histórico de `Product.price` en auditoría, o mejor: registrar `PriceChange` al editar precio) se estima un rango de elasticidad; para productos sin historia, `e` configurable y *simulador* de margen: mover precio ±10% y ver "ingreso esperado × margen". No es predicción con data escasa: es simulación con supuesto explícito.
5. **Valor de vida del cliente (LTV) y segmentos**: `LTV ≈ ticket promedio × frecuencia anual × años de vida (retentionRate/(1−retentionRate))`, con `Customer.totalSpent/purchaseCount/lastPurchaseAt` ya existentes; cohortes por trimestre de primera compra. Crossing con niveles (idea 10) para ver si el descuento compensa.

### 12.3 Recomendaciones accionables (dashboard «Cómo vender más»)

No son frases motivacionales; cada tarjeta tiene **fórmula, dato de origen y acción**:

- **Subir precio de productos con elasticidad baja**: si `|e| < 1` y margen por debajo del departamento, sugiera `+5%` con «+$X ingreso estimado». Solo sugiere; el admin acepta y se registra en auditoría.
- **Reabastecer lo que rota**: los 10 productos con mayor `rotación × margen` y cobertura < 7 días → «pedir ahora» enlaza a idea 4 con el producto precargado.
- **Liquidar lo inmóvil**: mayor `capital inmovilizado` → enlaza a idea 8 con la propuesta de descuento.
- **Recuperar los inactivos que valen**: clientes con `lastPurchaseAt > 60 d` y `totalSpent` top 20% → campaña de reactivación (idea 8).
- **Horas valle**: matriz día×hora de ventas de los últimos 60 días (datos existen en `Sale.createdAt`); promedio por hora y desviación estándar; las horas < 0.6× la media del día se marcan para promoción en ese horario (regla de idea 9 `timeFrom/To`). Se muestran cifras reales, no conclusiones inventadas.
- **Productos complementarios**: afinidad por co-ocurrencia en tickets (soporte = ventas en que aparecen ambos / ventas del producto A; lift = soporte / (frecA × frecB)). Si lift > 1.3 y A no rota solo, sugiere combinar (promo de pack o colocarlos juntos en el POS). Es una regla estadística simple y verificable.

### 12.4 Dónde se implementa

- `src/lib/analytics/rentability.ts` (funciones puras, testables) y `/api/analytics/rentability?from&to` (ADMIN; CASHIER recibe 403 o versión sin costos/márgenes). UI en `/reports` nueva pestaña «Rentabilidad» (evita crear otro enlace si se quiere, aunque puede ser entrada propia en `adminLinks`).
- Los datos no se precalculan en tablas nuevas salvo `DailyMetric` (materializada diaria por el loop) para no escanear `sales` en cada visita; recalcular al abrir el día en curso.
- Cuidado con el 0: ratios con denominador 0 devuelven `null` y se muestran como «—», nunca `Infinity`/`NaN` (patrón de bug clásico en dashboards).

### 12.5 Aceptación

1. Con datos sembrados, el margen bruto del día coincide con `Σ(total neto de reembolsos) − Σ(unit_cost × qty)` calculado a mano.
2. Crear un `FixedExpense` de $10 000 con ratio de costo 60% → PE de $25 000; la tarjeta lo muestra y la barra de progreso avanza con ventas reales.
3. La matriz día×hora suma exactamente las ventas de esos 60 días (cuadre con `/api/reports`).
4. Con ventas que nunca incluyen el producto B junto a A, no se muestra afinidad (no se inventa), y las que muestran lift > 1.3 sí aparecen con sus cifras.
5. Un rol CASHIER no puede leer `/api/analytics/rentability` (403).
6. Mover el precio de un producto en el simulador no cambia precios reales; solo «aplicar» los cambia, con auditoría.

---

## 13. Navegación y flujo con teclado

### 13.1 Estado actual

- POS registra atajos (F5 huella, Enter, etc. en `pos/page.tsx`), pero no hay un mapa global, ni paleta de comandos, ni foco gestionado fuera del POS. El sidebar escribe enlaces sin atajos. No hay detección de campo activo general.

### 13.2 Mapa de atajos (global, `/`…)


- `Ctrl+K` (o `/`) — Paleta de comandos: ir a ventana, buscar producto, crear venta, registrar cliente. No activa si se está escribiendo en un input (salvo `Ctrl+K`).
- `G` luego letra — Ir a: `P` POS, `I` inventario, `V` ventas, `C` clientes, `O` pedidos, `A` calendario (agenda), `R` reportes, `F` finanzas, `M` mensajes, `D` descuentos. Consecuencia tipo Gmail; se muestra un mini-hint.
- `N` — Nuevo en la ventana actual (producto/cliente/pedido/evento), según ruta.
- `Ctrl+S` — Guardar formulario abierto (evita autoguardado accidental).
- `Esc` — Cerrar diálogo/panel/limpiar búsqueda; consistente en toda la app.
- `?` — Hoja de atajos.
- `F2` — Enfocar búsqueda de productos.
- `F8` — Abrir cierre de turno (ADMIN/CASHIER), con confirmación.
- `Del` — Borrar selección (con confirmación); nunca en campos de texto.


Regla de oro: **ignorar atajos cuando `event.target` es input/textarea/select/contenteditable** (comprobar `isContentEditable`, `tagName`) y no interceptar aquéllos con combinación del navegador (Ctrl+R, Ctrl+L, Ctrl+T...). `Ctrl+K` se permite dentro de inputs pero solo si no hay IME activo.

### 13.3 Paleta de comandos

`src/components/CommandPalette.tsx` (global en `(dashboard)/layout.tsx`): lista accesible con teclado (`↑↓`, `Enter`, `Esc`), categorías (Ventanas, Acciones, Productos, Clientes), búsqueda con `fuzzy` sobre nombres y acciones, recuerdos recientes en `localStorage`. Acciones: navegar, «nuevo producto», «nueva venta rápida», «buscar producto por código», «abrir turno/cierre», «ir a cliente X». Implementada con `dialog` nativo o `role="dialog"` + `aria-activedescendant` para lectores de pantalla. Los atajos se registran en una sola tabla (`src/lib/shortcuts.ts`) que también alimenta la hoja `?`.

### 13.4 Mejoras de flujo concretas

- **POS**: la búsqueda conserva foco; `Tab` entre resultados; `Enter` agrega; `+`/`−` ajustan cantidad del ítem seleccionado; `Supr` quita línea; `F2` reenfoca búsqueda. Mostrar en la barra inferior los atajos de la pantalla (barra de pistas).
- **Tablas**: `j`/`k` o flechas para moverse, `Enter` abre, `e` edita, `x` selecciona. Foco visible.
- **Formularios**: `Ctrl+Enter` guardar; error de validación enfoca el primer campo inválido y lo anuncia (`aria-live`).
- **Sidebar**: indicar atajos en `title` (tooltip) y en la hoja `?`.
- **Estado del foco tras navegación**: al entrar a una ventana, el foco va a la búsqueda o al heading, no al body.

### 13.5 Aceptación

1. `Ctrl+K` abre la paleta desde cualquier ventana; escribir «inventario» y Enter navega; `Esc` cierra.
2. Escribir «g» dentro de un input no navega (solo cuando no hay campo activo).
3. `?` muestra la hoja con todos los atajos y no intercepta cuando se escribe en un campo.
4. En POS, `F2` enfoca búsqueda, `Enter` agrega el primer resultado y `Supr` quita la línea seleccionada; los atajos se muestran en la barra de pistas.
5. Ningún atajo bloquea combinaciones del navegador (Ctrl+R, Ctrl+L, Ctrl+T).


---

## 14. Modelo de datos consolidado (nuevas tablas y campos)

Todas las migraciones son **aditivas** (solo `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `ALTER TABLE ADD COLUMN`), con comentarios `--` y sin `DROP`/`RENAME`/`DELETE`. Se crean en `prisma/migrations/<fecha>_<nombre>/migration.sql` y `prisma/schema.prisma`.

**Campos nuevos**
- `Product`: `retiredAt`, `retiredBy`, `retireReason`, `retireNote`, `archived`, `imagePath`, `imageUpdatedAt`.
- `SaleItem`: `productName`, `productBarcode`, `discountAmount`, `discountRuleId`.
- `Sale`: `couponCode`, `customerTier`, `loyaltyDiscountAmount`, `campaignId`, `source`.
- `SupplierOrder`: `source`, `automationId`.
- `ShiftReport`: `sentChannels`, `sentAt`.
- `DeliveryNotice`: `channel`, `sentAt`, `status` amplía valores (`notified`).
- `Customer`: `marketingOptIn`, `marketingOptInAt`, `marketingOptInSource`, `marketingOptOutAt`, `whatsappVerifiedAt`, `tierSince`, `tierOverride`.

**Tablas nuevas**
| Tabla | Idea | Clave / índices |
|---|---|---|
| `StockSuspect` | 1 | `@@index([status])`, `@@index([productId])` |
| `StockRetireSuggestion` | 1 | opcional si se calcula al vuelo |
| `ProductImage` | 2 | `@@index([productId])` |
| `ProductImageJob` | 2 | `@@index([status])` |
| `CalendarOccurrence` | 3 | `@@unique([eventId, scheduledAt])` |
| `OrderAutomation`, `OrderAutomationRun` | 4 | `@@unique([automationId, runKey])` |
| `AgentConversation`, `AgentMessage` | 5 | `@@index([createdAt])` |
| `NotificationRule` | 5/6 | |
| `MessageTemplate`, `Campaign`, `CampaignRecipient`, `MessageLog` | 8 | `@@index([campaignId])`, `@@index([createdAt])` |
| `DiscountRule`, `SaleDiscount` | 9/10 | `@@index([saleId])`, `@@index([ruleId])` |
| `LoyaltyTier`, `LoyaltyCondition` | 10 | `@@unique([key])` |
| `DomainEvent` | 0.2 | `@@index([processedAt])` |
| `DailyMetric` | 12 | `@@unique([date])` |

**AppSetting (configuración, no tabla)**: `ai.baseUrl`, `ai.apiKey` (cifrado), `ai.model`, `ai.imageModel`, `ai.maxSteps`; `whatsapp.mode`, `whatsapp.allowedPhones`, `whatsapp.stockDetail`, `whatsapp.rateLimit`; `stock.suspect_weights`, `stock.suspect_threshold`; `loyalty.downgradeEnabled`; `discount.maxManualPercent`; `automation.catchUpOnBoot`; `agent.retentionDays`. Todo se edita desde `/admin`; ningún secreto se lee desde el cliente.

**Sync**: van por LAN/relay las entidades de negocio (productos con sus campos nuevos, ventas, clientes, automatizaciones, niveles, descuentos, campañas y destinatarios). **No** viajan: `StockSuspect` (se recalcula), `MessageLog`/`AgentMessage` (locales; el número de teléfono no debe replicarse en claro a más equipos), `AgentConversation`, `DomainEvent` (locales). Cada caso ausente del `switch` de `sync-engine.ts` se documenta en el propio archivo con un comentario `// local-only: <razón>`. `full-db` y `backup.ts` deben incluir las tablas nuevas automáticamente (verificar que el respaldo sea por dump completo; si usa lista, añadirlas).

---

## 15. Fases de entrega y dependencias

Orden pensado para que cada fase deje valor y no bloquee a la siguiente. Tamaño relativo (S/M/L) es orientativo.

**Fase 0 — Cimientos (S–M, obligatoria antes de todo)**
- Migración base aditiva + `DomainEvent` + `notify()` + registro en `sync-engine`/backup + `init-db` (verificar 4 escenarios).
- `AppSetting` UI en `/admin` para parámetros globales ya existentes (`cashOpenRequiredHours` ya lo tiene; unificar).
- Centralizar `loyalty` (idea 10) **antes** de tocar POS para no multiplicar copias; este cambio es invisible al usuario si se siembran los niveles actuales.
- Criterio de salida: `tsc`, drift check, login E2E, 0 regresiones en POS.

**Fase 1 — Inventario confiable (ideas 1, 11, 2 en parte)**
1. Retiro con motivo + campos y reporte de referencias (S).
2. `StockMovement` visible y señal dura de descuadre (S).
3. Score de retiro + UI de sugerencias (M).
4. Modelo de stock dudoso (señales + pesos) + marca en inventario (M).
5. Imagen: modelo, sugerencia, cola, los 5 puntos de alta (M–L). Depende de Fase 0 (eventos para la cola).
6. Rediseño de filtros/acciones de inventario (M–L). Se puede solapar con 1–4.

**Fase 2 — Calendario y operación (ideas 3, 4)**
1. Recurrencia con ocurrencias + recordatorio persistente esquina superior derecha (M).
2. `CalendarEvent` a notificaciones por correo/WhatsApp (necesita Fase 3 para WhatsApp; nace in-app/email).
3. Automatizaciones: modelo, motor de reglas, UI constructor, dry-run, correo reutilizado (L). Depende del loop de dominio (Fase 0) y de `SupplierOrder.source`.

**Fase 3 — Canal WhatsApp y agente (ideas 5, 6, 7)**
1. `whatsapp-bridge` + emparejamiento + allowlist + comandos simples (L; riesgo de empaquetado, probar `.exe`).
2. `AiProviderConfig` + tools de lectura + permisos + log (M–L).
3. `notify` conectado a corte de turno y nota de pedido (S–M).
4. Resumen de turno enriquecido + envío manual/automático (M).
5. Wishlist visible, aviso de llegada, consulta de existencias, consentimiento (M). Depende de que la wishlist deje de estar oculta y del bridge.
6. Endurecimiento: rate limit, opt-out, hashing de teléfonos en logs (S).

**Fase 4 — Descuentos y niveles (ideas 9, 10)**
1. Motor `pricing.ts`, `DiscountRule`, `SaleDiscount`, UI `/descuentos` (L).
2. Niveles configurables, condiciones y migración de los hardcodeos (M–L). Depende de Fase 0 (centralización) y conversa con 9 para no duplicar aplicación.
3. Cupones (S, sobre el motor).

**Fase 5 — Crecimiento (ideas 8, 12)**
1. Campañas, segmentos, `MessageLog`, imágenes (L). Depende de 5/7 (canal, opt-in) y 9 (descuentos).
2. Propuestas de promoción (M) y atribución `Sale.campaignId` (S).
3. Panel de rentabilidad y recomendaciones (L). Depende de `PriceChange`/`unitCost` (ya existe) y de niveles para LTV.
4. `DailyMetric` materializada y loop (S).

**Fase 6 — Experiencia (idea 13, pulido de 11)**
- Atajos globales, paleta, `?`, pistas en POS (M). Es independiente y se puede adelantar cuando se quiera, pero rinde más con las ventanas ya rediseñadas.

**Riesgos principales y mitigación**
- **WhatsApp no oficial**: ban del número; mitigado con chip dedicado, rate limit, uso conversacional, opt-in y un canal alterno (correo/Telegram) siempre presente. Documentar en la UI que es un puente no oficial.
- **Migración/sync**: una tabla nueva que no está en `sync-engine` «funciona en un equipo y no en el otro». Mitigación: checklist de 0.3 + prueba de dos dispositivos.
- **Instalador Windows**: bridge Baileys y módulos nativos fuera del standalone. Mitigación: `outputFileTracingIncludes`, `prepare-standalone` debe **fallar** si faltan (ya lo hace con chunks), prueba del `.exe` real.
- **Costos de IA**: el admin paga su propia API; límites de `maxSteps`, resumen de salida y rate limit. Si no hay configuración, el agente queda apagado y el POS funciona igual.
- **Sobrecarga de UI**: cada ventana nueva debe usar los tokens light actuales (fondo blanco, tipografía 17/28/22/18, sin glassmorphism) y registrarse en `MAPA-MODULOS.md` §12. Los atajos no deben chocar con los del navegador.

**Lo que explícitamente NO se hace en este alcance**
- No se borran filas con historial ni se «limpia» la BD de ventas.
- No se permite al agente escribir en la BD ni ejecutar ventas/cambios; no se le da un token con escritura.
- No se envían promociones a clientes sin opt-in ni se compran listas.
- No se usa `sharp` en el servidor ni dependencias nativas nuevas en el servidor (lección v0.9.17).
- No se promete «IA que predice» sin explicar la fórmula: score de retiro, probabilidad de stock dudoso y elasticidad son modelos lineales con coeficientes visibles y recalibrables.

---

## 16. Criterios de aceptación globales (se repiten en cada fase)

1. `npx tsc --noEmit` limpio; `bash scripts/check-schema-drift.sh` dice «No difference detected».
2. BD nueva (instalador) → login → venta → corte; BD existente v0.9.24 → migra sin perder datos; segunda pasada idempotente; BD con `_prisma_migrations` estilo Prisma → no se rompe.
3. El `.exe` publicado arranca, carga la app con 0 errores 404 de `/_next/static`, y las funciones nuevas presentes (bridge, imágenes locales) funcionan en Windows.
4. Cada ventana nueva aparece en el sidebar con su gate de rol y en `MAPA-MODULOS.md` (técnico y bitácora §12).
5. Cada acción sensible escribe `AuditLog` (retiro, cambio de nivel, envío de campaña, generación de reporte, consulta del agente).
6. Los datos de prueba se borran con respaldo previo en `~/.hermes/cache/scratch/`, nunca en caliente.

---

## Anexo A — Alternativa: usar Hermes como agente externo en lugar del embebido

Si se prefiere no construir el agente dentro del POS: Hermes ya soporta `whatsapp` (Baileys, QR) y `whatsapp_cloud` (API oficial de Meta). La variante sería: Hermes corre en la misma máquina (ya está instalado), con `WHATSAPP_ALLOWED_USERS` apuntando al número del admin, y tools HTTP que consulten el POS (`/api/agent/...` con un token de solo lectura y alcance por rol). Ventajas: cero código de agente; desventajas: dos actualizaciones que mantener, el POS depende de otro servicio para el canal, y el modelo se configura en Hermes (en `~/.hermes/config.yaml`) no en la UI del POS. Para el requisito «que el administrador escriba su modelo, URL y API dentro del POS», la opción embebida (sección 5) es la que cumple literalmente.

## Anexo B — Glosario de archivos tocados (mapa rápido)

- Retiro/stock: `prisma/schema.prisma`, `src/app/api/products/[id]/route.ts`, `/api/products/route.ts`, `src/lib/stock-movements.ts`, `src/lib/retire-score.ts` (nuevo), `src/lib/stock-suspect.ts` (nuevo).
- Imágenes: `src/lib/product-images.ts` (nuevo), `src/app/api/products/[id]/images/route.ts` (nuevo), `src/app/(dashboard)/products/page.tsx`, `pos/page.tsx` (búsqueda y carrito), `orders/[id]/receive/route.ts`, `import/execute/route.ts`, `src/lib/pieces.ts`.
- Calendario: `src/app/api/calendar/route.ts`, `src/app/(dashboard)/calendar/page.tsx`, `src/components/ReminderStack.tsx` (nuevo), `src/lib/reminders-loop.ts` (nuevo).
- Automatizaciones: `src/lib/automation-*.ts`, `src/app/api/automations/*`, `src/app/(dashboard)/automatizaciones/page.tsx`.
- WhatsApp/agente: `whatsapp-bridge/`, `src/lib/agent/*`, `src/lib/notify.ts`, `src/app/api/whatsapp/*`, `src/app/api/agent/*`, `src/app/(dashboard)/admin/page.tsx`.
- Turnos: `src/lib/shift-report-email.ts`, `src/lib/shift-summary.ts` (nuevo), `src/app/api/shift-reports/route.ts`.
- Descuentos/niveles: `src/lib/pricing.ts`, `src/lib/loyalty.ts`, `src/app/api/discounts/*`, `src/app/(dashboard)/descuentos/page.tsx`, `pos/page.tsx` (quitar ternario), `sales/route.ts` (quitar umbrales).
- Rentabilidad: `src/lib/analytics/*`, `src/app/api/analytics/*`, `src/app/(dashboard)/reports/page.tsx`.
- Teclado: `src/lib/shortcuts.ts`, `src/components/CommandPalette.tsx`, `(dashboard)/layout.tsx`.

---

*Fin del documento. Cualquier implementación debe empezar por la Fase 0 y validar contra `docs/MAPA-MODULOS.md` y la skill `pos-workflow-checklist`.*

