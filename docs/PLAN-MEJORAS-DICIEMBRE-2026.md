# POS System — Plan de mejoras (notas de Riz, diciembre 2026)

> Base: v0.9.61 (`3ec3ec5`). Este documento convierte las notas de `~/Obzutos/Ideas a desarrollar… dic 2026.md` en un plan de implementación armónico: cada cambio declara **qué existe hoy (verificado en código)**, **qué se cambia**, **cómo afecta al resto del sistema** y **cómo se comprueba**.
> Regla transversal: toda migración es aditiva (`ALTER TABLE ADD COLUMN` / `CREATE TABLE IF NOT EXISTS`), toda API valida sesión + rol y audita, y ninguna función nueva rompe el flujo sin IA / sin internet / sin backups.

---

## 0. Mapa de bloques y orden de ejecución

| # | Bloque | Notas que cubre | Depende de |
|---|---|---|---|
| A | Administración como centro de configuración + permisos de ventanas del cajero | mover proveedor OpenAI, niveles y descuentos como desplegables, elegir ventanas del cajero | — |
| B | Respaldos: Windows, nube, "conservar siempre", importar JSON de respaldo, separar tipos de import/export | respaldo programado en Windows, vincular Google/nube, sin retención fija, importar JSON del respaldo, diferenciar import/export | A (UI en Administración) |
| C | Inteligencia artificial: globo global con Markdown, retirar ventana `/admin/ia`, imágenes en "crear publicidad" con propuesta previa y edición de propuestas | globo en toda la interfaz, colapsar ventana actual, arreglar imágenes (EPERM), propuesta antes de imagen, editar propuestas en mensajes | A (config del agente en Administración) |
| D | Avisos de llegada, clientes y pedidos (correcciones puntuales) | imagen si hay pedido / aviso al cajero si no, clientes a partir de usuarios, "crear pedido" = botón final | C (imagen de producto / WhatsApp) |

Orden: **A → B → C → D**. A desbloquea la UI donde viven B y C; B y C no se tocan entre sí; D reutiliza piezas de C.

---

## A. Administración: secciones y permisos de ventanas

### A.1 Estado actual (verificado)
- `src/app/(dashboard)/admin/page.tsx`: panel con tarjetas (apertura de caja, palabra clave) y `CollapsibleSection` (Importar datos, Reportes por correo, Sincronización).
- La configuración del proveedor IA vive en `src/app/(dashboard)/admin/ia/page.tsx` (enlace propio en el sidebar, `adminLinks`), con su propia caja de conversación.
- `/niveles` y `/descuentos` son ventanas independientes en `adminLinks`.
- El sidebar decide qué ve el cajero con reglas fijas en código: `adminCatalogHrefs` (`/departments`, `/payment-methods`), `isHelper`, y el bloqueo de rutas en `src/app/(dashboard)/layout.tsx` (lista blanca invertida: `isCashier && pathname.startsWith(...)`).

### A.2 Cambios

1. **Proveedor compatible con OpenAI dentro de Administración**
   - Extraer de `admin/ia/page.tsx` la tarjeta de configuración (URL base, modelo, API key enmascarada, temperatura, maxTokens, maxSteps, imageModel, enabled, probar conexión) a un componente `src/app/(dashboard)/admin/ia-config-section.tsx` exportado como `AiConfigSection`. Se monta en `/admin` como `CollapsibleSection` "Agente de IA — proveedor".
   - La página `/admin/ia` se elimina del sidebar y redirige a `/admin` (`redirect('/admin')` desde server component o `router.replace`), de modo que no queden dos configuraciones.
   - **Efecto en otras funciones**: `src/app/api/agent/config/route.ts` no cambia (misma API, solo cambia el lugar desde donde se invoca). El texto de error 400 de `/api/agent/chat` ("Administración → Agente de IA") se actualiza a "Administración → Agente de IA — proveedor".

