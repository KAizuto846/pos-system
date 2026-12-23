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
| G | Experiencia de uso: menos fricción y una interfaz más agradable (texto amigable, teclado, estados vacíos, tokens visuales) | — (capa de presentación transversal; ver §G) | — |

Orden: **A → B → C → D → G**. A desbloquea la UI donde viven B y C; B y C no se tocan entre sí; D reutiliza piezas de C. **G se entrega por fases independientes (G1…G6) y puede solaparse con B/C/D**: G1 (tokens y primitivos) no depende de nadie y conviene arrancarlo primero porque reduce el retrabajo visual de B/C; G nunca toca lógica, BD ni permisos.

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

---

## G. Experiencia de uso: menos fricción y una interfaz más agradable

> Bloque nuevo (22 dic 2026), a petición de Riz: "hacer más amigable para el usuario, eliminar la fricción entre el usuario y la interfaz y que sea más agradable visualmente". Complementa A–D y **no cambia ninguna regla de negocio**: es un bloque de capa de presentación, interacción y accesibilidad. Todo lo que toca la lógica se limita a **leer** datos que ya existen (`imageUpdatedAt` ya viene en `view=pos`) o a **añadir** metadatos de UI (`?vista=`, atajos, textos).

### G.0 Marco: tres definiciones operativas

1. **Fricción** = cada vez que el usuario tiene que *adivinar*, *esperar sin señal*, *confirmar en una ventana del navegador*, *volver a teclear lo mismo* o *leer un error que no le dice qué hacer*. Cada punto de esta sección elimina un mecanismo de fricción concreto, identificado por archivo y línea.
2. **Amigable** = el texto habla como la persona que atiende el mostrador (español, con acentos, sin jerga técnica); los estados vacíos explican *qué hacer*; los errores dicen *qué pasó y cómo se arregla*; nada importante depende de recordar un atajo.
3. **Agradable** = ritmo visual consistente (una sola escala tipográfica, un solo radio, un solo acento), jerarquía clara, cifras alineadas, movimiento discreto y respeto por `prefers-reduced-motion`.

### G.1 Cimientos de diseño que aplican a todo (tokens y convivencia)

Antes de tocar pantallas, fijar las reglas para que cada cambio sume en vez de pelear con el anterior. Todo vive en `src/app/globals.css` (bloque `@theme`, ya es la única fuente; no hay `tailwind.config`).

#### G.1.1 Escala tipográfica: acabar con los cinco tamaños "a mano"

Hoy hay **390 usos de `text-xs`, 272 de `text-sm` y ~350 tamaños arbitrarios** (`text-[10px]` 70, `text-[11px]` 61, `text-[12px]` 51, `text-[13px]` 72, `text-[14px]` 37, `text-[15px]` 43, `text-[17px]` 18). Eso produce que dos tarjetas vecinas se vean de "sistemas" distintos.

Regla nueva: **sólo 5 pasos** y se usan SIEMPRE por su nombre semántico (se definen como utilidades en `@theme` para que `text-body` etc. funcionen igual que las de Tailwind):

```css
/* globals.css · bloque @theme (añadir al final, después de --radius) */
--text-caption: 11px;   --text-caption--line-height: 16px;   /* pistas, badges, metadatos */
--text-small:   12.5px; --text-small--line-height: 18px;     /* etiquetas, texto auxiliar */
--text-body:    15px;   --text-body--line-height: 22px;      /* texto normal (era text-[15px]) */
--text-title:   18px;   --text-title--line-height: 24px;     /* títulos de sección */
--text-h1:      26px;   --text-h1--line-height: 32px;        /* encabezado de ventana */
```

- Migración: reemplazo mecánico `text-[15px]`→`text-body`, `text-[13px]`/`text-[14px]`→`text-body` (si es texto que se lee de pie) o `text-small` (si es metadato), `text-[10px]`/`text-[11px]`→`text-caption`, `text-[17px]`→`text-body`, `text-2xl font-bold` en `<h2>` de ventana → `text-h1 font-semibold tracking-tight` (unifica los 7 estilos de encabezado distintos que hoy hay; la mayoría se ve igual pero el de `/rentabilidad`, `/mensajes` y `/admin/whatsapp` usa `text-[28px] font-semibold` y el resto `text-2xl font-bold`).
- Comando de verificación: `grep -rho 'text-\[[0-9]*px\]' src --include=*.tsx | wc -l` debe llegar a **0** (o quedar sólo en la nota de impresión del ticket).

#### G.1.2 Números: `font-variant-numeric: tabular-nums`

Hoy hay **1 solo** uso de `tabular-nums` en todo el proyecto. En POS, ventas, pedidos y finanzas las columnas de precios "bailan" al cambiar de fila porque `1` es más angosto que `8`. Regla: toda celda o cifra de dinero/cantidad va con `tabular-nums` — se añade a `body` global y se deja una utilidad para forzarlo en líneas inline:

```css
/* globals.css · @layer base */
body { font-variant-numeric: tabular-nums; }
```

Y en las tablas y filas de totales (`/pos` importe por línea, `/sales`, `/orders`, `/finance`, `/reports`) se aplica `font-mono` para los totales grandes o simplemente se deja heredar. Aceptación: al seleccionar una fila en `/pos` y cambiar la cantidad, el importe y el total no se desplazan horizontalmente.

#### G.1.3 Radios, sombras y movimiento coherentes

- Radios: `rounded-lg` (0.5rem) es el estándar; `rounded-2xl` sólo en hero/cabecera y globo; `rounded-full` sólo en píldoras y botones circulares. Existen hoy `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-2xl` mezclados en la misma barra (`/pos` busca con `rounded-2xl` y el botón interno con `rounded-full`, aceptable por ser el buscador; pero en `/products` y `/customers` el mismo elemento oscila entre `rounded-lg` y `rounded-xl`). Regla: **el bloque que contiene un formulario use `rounded-xl`, sus campos `rounded-lg`, y nada más**.
- Sombras: una sola sombra de tarjeta (`shadow-[0_1px_3px_rgba(22,24,26,0.06)]` ya la usa el dashboard) y una sola sombra flotante (diálogo: la que ya tiene `dialog.tsx`). Quitar las sombras ad-hoc con distintos valores de blur/difusión.
- Movimiento: 120–180 ms, `ease-out`, nada que dure más de 280 ms. **Añadir respeto global**:
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
}
```
hoy no existe ninguna regla `prefers-reduced-motion` en el repo.

#### G.1.4 Contraste en tema claro y oscuro

El tema claro pasó a ser el defecto (`--color-canvas: #f6f7f8`, texto `#16181a`) y el oscuro se activa con `html.dark`. Dos problemas visibles: (1) en `login/page.tsx` el `bg-gradient-to-b from-brand to-brand-strong` con texto blanco funciona en claro, pero en oscuro `--color-brand` es `#10b981` y `--color-brand-strong` `#059669` → el blanco sobre verde claro baja el contraste a ~2.3:1; (2) `danger-300` sobre `danger-500/8` en `/login` (mensaje de error) es ilegible en claro. Regla: usar siempre tokens semánticos pares (`text-danger-700 dark:text-danger-300`, `bg-danger-50 dark:bg-danger-950/40`), y revisar con la lista de combinaciones aprobadas (WCAG AA ≥ 4.5:1) que se añade en G.1.4.

#### G.1.5 Foco visible y tamaño de toque

- `button.tsx` ya declara `focus-visible:ring-1 focus-visible:ring-brand/60`, pero `input.tsx` y los `<button>` nativos de `pos/page.tsx` no. Regla global:
```css
@layer base {
  :focus-visible { outline: 2px solid color-mix(in srgb, var(--color-brand) 70%, transparent); outline-offset: 2px; }
  input, select, textarea { scroll-margin-top: 6rem; }
}
```
- Todo control interactivo que se toca con el dedo debe tener ≥ 40 px de alto en `pointer: coarse`
```css
@media (pointer: coarse) { button, [role="button"], input, select { min-height: 40px; } }
```
(sólo en `pointer: coarse`, para no inflar las filas densas del inventario en escritorio).

### G.2 Diplomacia del error: los mensajes son la primera interfaz

Hoy el error más visto en el POS es `window.confirm` **11 veces en 9 archivos**, `alert()` 2 veces en `Sidebar.tsx` (cierre de turno), y muchos `catch {}` **vacíos** que hacen que, si algo falla, el usuario no vea nada y pulse otra vez. Ejemplos verificados: `orders/page.tsx:490` (`loadPendingItems` traga el error con `catch {}`), `StockAlertBanner.tsx:33`, `ReminderStack.tsx:30-33`.

#### G.2.1 Un solo componente de confirmación: `ConfirmDialog`

- Crear `src/components/ui/confirm-dialog.tsx` (usa el `Dialog` de Radix ya instalado; sin dependencias nuevas):
```tsx
"use client";
import { AlertTriangle } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function ConfirmDialog({ open, title, body, confirmLabel = "Confirmar", cancelLabel = "Cancelar",
  destructive, onConfirm, onOpenChange }: {
  open: boolean; title: string; body?: string; confirmLabel?: string; cancelLabel?: string;
  destructive?: boolean; onConfirm: () => void; onOpenChange: (v: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {destructive && <AlertTriangle className="h-4 w-4 text-danger-500" />}
            {title}
          </DialogTitle>
          {body && <DialogDescription>{body}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{cancelLabel}</Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```