2. **Niveles de cliente como desplegable en Administración**
   - Extraer el contenido de `niveles/page.tsx` a un componente `NivelesSection` (mismo estado/fetch a `/api/loyalty/tiers`); `/admin` lo monta en `CollapsibleSection` "Niveles de cliente" con `defaultOpen={false}`.
   - `/niveles` permanece como redirección a `/admin` (compatibilidad con enlaces viejos) y se quita de `adminLinks` y de `NAV_PAGES` de `src/lib/shortcuts.ts` (el atajo `G N` deja de existir o apunta a `/admin`).
   - No cambia ninguna regla de negocio: el POS y `/api/sales` siguen leyendo `LoyaltyTier` como hoy.

3. **Descuentos como desplegable en Administración**
   - Igual: extraer `DescuentosSection` del cuerpo de `descuentos/page.tsx`; `/admin` lo monta en `CollapsibleSection` "Descuentos". `/descuentos` redirige a `/admin`; sale de `adminLinks`.
   - El motor `pricing.ts`, `SaleDiscount` y la API `/api/discounts` no se tocan.

4. **El administrador decide qué ventanas ve el cajero**
   - Nuevo setting `AppSetting` key `cashierWindows` (JSON `{ "allowed": string[] }`). Por defecto: el conjunto actual (`/`, `/pos`, `/products`, `/customers`, `/calendar`, `/suppliers`, `/departments`, `/payment-methods`, `/sales`, `/orders`, `/reports`? no — hoy el cajero NO ve `/departments` ni `/payment-methods`; el set por defecto debe reproducir exactamente el comportamiento actual para no cambiar nada sin decidirlo).
   - Set por defecto: `["/", "/pos", "/products", "/customers", "/calendar", "/suppliers", "/sales", "/orders"]`. Todo lo demás (admin, finance, users, taxes, audit, reports, importar, sync, automatizaciones, mensajes, rentabilidad, niveles, descuentos, ia, whatsapp, settings) queda fuera salvo que se marque.
   - Nueva API `GET/PUT /api/role-windows` (ADMIN): lee/guarda `cashierWindows`; validación contra una lista canónica de rutas; auditoría `update role_windows`.
   - En `/admin` → `CollapsibleSection` "Ventanas visibles para el cajero": lista de rutas con checkbox (nombre legible), botón Guardar.
   - **Efecto en Sidebar**: `Sidebar.tsx` deja de usar solo reglas fijas; recibe la lista (hook `useCashierWindows` que lee el setting desde una API pública autenticada o desde `/api/me`) y filtra los enlaces de cajero/ayudante con ella. Las reglas duras de seguridad se mantienen: ADMIN siempre ve todo; HELPER nunca ve `/products` ni `/orders` (regla actual); una ruta no permitida no aparece en el menú.
   - **Efecto en layout**: `(dashboard)/layout.tsx` debe consultar la misma lista antes de redirigir; si no, el menú y el guard divergen. Se centraliza en `src/lib/window-access.ts` (pura: `canRoleAccessWindow(role, path, allowed)`), usada por ambos lados. Para evitar parpadeo, el layout carga la lista una vez por sesión (cache en memoria) y, mientras carga, no expulsa.
   - La paleta de comandos (`NAV_PAGES`) también filtra por la lista.

### A.3 Aceptación
1. `/admin` muestra "Agente de IA — proveedor" y al guardar/probar conexión se comporta igual que antes; `/admin/ia`, `/niveles` y `/descuentos` redirigen a `/admin`.
2. El sidebar ADMIN ya no muestra esos tres enlaces sueltos.
3. Con `cashierWindows = ["/", "/pos", "/reports"]`: el cajero ve en el menú solo Dashboard, POS y Reportes; entrar por URL a `/customers` lo redirige a `/`; el ADMIN no se ve afectado; el HELPER sigue sin `/products` ni `/orders` aunque estén marcados.
4. Cambiar la lista y recargar aplica a los cajeros sin reiniciar.

---

## B. Respaldos, importación y exportación

### B.1 Estado actual (verificado)
- `src/lib/backup.ts`: `BackupConfig { enabled, intervalHours, retentionDays, folder, lastRunAt, lastResult }` en `AppSetting backupConfig`; `runBackup()` escribe `backup-<stamp>.json` en `folder` o en `POS_USER_DATA/backups`; `cleanOldBackups()` borra por `retentionDays` (si es ≤0 no borra). `restoreFromBackup()` restaura desde archivo local de la carpeta.
- `src/lib/backup-loop.ts`: `setInterval` de 60 s, primera revisión al minuto (arrancado desde `instrumentation.ts`); hoy no corre la primera revisión inmediata ni deja constancia de por qué no ejecutó.
- `src/app/api/backup/route.ts`: GET (config + lista + descarga), POST `run|save|restore`. No importa un JSON externo.
- `importar/page.tsx` (montado en `/admin` como "Importar datos"): UI con respaldo, restauración, exportar inventario JSON, "Eliminar todo" e importación DBF/CSV/XLSX/JSON. El mismo bloque mezcla respaldo y importación sin jerarquía visual.
- `api/import/preview/route.ts` acepta `.dbf,.csv,.xlsx,.xls,.json`.

### B.2 Cambios

1. **Respaldo programado fiable en Windows**
   - `backup-loop.ts`: revisar cada 60 s **y** ejecutar una comprobación a los 15 s del arranque (catch-up: si el equipo estuvo apagado y la hora ya pasó, `shouldRunBackup` devuelve true y corre).
   - `runBackup()`: registrar en `lastResult` la causa cuando no se pudo escribir (ya lo hace) y añadir al resumen la ruta real usada; verificar en Windows que `POS_USER_DATA` está definido (Electron ya lo pasa) y evitar rutas con `Program Files` (el fallback por defecto es `POS_USER_DATA/backups`).
   - No cambiar la unidad de disco ni `prisma` durante el respaldo (es un dump JSON, no depende de permisos de escritura en `public/`).
   - Prueba en Linux: simular `POS_USER_DATA=/tmp/posdata` y comprobar archivo creado + `lastRunAt`; en Windows el mismo código usa `path.join` (compatible).

2. **Subir los respaldos a la nube (Google u otro servicio)**
   - No meter OAuth ni SDK pesado en el instalador. Diseño degradable: "destino en la nube" = **carpeta sincronizada local** (Google Drive Desktop, OneDrive, Dropbox) o **rclone** si está instalado.
   - `BackupConfig` gana `cloud: { provider: 'none'|'gdrive'|'onedrive'|'dropbox'|'custom', path: string, mode: 'copy-after-backup' }`. La UI de Administración permite: elegir proveedor, escribir/pegar la ruta local de la carpeta sincronizada (ej. `C:\Users\Riz\Google Drive\Respaldos POS`), botón "Probar ruta" que escribe y borra un archivo de prueba. `runBackup()` copia el JSON recién creado a `cloud.path` si está configurado (best-effort: si falla, el respaldo local sigue siendo OK y se anota "nube: error…").
   - En la UI se explica que la cuenta se vincula en el cliente de escritorio del proveedor (Drive/OneDrive/Dropbox), y se valida que `cloud.path` exista y sea escribible al guardar. Es la forma segura y sin dependencias de subir a una ruta de la nube.
   - `api/backup` `save` acepta `cloud`.

3. **Conservar siempre las copias (sin número fijo de días)**
   - `retentionDays = 0` significa "conservar todas" (hoy `cleanOldBackups` ya no borra con ≤0, pero la UI limita `min=1` y el API fuerza `Math.max(1, …)`). Cambiar API y UI: valor `0` = "Conservar siempre (no borrar)"; etiqueta dinámica. `cleanOldBackups` con 0 no borra; el campo se documenta en el plan y en la UI.

4. **Importar el JSON generado por el respaldo**
   - En la tarjeta "Respaldos" de Administración, añadir "Importar respaldo desde archivo": input file `.json`, se envía al servidor, se valida `app === "pos-system"` con `data`, y se ofrece **Restaurar** (mismo flujo de confirmación `RESTAURAR` y mismo `restoreFromBackup`). Para archivos subidos se usa una ruta temporal en `os.tmpdir()` y se borra después; no se confía en el nombre.
   - Nueva acción `POST /api/backup { action: "import-json", fileName, content }` (o multipart) que valida y llama a `restoreFromBackup` con un `filePath` temporal; `restoreFromBackup` acepta cualquier ruta existente (ya lo hace).
   - También se acepta JSON de respaldo en el importador genérico **solo** en el bloque "del propio programa" (ver punto 5).