- Migrar los 11 `window.confirm(...)` de: `admin/descuentos-section.tsx:91`, `admin/whatsapp/page.tsx:136`, `sync/page.tsx:173,324`, `finance/page.tsx:622`, `mensajes/page.tsx:102`, `automatizaciones/page.tsx:155,180`, `orders/page.tsx:1013`, `pos/page.tsx:460,923`. Cada uno conserva su texto exacto y añade **el nombre del objeto** en el título (p. ej. «¿Marcar el pedido #142 como listo?») y el efecto en el cuerpo («Se avisará al proveedor y se marcará como listo»).
- Migrar los 2 `alert()` de `Sidebar.tsx:527,538` a `toast.error(...)`, y cuando falle el cierre de turno **no** cerrar el diálogo (hoy `alert` aparece encima y el usuario no sabe si el turno se cerró).
- Regla de oro del `ConfirmDialog`: el botón destructivo dice el verbo y el objeto (`Eliminar cliente`, `Cerrar turno`, `Vaciar carrito`), nunca solo «Sí».

#### G.2.2 Urgencia y feedback en las acciones de POS que se hacen cientos de veces

- En `/pos`, el botón **Cobrar** (`pos/page.tsx:1146-1153`) no muestra confirmación al pulsarse desde el panel (se abre el `Dialog` de cobro, que sí es la confirmación). Está bien. Pero los `window.confirm` de `pos/page.tsx:460` («¿Empezar una venta nueva?») y `923` («¿Vaciar carrito?») están dentro de acciones de teclado (`N`, tecla de borrado): sustituirlos por `ConfirmDialog` (no por `alert`).
- Añadir un **indicador de progreso en el cobro**: hoy el botón "Confirmar y cobrar" muestra spinner (`pos/page.tsx:1323-1325`) pero el diálogo el botón no cambia de texto ni se deshabilita el `DialogClose`. Cambio: mientras `checkingOut`, ambos botones deshabilitados y `Cobrando…` en el primario.
- **Tolerancia a fallos en el alta de productos**: `button.tsx` ya tiene `disabled:bg-ink-200 disabled:text-ink-500` — en tema oscuro `ink-200` es `#1f2937` y el texto `ink-500` `#64748b`: casi invisible; se cambia por `disabled:opacity-50` + `cursor-not-allowed`.
- **Activar/desactivar** en listas largas (`/products`, `/customers`, `/suppliers`) hoy no dicen nada tras guardar: añadir `toast.success("Producto actualizado")` / `toast.error("No se pudo guardar: " + message)` que ya se hace en otras partes (305 usos de toast). El criterio: **toda acción que no cambia de pantalla produce un toast en < 300 ms** (o un estado de carga en el propio botón si tarda más).

#### G.2.3 Errores que explican qué hacer

- Regla: `catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo completar") }` — nunca un `catch {}` mudo en una acción iniciada por el usuario. Los `catch {}` tolerables sólo son los de *polling* de fondo (`StockAlertBanner`, `ReminderStack`), y ahí se deja un `console.warn` para diagnóstico.
- Los errores del servidor que llegan como `{ error: string }` se muestran tal cual si son español legible; los que empiezan con `PrismaClient` / `Invalid` / `P20…` se traducen con un mapa corto en `src/lib/errors.ts` (`timeout → "La operación tardó demasiado. Revisa la conexión."`, `unique constraint → "Ya existe un registro con esos datos."`, `network → "No hay conexión con el servidor del POS. ¿Sigue abierto en esta computadora?"`).
- Añadir `aria-live="polite"` al contenedor de errores del formulario de producto (`products/page.tsx:1567`) y de nuevo cliente (`customers/page.tsx`), hoy hay **un solo** `aria-live` en todo el proyecto. Así el lector de pantalla (y quien no mira) se enteran.
- El error de login (`login/page.tsx:48-63`) distingue sólo «Usuario o contraseña incorrectos» y «Error de conexión»; se mantienen (seguridad) pero se añade un enlace «¿Olvidaste tu contraseña?» ya existe; añadir un botón «Reintentar» si el error fue de conexión, en vez de hacer que recargue.

### G.3 Fricción del flujo diario, pantalla por pantalla

Cada punto es independiente y se puede entregar solo. Se anota el archivo/línea de partida verificado hoy.

#### G.3.1 POS (`pos/page.tsx`) — el corazón de la operación

1. **Recordar el carrito al recargar o cerrar la ventana** (`fricción alta`, la peor: un refresco pierde la venta). `src/store/pos-store.ts` es Zustand puro en memoria (`create<PosStore>(...)`) y se vacía al recargar. Cambio: persistir `cart` con `persist` de `zustand/middleware` y clave por usuario (`pos-cart-<userId>`), con `version` y `migrate` trivial; limpiar tras venta confirmada. Riesgo: un carrito de ayer reaparece al día siguiente → se guarda también `savedAt` y, si tiene más de 12 h, la UI ofrece «Recuperar venta sin cobrar» en vez de restaurarla en silencio. `Prisma`/API no cambia. Aceptación: agregar 3 productos, F5 → los 3 siguen; cobrar → desaparecen; al día siguiente, banner con opción de recuperar o descartar.
2. **Foco y atajo consistentes.** Ya existen F2, F3, N, +/-, Supr, Esc (`pos/page.tsx:417-471`). Falta que la **barra de pistas** (`pos/page.tsx:727-735`) reaccione: hoy siempre muestra las 6 pistas constantes, y las pistas de `Supr` y `+/−` sólo aplican con una línea seleccionada. Cambio: atenuar (no ocultar) las pistas inactivas → guía visual real. Y añadir la pista `F5 huella` que el botón (`pos/page.tsx:1041`) ya tiene en su `title` pero la barra no lista.
3. **Búsqueda con "recientes"**. Al vaciar la búsqueda, hoy se muestran los primeros productos por nombre. Cambio (pura UI, sin API): mostrar una fila de chips «Recientes» con los últimos 5 productos añadidos en la sesión (localStorage, `pos-recent-<userId>`). Aceptación: agregar 5 productos distintos y limpiar búsqueda → chips visibles; pulsar un chip lo agrega.
4. **Imágenes en los resultados.** `GET /api/products?view=pos` ya selecciona `imageUpdatedAt` (`api/products/route.ts:170`), pero `/pos` no pinta nada (`grep img` en `pos/page.tsx` sólo encuentra un comentario). Cambio: montar `ProductThumb` (ya existe, `components/ProductImageEditor.tsx:15`) de 32 px a la izquierda de cada resultado. Beneficio: el cajero reconoce el producto de un vistazo en 6 000 referencias.
5. **Cantidad editable con teclado.** `pos/page.tsx:977` muestra la cantidad sólo como `<span>`; el cajero debe pulsar `+`/`−` (bueno), pero para 12 unidades son 12 clics. Cambio: doble clic en la cantidad la convierte en `<input type="number">` en línea, con `Enter` para confirmar y límite `stock` igual que `+` (respetar `product.stock`). Aceptación: doble clic → escribe 12 → Enter → total actualizado y stock respetado.
6. **Feedback al añadir**: hoy el único cambio visual es la fila del carrito. Añadir una micro-animación de la fila recién añadida (`animate-fade-in` ya existe en `globals.css`) y un `toast.success` **solo cuando el producto se agregó por escaneo** (no por clic, para no saturar). El escaneo exacto (`pos/page.tsx:194-205`) hoy agrega sin decir nada; `toast.success(\`${name} añadido\`)` con 1,2 s de duración.
7. **Botón Cobrar deshabilitado**: `pos/page.tsx:1148` `disabled={count === 0}` sí existe — pero no hay explicación. Añadir `title` y una pista animada «Agrega productos para cobrar» cuando el carrito está vacío (el estado vacío ya existe en la lista `pos/page.tsx:938-943`, extenderlo al footer).
8. **Cliente en POS**: la búsqueda de cliente (`pos/page.tsx:1026-1055`) es un `<input>` que sólo busca por nombre. Aceptar también el **teléfono** (search en cliente o ampliar el endpoint `/api/customers?q=` que ya existe) y mostrar «Cliente no encontrado — ¿crear?» con alta rápida mínima (nombre + teléfono) que llama a `POST /api/customers` (ya existe). Es la fricción típica del mostrador (cliente nuevo en cada venta).
9. **Cupón y descuento**: `pos/page.tsx:1083-1091` está bien resuelto; sin cambio funcional.

#### G.3.2 Inventario (`products/page.tsx`)

1. **Seis filtros de precio/costo/stock/minStock siempre visibles** (`products/page.tsx:1229-1257`) ocupan una fila enorme. Cambio: colapsar los rangos avanzados en un botón «Más filtros» con badge del número de filtros activos; los chips de vista (`1135-1139`) y búsqueda (`1159`) se quedan siempre visibles. Muy poca lógica, mucho aire visual.
2. **Filtros activos como chips removibles** (y en la URL, idea 11 ya parcial): hoy `?vista=` se conserva pero los filtros de departamento/proveedor/estado/tipo no. Guardar `dep`, `prov`, `estado`, `tipo`, `precioMin/…` en la URL con `history.replaceState` igual que `vista`, para que un enlace "Stock bajo de Bebidas" funcione. Aceptación: compartir/copiar el enlace en otra pestaña reproduce los mismos filtros.
3. **Tabla densa con cabecera fija**: hoy no hay ningún `sticky` en tablas (`grep sticky` → 0 resultados). Añadir `sticky top-0 z-10 bg-surface` a `<TableHeader>` en las tablas largas (`/products`, `/sales`, `/orders`). Aceptación: al bajar 200 filas, la cabecera de columnas sigue visible.
4. **Acción principal clara**: `/products` tiene "Nuevo producto" pero el botón de *ajustar stock* está escondido en el diálogo de edición (`1730`). Añadir botón secundario «Ajustar stock» en la fila/panel y en la tabla como icono (con `aria-label`), abriendo el diálogo que ya existe.
5. **Imágenes** ya están en la tabla (`ProductThumb`, `1394`). Hacer que el editor de imagen se pueda abrir desde la miniatura (hoy `ProductImageEditor` está en el diálogo `1571`) y añadir `alt` con el nombre del producto (`ProductThumb` hoy usa `alt=""`, correcto para decorativa; en la tabla se pasa `alt={name}`).
6. **Semáforo de stock legible por color + texto**: hoy usa badge con colores; verificar que no dependa sólo del color (añadir `Cero`/`Bajo` como texto en el badge). Regla general de accesibilidad: el color nunca es la única señal.

#### G.3.3 Ventas (`sales/page.tsx`)

- El encabezado está en inglés: `<h2>Sales History</h2>` (`sales/page.tsx:421`), igual que `Departments` (`departments/page.tsx:157`), `Users` (`users/page.tsx:215`), `Payment Methods` (`payment-methods/page.tsx:171`). Toda la app es español → **unificar a español** («Historial de ventas», «Departamentos», «Usuarios», «Métodos de pago»). Es la fricción semántica más obvia para un usuario hispanohablante.
- Estado vacío con acción: hoy reportes/ventas muestran «No hay reportes de turno en este período» (`reports/page.tsx:389`) sin ofrecer cambiar el rango. Añadir un botón «Ver últimos 30 días» que ajusta el filtro.
- El límite de filas y paginación de ventas: verificar que hay «Cargar más» o paginación real; si no, añadir el mismo patrón que inventario («Mostrando X de Y»).

#### G.3.4 Clientes (`customers/page.tsx`)

- El alta y la edición usan `<Label>Telefono</Label>` y `<Label>Email</Label>` sin acento (`customers/page.tsx:389-391,410`): corregir a «Teléfono»; normalizar también «Nombre completo»/«Notas».
- El formulario tiene `className="border-line-strong bg-line text-fg"`: **`bg-line` como fondo de input** es un color de línea, no de superficie — en claro se ve gris y en oscuro casi igual al fondo; cambiar a `bg-surface` (como `input.tsx` ya hace con `bg-canvas`). Revisar todos los `<Input className="…bg-line…">` del proyecto (`grep -rn 'bg-line' src/app --include=*.tsx`).
- La tabla de clientes tiene botones-ícono sin `aria-label` (lápiz, basura, wishlist `365-373`): añadir `aria-label` («Editar cliente», «Eliminar cliente», «Lista de productos que pide») — hoy hay 43 botones `size="icon"` en el proyecto y sólo 24 `aria-label` en total.
- Búsqueda: `placeholder="Buscar por nombre, telefono o email..."` → «nombre, teléfono o correo».
- Ficha del cliente: mostrar el **nivel/tier** con badge de color y progreso al siguiente nivel (usa `/api/loyalty/tiers` que ya existe) — convierte datos fríos en algo agradable y útil para el cajero («le faltan $120 para Plata»).

#### G.3.5 Pedidos (`orders/page.tsx`, 2 614 líneas)

- Es la ventana con más fricción estructural: un solo archivo gigante con el alta, la recepción y el detalle. Sin refactor de lógica, **separar visualmente** en pestañas o secciones: «Por recibir», «En espera», «Historial». Hoy hay `Pendientes de recibir` (`orders/page.tsx:1566`) y «No hay pedidos creados» (`1964`) dispersos. Una barra de pestañas arriba (usar `Tabs` de shadcn ya instalado) con contador en cada una.
- El diálogo «Nuevo Pedido» termina con «Guardar en espera» (cambio D.3); añadir arriba un resumen fijo «N productos · $X estimado» para que el usuario vea el efecto antes de guardar.
- El alta de pedido carga `pendingItems` con `catch {}` (`orders/page.tsx:490-514`): si falla, el panel queda mudo. Añadir un estado de error con «Reintentar».

#### G.3.6 Administración (`admin/page.tsx`)

- Hoy es una pila de `CollapsibleSection`. Añadir un **índice lateral o barra de anclas** (secciones: Agente IA, Niveles, Descuentos, Ventanas del cajero, Respaldos, Importar, Reportes por correo, Sincronización) con scroll suave y sección activa resaltada — evita que el admin tenga que abrir secciones a ciegas. Reutiliza `CollapsibleSection` sin cambiar su API.
- Cada `CollapsibleSection` debería mostrar un **resumen en una línea** cuando está cerrada (p. ej. «Agente IA — configurado, modelo X» / «Desactivado»; «Respaldos — cada 24 h, conservar siempre»). Hoy cerrada sólo se ve el título. Es la mejora de "escaneabilidad" más rentable.
- Los formularios de configuración (`ia-config-section`, `niveles-section`, `descuentos-section`, `cashier-windows-section`) ya suelen tener botón Guardar con estado; unificar el patrón: botón al pie + «Cambios sin guardar» badge (ya existe en la tarjeta de inicio de caja: `MAPA` §1.12b) — aplicar el mismo badge a todas las secciones.

#### G.3.7 Pantallas de entrada (`login`, `setup`, `forgot/reset-password`)

- `login/page.tsx:167` usa `bg-gradient-to-b from-brand to-brand-strong` con `text-white` y un halo `rgba(16,185,129,0.8)`: en tema oscuro el verde `#10b981` clarea. Cambiar a `bg-brand-strong hover:bg-brand text-white` (sólido, como `button.tsx default`) o definir `--color-brand-on: #ffffff` en ambos temas con contraste comprobado. Aceptación: contraste del texto del botón ≥ 4.5:1 en claro y oscuro.
- Los inputs de login usan `className="h-10 bg-canvas pl-9"`; `input.tsx` ya fuerza `h-11` por defecto — se sobrescribe a `h-10` (36–40 px), por debajo del mínimo táctil en `pointer: coarse` que propone G.1.5. Dejar `h-11` o aceptar `h-10` pero con `min-h-[40px]` en coarse.
- `setup/page.tsx` (458 líneas) es un wizard: añadir **progreso visible** (paso 2 de 5 con barra) y botón «Atrás» en todos los pasos; hoy el usuario no sabe cuántos pasos faltan. Verificar que funciona sin teclado y con `aria-current="step"`.
- `forgot-password` / `reset-password`: mismos estilos que login (h1 `text-[22px]`); aplicar la escala de G.1.1.

#### G.3.8 Sidebar y Header

- `Sidebar.tsx` tiene **10 enlaces en `navLinks` + 9 en `adminLinks` + 2 en `extraLinks`** = 21 filas en una sola columna. Para el cajero se filtran por `cashierVisibleHrefs`; para ADMIN es una lista larguísima sin agrupación visual. Cambio: títulos de grupo (`PLAN APLICADO` ya hay de "Administración") con 2-3 subtítulos y **búsqueda rápida** en la parte superior del sidebar que filtra los enlaces (local, sin API), y marca de enlace activo más clara (hoy `isActive` existe pero el estado se ve tenue).
- `Header.tsx` muestra el `businessName` como `h1` en TODAS las páginas (`pageTitle = business.businessName || title`), de modo que el `<h1>` nunca dice en qué ventana estás: `title="POS System"` se pasa fijo desde `layout.tsx` (prop `title` de `<Header>`).. Cambio: el Header recibe el título de la ventana (derivado del `pathname` con un mapa en `shortcuts.ts` o `navLinks`) y muestra el nombre del negocio como texto secundario. Beneficio: orientación inmediata y título de pestaña significativo.
- Ruta activa en el sidebar: `Sidebar.tsx` `isActive` (línea 175) — comprobar que la barra marcada usa el color de marca y no sólo `bg-ink-*`; unificar con `aria-current="page"`.

#### G.3.9 Estados vacíos y de carga (guía única)

Hoy hay al menos 4 variantes de carga (`Cargando…`, `Cargando...`, `Cargando reglas…`, skeletons) y 15+ estados vacíos con redacciones distintas. Crear `src/components/ui/empty-state.tsx` y `loading-state.tsx`:

```tsx
export function EmptyState({ icon: Icon, title, hint, action }: /* … */) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <Icon className="h-10 w-10 text-line-strong" />
      <p className="text-body font-medium text-fg">{title}</p>
      {hint && <p className="max-w-sm text-small text-fg-subtle">{hint}</p>}
      {action}
    </div>
  );
}
```
Regla: **todo estado vacío explica qué hacer o por qué está vacío** («No hay clientes todavía — agrega el primero con + Nuevo cliente»), y toda carga de más de 400 ms muestra skeleton (no texto). Los skeletons ya existen (`Skeleton`), usarlos en `/products`, `/sales`, `/orders`.

### G.4 Accesibilidad y teclado (lo que quita fricción a quien no usa el ratón)

- `src/lib/shortcuts.ts` ya es la tabla única y la hoja `?` se alimenta de ella; **añadir** los atajos que existen en el POS pero no en la tabla (`F3` cobrar, `N` nueva venta, `Supr`, `+/-`, `F5` huella) para que la hoja `?` sea completa: hoy `SHORTCUTS` sólo lista `F2` del POS (`shortcuts.ts:16-29`).
- Añadir `F8` no hace falta si no hay API de cierre aún (el doc de mejoras 13 lo dejó pendiente); no inventar.
- Todo botón con sólo icono lleva `aria-label` (meta: `grep -c 'size="icon"'` == `grep -c 'aria-label'` en esos usos). Añadir en `Sidebar` `title` con el atajo de navegación («POS · G P»).
- En diálogos (`ui/dialog.tsx`, Radix) verificar que el foco inicial vaya al primer campo, `Esc` cierre y el foco vuelva al botón que abrió; Radix lo hace, pero los diálogos de `/pos` (checkout, ticket) y `/products` deben probarse con `Tab` para que no se escape.
- `role="status"`/`aria-live` en: contador de resultados (`pos/page.tsx:814` «Mostrando X de Y»), resumen de envío de campañas, y toasts (react-hot-toast ya los anuncia con `aria-live="polite"` por defecto; verificar `aria-live` no suprimido).
- Las «insignias» de estado (`Badge`) deben tener texto, no sólo color.

### G.5 Rendimiento percibido y arranque

- `(dashboard)/layout.tsx:45-56` muestra un `Skeleton` centrado mientras `status === 'loading'`; pero la carga de `useWindowAccess` deja la app sin renderizar contenido hasta que llega la lista (`if (windowsLoading) return;`). En el HDD del cliente eso puede sentirse lento: mostrar el esqueleto del shell (sidebar + header + contenido skeleton) en vez de la pantalla vacía; y cachear la lista de ventanas en `localStorage` con TTL corto para pintar al instante y revalidar.
- `Skeleton` usa `animate-pulse` (Tailwind): añadir `prefers-reduced-motion` (G.1.3).
- Las páginas hacen `fetch` en `useEffect` con spinner de texto (`Cargando…`); con `React Query` ya instalado (`@tanstack/react-query` en dependencies, `QueryProvider.tsx`) conviene usarlo para caché y `isLoading`/`isError` uniformes en las páginas que hoy usan `fetch` crudo. No es obligatorio en este bloque; sí lo es que ninguna página quede **en blanco sin mensaje** ante un error (verificar `statsError` ya bien resuelto en `dashboard/page.tsx:241-249` como patrón a copiar).
- `pos/page.tsx` carga 50 productos por página; al buscar, `params.set('page','1')` — correcto. Añadir `debounce` de 150–200 ms al campo de búsqueda si no lo tiene (verificar; hoy se dispara por `useEffect` que probablemente debounce — confirmar en G.5.1).

### G.6 Fases, dependencias y riesgos

| Fase | Contenido | Archivos principales | Depende de |
|---|---|---|---|
| G1 · Tokens y primitivos | escala tipográfica, `tabular-nums`, foco, reduced-motion, `ConfirmDialog`, `EmptyState`, arreglo `disabled:` | `globals.css`, `ui/button.tsx`, `ui/input.tsx`, nuevos `ui/confirm-dialog.tsx`, `ui/empty-state.tsx` | — |
| G2 · Migración de fricción mecánica | 11 `confirm`→`ConfirmDialog`, 2 `alert`→toast, `catch{}` mudos, encabezados en inglés, acentos, `aria-label` | 9 páginas listadas en G.2 | G1 |
| G3 · POS | carrito persistente, cantidad editable, thumbnails, recientes, feedback de escaneo, cliente por teléfono | `store/pos-store.ts`, `pos/page.tsx` | G1 |
| G4 · Inventario y tablas | filtros colapsables + URL, cabecera sticky, acción ajustar stock, chips activos | `products/page.tsx`, `sales/page.tsx` | G1 |
| G5 · Navegación y shell | Header con título de ventana, sidebar agrupado + búsqueda, hoja `?` completa | `Header.tsx`, `Sidebar.tsx`, `shortcuts.ts` | G1 |
| G6 · Entrada y onboarding | login contraste, wizard de setup con progreso, estados de carga/error uniformes | `login/page.tsx`, `setup/page.tsx` | G1 |

Riesgos:
- **R1 · `text-[…]` masivo**: el reemplazo mecánico puede cambiar jerarquía visual donde dos textos usaban 13/14 px a propósito. Mitigación: mapa de sustitución en G.1.1 y revisión con capturas antes/después (patrón ya usado en §F.1 con `chrome-headless-shell` + CDP).
- **R2 · Carrito persistente**: un carrito viejo puede inducir a una venta equivocada. Mitigación: `savedAt` + oferta explícita si > 12 h; nunca auto-restaurar sin confirmación; limpiar en logout (suscribirse a `signOut`/sesión).
- **R3 · `ConfirmDialog` y atajos del POS**: al abrirse un diálogo, `N`/`Supr`/`+`/`-` deben ignorarse (hoy `pos/page.tsx:417-471` ya comprueba `!checkoutOpen && !receiptOpen`; ampliar a `confirmOpen`). Regla: cualquier diálogo abierto bloquea los atajos de una tecla.
- **R4 · Contraste en oscuro**: cambiar tokens de botón/errores puede alterar el look del tema oscuro que los clientes usan. Mitigación: capturas en claro y oscuro (`html.dark`) de las 6 pantallas clave antes de cerrar la fase.
- **R5 · No romper sincronía ni permisos**: este bloque no toca API, BD, `sync-engine`, `backup.ts` ni `window-access.ts`. Si un cambio visual requiere un campo nuevo (p. ej. `savedAt` en el carrito), vive en `localStorage` y no viaja.

### G.7 Aceptación (medible)

1. `grep -rc 'text-\[[0-9]*px\]' src --include=*.tsx` → 0 en páginas de dashboard (permitido en el ticket impreso si lleva su propio CSS).
2. `grep -rc 'window.confirm(' src --include=*.tsx` → 0; `grep -rc 'alert(' src/components/layout/Sidebar.tsx` → 0.
3. Encabezados en inglés: 0 (`Sales History`, `Users`, `Departments`, `Payment Methods` pasan a español).
4. `aria-label` en todos los botones `size="icon"` de `Sidebar`, `pos`, `products`, `customers`.
5. POS: F5 con carrito de 3 líneas conserva las 3; `Supr` con diálogo abierto NO borra; doble clic en cantidad acepta 12; búsqueda vacía muestra Recientes; producto con imagen se ve en resultados; `toast` al escanear.
6. `prefers-reduced-motion` aplicado (animaciones desactivadas en el SO) y sin scroll horizontal en el importe del carrito al cambiar cantidades (`tabular-nums`).
7. Contraste: texto del botón primario ≥ 4.5:1 en claro y oscuro; error de login legible en ambos.
8. `npx tsc --noEmit` limpio; `npx vitest run` sigue verde (180+ pruebas); `npm run build` correcto; nada de `prisma db push` ni migraciones (este bloque no cambia BD).
9. Capturas antes/después de `/pos`, `/products`, `/admin`, `/login` en claro y oscuro, anotadas en la bitácora §12 de `docs/MAPA-MODULOS.md` (regla permanente del proyecto).

### G.8 Nota de alcance

G es 100 % presentación e interacción. **Ninguna** de sus fases cambia: cálculo de precios/impuestos, stock, FEFO, pedidos, respaldo, sync, roles ni `cashierWindows`. Si en algún punto un cambio visual exige tocar lógica, se saca a su propio bloque con su prueba y no viaja escondido en G.

### G.9 Resultados de verificación (22 dic 2026, v0.9.62)

Pruebas ejecutadas contra el build standalone con una copia de la BD (`/tmp/qa-pos.db`) restaurada con el respaldo real del cliente (`backup-2026-12-22T17-09-10.json`, 29 MB): 11 usuarios, 7 078 productos, 3 071 ventas, 4 952 líneas de venta, 3 304 movimientos de caja, 13 440 registros de auditoría, 2 392 lotes. Login de prueba `qa_plan` (ADMIN) insertado tras el restore; apertura de caja registrada en el flujo real.

- `grep -rho 'text-\[[0-9]*px\]' src --include=*.tsx | wc -l` → **0** (51 archivos migrados a `text-caption`/`text-small`/`text-body`/`text-title`/`text-h1`).
- `grep -rn 'window.confirm' src --include=*.tsx` → solo un comentario en `confirm-dialog.tsx` (0 llamadas); `alert(` en `Sidebar.tsx` → 0.
- Encabezados en inglés → 0 (`Historial de ventas`, `Departamentos`, `Usuarios`, `Métodos de pago`).
- Botones `size="icon"` sin `aria-label` en Sidebar/POS/Productos/Clientes → 0 (revisión con tokenizador de etiquetas).
- `prefers-reduced-motion` presente en `globals.css`; `tabular-nums` global en `body`; foco visible global; `pointer: coarse` con `min-height: 40px`.
- `npx tsc --noEmit` limpio; `npx vitest run` → 26 archivos, 180 pruebas en verde; `npm run build` correcto.
- **E2E headless (chrome-headless-shell + CDP, 1440×900, claro y oscuro)**: 0 errores de consola; `h1` de ventana correcto en `/pos`, `/products`, `/customers`, `/sales`, `/orders`, `/admin`, `/reports`; login → dashboard OK; apertura de caja registrada; POS: 2 productos añadidos por búsqueda, `pos-cart-18` guardado, **F5 conserva las 2 líneas**; `N` con carrito abre `ConfirmDialog` «¿Empezar una venta nueva?» (Cancelar no vacía); globo del asistente abre; «Más filtros» despliega el panel de rangos; ancla de Administración navega a `#sec-ia`; `/admin/ia` termina en `/admin`.
- **Capturas**: `docs/images/qa-g-2026-12-22/` — `01-login`, `02-dashboard`, `10-*/11-*` (claro/oscuro de pos, products, customers, sales, orders, admin, reports), `20-pos-search`, `21-pos-cart`, `22-pos-after-reload`, `23-pos-assistant`, `24-confirm-dialog`, `30-products-filters`, `31-admin-index`, `40-customers`.
- **Pendiente fuera de este entorno**: misma prueba del instalador `.exe` en Windows (no cambia el código de G) y publicar el release (solo tras esa prueba).