5. **Diferenciar visualmente los tres tipos de datos**
   - Reorganizar `importar/page.tsx` en tres bloques con encabezado, icono y color distintos:
     - **"Datos del propio POS"** (azul/archivo): Respaldo/restauración/importar JSON de respaldo + "Exportar datos del programa (JSON)".
     - **"Exportar a CSV"** (verde/hoja): exportaciones de inventario y otras tablas a CSV (reutiliza `/api/products/export?format=csv` y los exports existentes de ventas/pedidos).
     - **"Importar desde otros programas"** (ámbar/importación): acepta **solo `.dbf` y `.csv`**; se quita XLSX/XLS y JSON de esta sección (el backend `preview` sigue aceptando .xlsx por compatibilidad de API, pero la UI de este bloque no lo ofrece; el endpoint de "otros programas" valida extensión y rechaza lo demás con 400).
   - Añadir un parámetro `mode=external|own` a `/api/import/preview` y `/api/import/execute`: `external` rechaza cualquier extensión que no sea `.dbf`/`.csv`; `own` acepta JSON de respaldo/exportación del POS.

6. **Verificación**
   - `tsc` limpio; con `POS_USER_DATA` temporal: `runBackup` crea archivo, `lastResult` lo refleja, `retentionDays=0` no borra; `cloud.path` recibe copia; `import-json` restaura un backup real (BD de prueba) y rechaza un JSON ajeno.

### B.3 Aceptación
1. Con `enabled=true, intervalHours=1`, reiniciar el servidor con `lastRunAt` de hace 2 h → a los pocos segundos de arrancar se ejecuta un respaldo nuevo y `lastRunAt` se actualiza.
2. Poner `retentionDays=0`: "Conservar siempre" se guarda y no se borra ningún archivo; con 1 se borran los de más de 1 día.
3. Configurar una carpeta de nube existente: tras "Crear respaldo ahora" hay copia en ambas carpetas; si la carpeta no existe, el respaldo local se crea y se avisa.
4. Subir un `backup-*.json` desde "Importar respaldo desde archivo" restaura la BD con la confirmación; un JSON sin `app:"pos-system"` se rechaza.
5. En "Importar desde otros programas" un `.xlsx` o `.json` se rechaza con mensaje claro; `.dbf` y `.csv` siguen funcionando.

---

## C. Inteligencia artificial, publicidad y propuestas

### C.1 Estado actual (verificado)
- Agente: `src/lib/agent/{config,tools,loop,permissions,probe,image}.ts`; API `/api/agent/config` y `/api/agent/chat` (solo ADMIN/CASHIER, HELPER 403). Ventana `/admin/ia` con formulario y caja de chat.
- La caja de chat solo existe en `/admin/ia`; no hay globo global ni render Markdown (las respuestas se muestran con `whitespace-pre-wrap`).
- Generación de imagen de campaña: `POST /api/campaigns/[id]/image` → `generateCampaignImage()` escribe en `public/campaigns` → **falla en Windows** con `EPERM` porque `public/` está dentro de `Program Files\POS System\resources\standalone`. Sin `imageModel` responde 409 y la UI dibuja un canvas en el navegador.
- Propuestas de promoción: `GET /api/promotions/suggestions` (motor puro `promo-engine.ts`, sin persistencia). En `/mensajes` las tarjetas solo se muestran; no se pueden editar.

### C.2 Cambios

1. **Globo de chat global con Markdown para todos los usuarios**
   - Componente `src/components/AgentBubble.tsx`, montado en `(dashboard)/layout.tsx` (visible para ADMIN, CASHIER y HELPER; el HELPER hoy recibe 403 del API: se permite también al HELPER con alcance de solo lectura de catálogo, o se muestra deshabilitado con el mensaje del API; decisión: habilitar el globo para todos los roles con sesión y que el API aplique el alcance existente).
   - Botón flotante circular abajo-derecha; al abrir, panel lateral/dialog con historial de la conversación (estado local + `conversationId`), input, indicador de "pensando", y render de respuestas en **Markdown** (negritas, listas, tablas, código, enlaces). Para no añadir dependencias se implementa un renderer mínimo `src/lib/markdown.tsx` (párrafos, listas, `**negrita**`, `` `código` ``, encabezados, tablas simples, enlaces) con React, escapando HTML; si se prefiere, `react-markdown` es la alternativa (requiere instalar).
   - El globo usa `POST /api/agent/chat` tal cual; añade botón "Nueva conversación" y muestra las herramientas usadas como chip discreto.
   - **Efecto**: el globo no debe tapar acciones críticas del POS (botón de cobro): se posiciona con margen y se puede minimizar; no aparece en `/login` ni `/register`; no se muestra si el agente está desactivado (muestra "Agente no configurado" o se oculta según setting).

2. **La ventana actual del agente colapsa y desaparece**
   - `/admin/ia` deja de existir como ventana (redirige a `/admin`); su configuración vive en `AiConfigSection` (bloque A). La caja de chat de `/admin/ia` se elimina porque el globo la reemplaza.
   - `adminLinks` pierde "Agente de IA"; `NAV_PAGES`/atajos no lo referencian.
   - El endpoint `/api/agent/chat` añade `markdown: true` en la respuesta (no cambia el texto).

3. **Arreglar la generación de imágenes y moverla a "Crear publicidad"**
   - `src/lib/agent/image.ts`: guardar en `POS_USER_DATA/campaigns/` (igual que `product-images.ts` usa `POS_USER_DATA/uploads/products`), nunca en `public/`. Devolver `mediaPath` como `campaigns/<archivo>.png` (sin `/public`).
   - Nueva ruta `GET /api/campaigns/[id]/image` que sirve el archivo desde `POS_USER_DATA/campaigns` con `Content-Type` y `Cache-Control` (como `/api/products/[id]/image`); la UI usa esa URL en lugar de `/campaigns/...`.
   - `POST /api/campaigns/[id]/image` valida `POS_USER_DATA` escribible y da un mensaje claro si no; si `imageModel` está vacío, sigue devolviendo `needsCanvas` y el canvas se mantiene como respaldo.
   - En `/mensajes`, renombrar/añadir sección **"Crear publicidad"**: dentro de Campañas, un botón "Crear publicidad" abre un editor (nombre, objetivo, canal, texto, segmento, ventana horaria, tope diario) y el bloque de imagen. El botón "Generar imagen" ya no está en el globo de chat.
   - **Efecto en envíos**: `Campaign.mediaPath` sigue guardando la ruta relativa (`campaigns/...`); `processCampaigns` puede seguir enviando solo texto en esta iteración (la imagen se descarga desde la vista de campaña). Se documenta que el envío como adjunto por WhatsApp queda fuera de este cambio.

4. **Antes de generar la imagen, el agente hace una propuesta**
   - Nuevo endpoint `POST /api/campaigns/[id]/proposal` (ADMIN): arma una propuesta de publicidad para la campaña (título, texto corto, prompt de imagen, descuento sugerido si aplica, segmento sugerido) usando el agente configurado (`runAgent` con un prompt de redacción sin tools o con un prompt estructurado) y, si el agente no está disponible, una plantilla determinista. Devuelve `{ title, body, prompt, discountPct? }` sin generar imagen.
   - UI: al pulsar "Generar imagen" en una campaña, primero se abre un diálogo "Propuesta del agente" con esos campos **editables**; botón "Confirmar y generar imagen" → llama a `POST /api/campaigns/[id]` (guardar `name/body` si se editaron) y luego a `POST /api/campaigns/[id]/image` con el prompt confirmado (la ruta de imagen acepta `{ prompt }` opcional y lo pasa a `generateCampaignImage`).
   - Si el agente no está configurado, la propuesta es la plantilla y el diálogo lo indica; el flujo nunca se bloquea.

5. **Editar los datos de las propuestas en "Mensajes y anuncios"**
   - Nueva tabla `ProposalOverride` (migración aditiva): `id, kind, productId Int?, title, reason, discountPct Float?, body, audienceHint, updatedById, updatedAt, createdAt`, `@@unique([kind, productId])`.
   - `GET /api/promotions/suggestions`: tras calcular las sugerencias del motor, aplica overrides por `kind+productId` (título, motivo, descuento, texto/audiencia). Devuelve `edited: true` en las que tienen override.
   - `PUT /api/promotions/suggestions` (ADMIN): guarda/borra override de una propuesta `{ kind, productId, title, reason, discountPct, body, audienceHint }`; valida números (0–90 % descuento) y audita `update promotion_proposal`.
   - En la tarjeta de propuesta de `/mensajes`: botón "Editar" → campos en línea (título, motivo, descuento %, texto/audiencia) + Guardar / Restaurar (borra override). "Crear campaña" usa los valores editados.
   - **Efecto**: el motor sigue siendo la fuente; el override es solo presentación y valores propuestos (no cambia precios ni reglas reales; al crear la campaña el admin sigue confirmando).
   - El registro de la tabla entra en `backup.ts` (dumpAllData es genérico, se incluye solo) y no viaja por sync (local).

### C.3 Aceptación
1. El globo aparece en `/pos`, `/products`, `/sales` para ADMIN y CASHIER; una respuesta con `**negritas**`, lista y tabla se ve formateada; se puede cerrar/minimizar y no tapa el botón de cobro.
2. `/admin/ia` redirige a `/admin`; el sidebar no muestra "Agente de IA"; la configuración se guarda desde `/admin` y "Probar conexión" funciona.
3. Con `imageModel` configurado en Windows/Linux, "Generar imagen" en una campaña crea el PNG en `POS_USER_DATA/campaigns/` y la vista lo muestra vía `/api/campaigns/[id]/image` (sin EPERM).
4. Sin `imageModel`, "Generar imagen" mantiene la pieza canvas.
5. "Generar imagen" abre primero la propuesta editable; cancelar no genera nada; confirmar guarda cambios y genera.
6. Editar una propuesta en `/mensajes` persiste tras recargar (`edited: true`); "Restaurar" vuelve al cálculo del motor.

---

## D. Avisos de llegada, clientes y pedidos (correcciones)

### D.1 Estado actual (verificado)
- `DeliveryNotice` se crea en `POST /api/orders/[id]/receive` cuando un producto recibido coincide con `CustomerWishlistItem`; `notifyDeliveryNotices(orderId)` envía WhatsApp de texto al cliente; `DeliveryNoticeBanner` muestra el aviso al cajero y `confirm` lo cierra. `DeliveryNotice.orderId` es obligatorio.
- WhatsApp entrante: `handleIncoming` resuelve STOP → empleado con `whatsappPhone` → cliente por teléfono → allowlist. Un número desconocido fuera de la allowlist no crea nada (`no-permitido`).
- Pedidos: diálogo "Nuevo Pedido" termina con dos botones: "⏸ Guardar en espera" y "Crear Pedido (N prods.)" (submit). El estado `on_hold` se activa después con "Marcar como listo" en el detalle.

### D.2 Cambios

1. **Imagen si hay pedido; aviso al cajero si no lo hay**
   - Interpretación implementada (documentada): cuando llega un producto que un cliente pidió (wishlist):
     - Si la llegada viene de un **pedido recibido** (`orderId` existe): se envía al cliente el aviso por WhatsApp con la **imagen del producto** adjunta si existe (`/api/products/[id]/image`/`productImageFile`), usando `bridgeSend` extendido para media (si el puente no soporta media, cae a texto).
     - Si la llegada **no** viene de un pedido (p. ej. se sube stock/crea producto y coincide una wishlist): se crea un `DeliveryNotice` con `orderId = null` para el **aviso al cajero** en el banner, sin envío de WhatsApp al cliente.
   - `DeliveryNotice.orderId` pasa a `Int?` (migración aditiva); `DeliveryNoticeBanner` tolera `orderId` nulo ("Llegada directa") y el API `GET /api/delivery-notices` hace `include` seguro.
   - El envío de imagen en `bridgeSend`: ampliar la firma `bridgeSend(to, text, media?)` (el puente Baileys ya expone `POST /send {to,text,media?}` según el diseño §5.3; si el puente ignora el campo, se envía texto).

2. **Se crean clientes a partir de los usuarios**
   - En `handleIncoming`: si el número no es empleado ni cliente registrado y la consulta es de catálogo (o viene con `pushName`), se crea un `Customer` con `name = pushName || 'Cliente WhatsApp'`, `phone = from`, `active = true`, `marketingOptIn = false`, y se continúa con `handleCustomerMessage` (ya verificado por teléfono). Se registra en auditoría `create customer (whatsapp)`.
   - Si el número está en la allowlist (empleado/contacto de confianza), comportamiento actual sin crear cliente.
   - No se activa opt-in de marketing automáticamente.

3. **"Eliminar la opción de crear pedido" = botón final**
   - En `orders/page.tsx`, el botón final `Crear Pedido (N prods.)` se elimina del diálogo "Nuevo Pedido"; queda **"Guardar en espera"** (crea el pedido en `on_hold`) y el pedido se activa desde el detalle con "Marcar como listo" (ya existe). La posibilidad de crear pedidos se mantiene intacta (mismo `POST /api/orders`, mismo flujo de recepción y correos al marcar listo).
   - Se actualiza la ayuda del diálogo ("El pedido se guarda en espera; márcalo como listo desde la lista para enviarlo al proveedor") y se conserva `handleCreate` con el status correspondiente.

### D.3 Aceptación
1. Recepción de pedido con producto en wishlist y cliente con teléfono/canal activo → WhatsApp con imagen (o texto si no hay imagen/puente) y banner de aviso al cajero.
2. Ajuste manual de stock que cubre una wishlist sin pedido → aparece el aviso al cajero sin `pedido #` y no se envía WhatsApp.
3. Número desconocido que pregunta por un producto → se crea `Customer` con su teléfono y nombre de perfil, y responde el catálogo; no se marca opt-in.
4. El diálogo de Nuevo Pedido solo muestra "Guardar en espera"; el pedido se crea en `on_hold`; "Marcar como listo" lo activa y el resto del flujo funciona igual.

---

## E. Fases de entrega y riesgos

1. **Fase A** — refactor de Administración (extraer secciones, redirecciones), `cashierWindows` + API + Sidebar/layout/paleta.
2. **Fase B** — backups (loop/Windows/cloud/retention 0/import-json) y separación visual de import/export con validación `external|own`.
3. **Fase C** — `AgentBubble` + Markdown, retiro de `/admin/ia`, imagen de campaña en `POS_USER_DATA` + GET media + "Crear publicidad", propuesta previa y `ProposalOverride`.
4. **Fase D** — avisos con imagen/`orderId` nullable, alta de clientes desde WhatsApp, quitar botón final "Crear Pedido".

Riesgos y mitigaciones:
- **Rutas `/niveles`, `/descuentos`, `/admin/ia`**: enlaces viejos → redirección a `/admin`;
- **Globo global y clicks del POS**: z-index y margen; puede minimizarse y no se monta en login;
- **Permisos del cajero**: la lista `cashierWindows` no puede habilitar rutas de administración ni romper las reglas duras de HELPER; validación del lado servidor en APIs sensibles se mantiene (no depende solo del menú);
- **Backup en Windows**: nunca escribir en `Program Files`; `POS_USER_DATA` es la raíz de escritura; la nube es una copia best-effort;
- **Imágenes**: sin `sharp`, archivos en `POS_USER_DATA` y servidos por API;
- **Migraciones**: solo aditivas; `orderId` nullable y `proposal_overrides` nueva; `prisma db push` en dev + migración SQL + `init-db` en clientes.

Cada fase cierra con: `npx tsc --noEmit`, `npm run build` (o al menos `next build` dev), prueba funcional descrita, y registro en `docs/MAPA-MODULOS.md`. Los commits se suben a `main`; el release se publica solo al terminar todo (indicación de Riz).


---

## F. Resultados de verificación (22 dic 2026, v0.9.62)

Pruebas ejecutadas contra el build standalone con una copia de la BD (`/tmp/qa-pos.db`), sesión de ADMIN de prueba (`qa_plan`, eliminada del dev DB al terminar):

- `npx tsc --noEmit` limpio; `npm run build` correcto.
- **Ventanas del cajero**: GET devuelve 8 por defecto; PUT con `["/","/pos","/reports","/departments","/nope"]` guarda `["/","/pos","/departments","/reports"]` (luego se filtra `neverCashier` en `sanitizeCashierWindows`) y `/nope` se descarta; se restauró la lista por defecto.
- **Respaldo**: guardar con `retentionDays: 0` y `cloud: {provider:"gdrive", path:"/tmp/qa-cloud"}` persiste; `run` crea el JSON en la carpeta local y lo copia a la nube; `lastResult` reporta "conservar siempre".
- **Importar JSON de respaldo**: `POST /api/backup/import` con el `backup-*.json` real restaura 19 tablas (ok); un JSON con `app:"otro"` se rechaza con 400.
- **Otros programas**: `.txt` con `mode=external` → 400 con mensaje; `.csv` → vista previa correcta.
- **Propuestas**: `/api/promotions/suggestions` devuelve 550 propuestas; PUT crea override (`title` editado, `edited: true`, descuento 15); reset lo borra.
- **Publicidad**: campaña creada; `/proposal` con agente simulado devuelve `source:"agente"` y con agente apagado `source:"plantilla"`; `PUT /api/campaigns/[id]` guarda; `POST image` sin `imageModel` → 409 `needsCanvas`; con proveedor simulado (endpoint OpenAI-compatible) responde 200, el PNG queda en `POS_USER_DATA/campaigns/` y `GET /api/campaigns/1/image` responde 200 (69 bytes).
- **Agente**: `/api/agent/chat` responde con el modelo simulado y guarda conversación; `GET /api/agent/config` responde enmascarado.
- **Páginas**: `/admin`, `/niveles`, `/descuentos`, `/mensajes`, `/importar`, `/pos`, `/` responden 200; `/admin/ia` emite `NEXT_REDIRECT` hacia `/admin`.

Pendiente fuera de este entorno: probar el instalador `.exe` en Windows (empaquetado y bridge con `imageBase64`), y publicar el release (solo tras esa prueba).


### F.1 Verificación visual (capturas headless, 22 dic 2026)

Capturas con `chrome-headless-shell` + CDP propio (`/tmp/shot.mjs`) contra el standalone con sesión de ADMIN:
- **/admin**: secciones "Agente de IA — proveedor" y "Niveles de cliente" abiertas se ven completas y alineadas; "Ventanas visibles para el cajero" muestra la lista de 22 ventanas en dos columnas con casillas, rutas y etiqueta SOLO ADMIN en las deshabilitadas. Sin texto cortado ni superpuesto.
- **/mensajes → Crear publicidad**: diálogo con Nombre, Texto del anuncio, Objetivo, Canal y botones Cancelar / Crear y proponer imagen, legible y sin traslapes.
- **/pos con asistente abierto**: el globo se movió a la izquierda en el POS y se corrigió su posición (`left-4 lg:left-[272px]`) porque con `left-4` quedaba parcialmente detrás del sidebar de 256 px; ahora el panel se ve completo (cabecera, ayuda, campo de texto) y no tapa el botón Cobrar del panel derecho.
- **/importar**: se corrigió el encabezado (seguía diciendo "Importar Datos" por un reemplazo que no coincidió por sangría) → "Datos: respaldos, importar y exportar", subtítulo con los tres bloques, botón "Exportar inventario (JSON)" y encabezado propio del bloque "Importar desde otros programas (.dbf y .csv)".
- Pruebas de regresión: `npx vitest run` → 26 archivos, 180 pruebas en verde.
