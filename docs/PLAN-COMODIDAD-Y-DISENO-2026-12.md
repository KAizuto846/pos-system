# POS System — Plan de comodidad del usuario y diseño de la interfaz

> **Documento de plan (sin implementación).** Base verificada: v0.9.62, commit `fba461c`, 22 de diciembre de 2026.
> Complementa al plan `docs/PLAN-MEJORAS-DICIEMBRE-2026.md` (bloques A–D y G ya aplicados). Este plan ataca la **siguiente capa**: que el sistema se sienta cómodo para quien pasa 8 horas de pie en un mostrador y que deje de verse como una plantilla genérica.
> Método: auditoría de la interfaz real (código + capturas de `docs/images/verificacion-final-2026-12-22/`) con la skill **unslop** (Damir Sokolovsky, CC BY 4.0) para el diseño, y una capa de inspiración en otras aplicaciones y en procesos ajenos al software (manufactura, aviación, cocina, hospitalidad).
> Regla: **este plan no cambia reglas de negocio** (precios, stock, caja, permisos, sync, respaldo). Todo lo que toque lógica se marca explícitamente como fase aparte.

---

## 0. Resumen ejecutivo

El sistema ya es funcional y está limpio de los peores signos de “IA”: no hay `text-[13px]`, no hay `window.confirm`, los estados vacíos y los atajos existen, el carrito sobrevive F5 y las pruebas están en verde. Lo que queda son **tres problemas concretos**:

1. **Fricción de mostrador**: el POS obliga a usar el ratón para elegir resultados de búsqueda, tiene dos capas flotantes que se encima al contenido (buscador y barra de pistas), el foco visual está en el buscador y no en el total, y el cobro no deja sacar la mano del teclado de principio a fin.
2. **Rastros de plantilla**: dos tarjetas con gradiente verde, siete sombras con halo verde, 14 sombras ad-hoc distintas, 57 líneas con emoji como iconos en 6 archivos, 49 usos de mayúsculas con tracking, 59 `font-bold` + 133 `font-semibold` y copy en inglés sobreviviente en los diálogos CRUD de Usuarios, Departamentos, Métodos de pago y Ventas.
3. **Procesos con pasos mudos**: cierre de turno sin lista de verificación, avisos de stock/caducidad/entrega apilados como banners independientes, paleta de comandos que solo navega (no ejecuta), sin “deshacer” en acciones reversibles, sin checklist de primeros pasos en una instalación nueva y consola de Administración con secciones plegadas que no dicen su estado.

La propuesta se entrega en **5 fases** (H1 limpieza visual/global, H2 POS de mostrador, H3 tablas y listas, H4 caja/avisos/primeros pasos, H5 paleta de acciones y búsqueda global) y **9 pasadas de unslop** en orden fijo.

### Decisiones que requiere Riz antes de implementar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D1 | Dirección visual | A) Mostrador de farmacia con papel térmico y neutros cálidos · B) Mantener el gris frío actual | **A** (es la propuesta de §4) |
| D2 | Tipografía | A) Empaquetar `Instrument Sans` + `Geist Mono` (aprox. 120 KB, requiere archivo local o `next/font` en build) · B) Seguir con `system-ui` | **A** con fallback a `system-ui` |
| D3 | Alcance de “deshacer” | A) Solo acciones locales y reversibles · B) También acciones con efecto externo | **A**; lo irreversible conserva `ConfirmDialog` |
| D4 | Venta en espera (“park sale”) | A) Solo UI/localStorage por usuario · B) Fuera de alcance por ahora | **A** |
| D5 | Prioridad si se hace por partes | 1) H1+H2 · 2) H3 · 3) H4 · 4) H5 | **H1 → H2 → H3 → H4 → H5** |

> **D1–D5 aprobadas por Riz el 2026-12-23.** Identidad renombrada a **Helios** con arte 1-bit dithering.

---

## 1. Diagnóstico verificado (estado actual)

### 1.1 Lo que ya está bien y no se toca

- Escala tipográfica de 5 pasos en `globals.css` (`--text-caption`…`--text-h1`), `tabular-nums` global en `body`, foco visible global, `prefers-reduced-motion` y objetivos táctiles de 40 px en `pointer: coarse` (bloque G1).
- `ConfirmDialog`, `EmptyState`, `LoadingState`, `friendlyError`; 11 `window.confirm` migrados; 180 pruebas en 26 archivos; `tsc` y `next build` limpios; 43 botones de icono con `aria-label`.
- Paleta de comandos (`Ctrl+K`), navegación `G` + letra, hoja `?`, 7 atajos del POS (F2, F3, F5, N, Supr, +/−, Esc), carrito persistente por usuario con TTL de 12 h, filtros en URL, cabecera de tabla sticky, índice de anclas en Administración, wizard de `setup` con progreso.
- Búsqueda de producto con miniaturas de 32 px, chips de recientes, cantidad editable con doble clic, cliente por nombre o teléfono con alta rápida, cobro con montos rápidos (`Exacto`, billetes) y cambio calculado.

### 1.2 Auditoría unslop — señales encontradas

Cada línea es un hallazgo real con su ubicación verificada en código.

| Grupo | Señal | Dónde vive | Arreglo (pasada) |
|---|---|---|---|
| Superficie | 2 tarjetas con gradiente `from-brand-strong to-ok-600` | `src/app/(dashboard)/page.tsx:283` (hero “Ingresos de hoy”), `src/app/(dashboard)/finance/page.tsx:684` | Superficie neutra + cifra en acento (Color) |
| Superficie | 7 sombras con halo verde (`rgba(5,150,105,0.4/.45)`, `rgba(16,185,129,0.8)`) | dashboard, login, POS, admin | Sombra neutra única; profundidad por escalón de superficie (Color/Detalles) |
| Superficie | 14 valores distintos de `shadow-[...]` ad hoc | `page.tsx`, `ui/dialog.tsx`, `ui/button.tsx`, `login/page.tsx`, `pos/page.tsx`… | Dos tokens: `shadow-card`, `shadow-float` (Color) |
| Superficie | 3 `backdrop-blur` (isla de búsqueda del POS, aviso de actualización, overlay de diálogo) | `pos/page.tsx:843`, `UpdateNotification.tsx:107`, `ui/dialog.tsx:23` | Overlay de diálogo puede quedar; quitar blur de la isla y del aviso (Color) |
| Color | Textos ámbar de impuestos sobre blanco (`text-warn-400`/`500` en el resumen) | `pos/page.tsx` resumen de totales | `warn-700` en claro / `warn-300` en oscuro (Color) |
| Color | Iconos de acción con 4 colores en la misma fila (warn, info, danger, muted) | `products/page.tsx:1509-1533`, filas de Ventas/Pedidos | Un solo color de rol; color semántico solo en estado (Iconos) |
| Iconos | 57 líneas con emoji como icono, etiqueta o toast; 6 archivos | `finance/page.tsx` (38), `pos/page.tsx` (6), `importar/page.tsx` (6), `orders/page.tsx` (5), `admin/whatsapp/page.tsx` (1), `admin/email-report-section.tsx` (1) | Sustituir por `lucide-react` 16/18 px, trazo 1.5 (Iconos) |
| Tipografía | 59 `font-bold` + 3 `font-extrabold` + 133 `font-semibold` | global; p. ej. `pos/page.tsx:1405,1514` (`font-extrabold` en totales), `Sidebar.tsx:474` | Máximo 600 y solo en énfasis puntual; jerarquía por tamaño/color (Tipografía) |
| Tipografía | 49 usos de `uppercase` con `tracking-*` en etiquetas y cabeceras | `reports` (17), `audit` (8), `orders` (6), `Sidebar` (3), `pos` (3), `finance` (3), `importar` (2), `table.tsx`, `select.tsx`, `Header.tsx`, `forgot-password` | Sentence case; sin tracking en texto chico (Tipografía) |
| Copy | `h1` duplicado: el Header dice “Dashboard” y la página pone otro `h1` de saludo | `Header.tsx:44` + `(dashboard)/page.tsx:253` | Un solo `h1` (el de la ventana); el contenido usa subtítulo de periodo (Copy) |
| Copy | Saludo y fecha mal capitalizada: “Buenas noches, …” y “Martes, 22 De Diciembre De 2026” | `page.tsx:231-235,254-255` (`capitalize` en la fecha) | Título de contexto “Hoy” + fecha “martes, 22 de diciembre” sin `capitalize` (Copy) |
| Copy | Métrica duplicada: chip “Venta de hoy” y tarjeta “Ingresos de hoy” | `page.tsx:258-295` | Quitar el chip; una sola cifra protagonista (Copy/Layout) |
| Copy | Formato de dinero inconsistente: `$1432.42` (toFixed) vs `$1,432.42` (Intl) | `page.tsx:264,291` vs `src/lib/utils.ts:8` (`formatCurrency`) | Usar `formatCurrency` en todos lados (Copy) |
| Copy | Inglés sobreviviente en diálogos y filtros | `users/page.tsx` (Create/Edit/Delete User, Cancel), `departments/page.tsx` (Edit/Delete Department, Cancel), `payment-methods/page.tsx` (Create/Edit/Delete Payment Method, Cancel, Yes/No), `sales/page.tsx:422-456,686` (View all completed sales, Start Date, End Date, Filter, Close, “Sale #”) | Traducir todo; barrido con grep en verificación (Copy) |
| Copy | Textos de carga distintos: `Cargando…`, `Cargando...`, `Cargando reglas…` | `importar/page.tsx:616` vs resto | Un solo `LoadingState` con texto uniforme (Detalles) |
| Componentes | 57 `rounded-full`; píldoras para contadores, hints y badges | global, p. ej. chip de ventas del hero y hint de teclado de la isla | Radios por tamaño; contadores como texto mono discreto; keycaps reales (Detalles) |
| Componentes | `transition-all` en botón/tabs y `hover:scale` en avatar/asistente | `ui/button.tsx:9`, `ui/tabs.tsx:32`, `progress.tsx:21`, `setup/page.tsx:160`, `settings/page.tsx:532`, `AgentBubble.tsx:156` | Transiciones nombradas; `scale` solo en press (Movimiento) |
| Movimiento | Barra de progreso anima `width` | `progress.tsx:21` (y `setup/page.tsx:160`) | Animar `transform: scaleX` (Movimiento) |
| Layout | POS con dos capas absolutas sobre el contenido: isla de búsqueda (`top-3`, `shadow-2xl shadow-black/50`) y barra de pistas (`bottom-1`) | `pos/page.tsx:824-838`, `843` | Buscador en flujo normal; pistas en pie del panel, no sobre el contenido (Layout/Espaciado) |
| Layout | Burbuja del asistente `fixed bottom-4` se encima a la tabla en listas y al hint en POS | `AgentBubble.tsx:156` | Reservar margen inferior o integrarla a la barra/encabezado (Layout) |
| Layout | Widget de filtros del inventario (2 tarjetas informativas de texto) empuja la tabla | `products/page.tsx` (~1090-1130) | Mover a ayuda contextual colapsable (Layout) |
| Layout | Filtros de Ventas desalineados (botón más alto que los inputs) y fechas en dos líneas en la tabla | `sales/page.tsx:425-456` | Alinear a 40 px y formato de fecha de una línea (Layout/Espaciado) |
| Accesibilidad | Etiquetas de impuestos en ámbar sobre blanco (contraste < 4.5:1) y pistas del POS muy tenues | `pos/page.tsx` resumen | Tokens semánticos con contraste AA en claro y oscuro (Color) |
| Accesibilidad | Fechas y montos con `tabular-nums` ausente en los totales del hero (usan `font-bold tracking-tight`) | `page.tsx:290` | Cifras con `tabular-nums` y formato único (Tipografía) |

### 1.3 Fricción de uso (más allá de lo visual)

| # | Fricción verificada | Evidencia | Mejora propuesta |
|---|---|---|---|
| F1 | La búsqueda del POS no se maneja con flechas ni Enter cuando hay varios resultados | `pos/page.tsx:490-560`: solo `Enter` cuando hay 1 resultado | `↑/↓` para mover selección, `Enter` para agregar, selección visible; F2 sigue enfocando |
| F2 | El cobro no se completa solo con teclado | `pos/page.tsx`: F3 abre el diálogo, pero el foco no va a “Efectivo recibido”; los botones de monto no tienen acceso por teclado documentado | Foco inicial en el monto al abrir con F3; `Enter` confirma; `Esc` cancela; pista en la barra |
| F3 | La paleta `Ctrl+K` solo navega, no ejecuta acciones | `GlobalShortcuts.tsx`: `commands` se arma solo con `NAV_PAGES` | Añadir acciones seguras: “Nueva venta”, “Cobrar”, “Abrir caja”, “Nuevo producto”, “Nuevo cliente”, “Ir a…” |
| F4 | “Vaciar carrito”, “Empezar venta nueva” y otras acciones reversibles pasan por un modal | `pos/page.tsx:539-560` | Modal solo para lo irreversible; lo local reversible con toast “Deshacer” (8 s) |
| F5 | Avisos de stock, caducidad y entrega son banners independientes | `StockAlertBanner`, `ReminderStack`, `DeliveryNoticeBanner` | Bandeja única de “Avisos” con contador, agrupada y accionable (atender/posponer) |
| F6 | Cierre de turno es un formulario plano, sin verificación ni diferencia en vivo | `Sidebar.tsx:470-575` | Lista de verificación de 3 pasos (contar → diferencia → confirmar/enviar) al estilo aviación |
| F7 | Administración: secciones plegadas sin resumen; el índice no se queda visible al bajar | `admin/page.tsx:36-75` (`CollapsibleSection` sin resumen) | Resumen en una línea al cerrar (“Agente IA · configurado · modelo X”) y anclas con sección activa |
| F8 | Instalación nueva sin guía de primeros pasos | no existe onboarding | Tarjeta “Primeros pasos” descartable en el dashboard (caja, producto, primera venta, respaldo) |
| F9 | Formularios largos sin resguardo de cambios | alta de producto, campaña, regla de impuesto | Autoguardado de borrador en `localStorage` + aviso “Cambios sin guardar” |
| F10 | Cargando: mezcla de texto y skeletons; 24 páginas con `fetch` en `useEffect` | grep `Cargando`, `useEffect` | `LoadingState`/`Skeleton` uniformes y caché con React Query en las listas principales |
| F11 | Tablas densas sin navegación por teclado entre filas | `products`, `sales`, `orders` | `↑/↓` para recorrer, `Enter` para abrir el detalle, `Esc` para cerrar; fila enfocada visible |
| F12 | Ventas: sin rangos rápidos de fecha; hoy solo dos calendarios | `sales/page.tsx:425-456` | Chips “Hoy · Ayer · 7 días · 30 días” (como Stripe/Shopify) |
| F13 | El conteo de “Stock bajo” muestra 4 995 sin jerarquía visual | `03-dashboard.png` | Lista ordenada con barra fina y tope visible (top 10 + “Ver todos”); menos rojo/ámbar a la vez |
| F14 | Cierre de caja: no se muestra el efectivo esperado vs entregado en grande | `Sidebar.tsx:403-430` | Resumen de corte tipo ticket con “Esperado / Contado / Diferencia” en una línea grande |

---

## 2. Inspiración: otras aplicaciones y otros procesos

### 2.1 De otras aplicaciones

| Aplicación | Qué tomamos | Qué NO tomamos |
|---|---|---|
| **Square POS / Toast** | Cobro en 3 gestos: carrito → monto recibido (billetes + Exacto) → cambio visible en grande; botones táctiles ≥ 44 px | Sus pantallas de marketing ni sus tarjetas de propina (no aplica) |
| **Loyverse / Shopify POS** | Productos favoritos y “más vendidos” como mosaico de acceso rápido; venta en espera (park sale) para atender a otra persona y retomar | Su onboarding comercial ni sus planes de pago |
| **Linear** | Paleta de comandos, atajos consistentes (`G` + letra), jerarquía sobria, movimiento 120–180 ms, estados vacíos útiles | Su densidad extrema de shortcuts sin pista visual |
| **Superhuman** | Todo con teclado; la confirmación se reemplaza por “deshacer” cuando es reversible; feedback inmediato | Su estética “velocidad” con badges |
| **Gmail / Notion** | Toast con acción “Deshacer” (8 s), autoguardado de borradores, edición en línea sin abrir modal | Su exceso de menús de tres puntos |
| **Raycast** | La paleta no solo navega: ejecuta verbos (“Cobrar”, “Nuevo producto”, “Abrir caja”) con su atajo visible | Extensiones ni plugins |
| **Stripe Dashboard** | Un solo `h1` por pantalla, una jerarquía clara, cifras con formato único, filtros con rangos rápidos, estados vacíos que enseñan | Su tipografía festoneada y grid de tarjetas iguales |
| **Apple HIG / Things 3** | Foco en “Hoy”; espaciado en múltiplos de 4; tres roles de texto; controles de 44 px en táctil | Sus transparencias y blur decorativo |
| **WhatsApp Business** | Bandeja de avisos agrupada por tipo con contador y acción | Sus burbujas de chat dentro del POS |

### 2.2 De otros procesos (fuera del software)

| Proceso | Principio | Aplicación concreta al POS |
|---|---|---|
| **5S japonés** (seiri, seiton, seiso, seiketsu, shitsuke) | Quitar lo que no se usa; cada cosa en su lugar; estándar visible | Un solo `h1`, una acción primaria por pantalla; sidebar de 36 px por fila con grupos claros; glosario de 5 pasos tipográficos y 2 sombras; revisión de regresión en cada fase |
| **Poka-yoke** (a prueba de errores) | El error se vuelve imposible, no se avisa después | Monto de cobro bloquea “Cobrar” hasta que hay cambio suficiente; el botón confirma su estado; no se puede cerrar un corte con diferencia sin escribir motivo |
| **Poka-yoke en inventario** | Evitar el descuadre con gestos | “Ajustar stock” con motivo y vista previa del stock resultante antes de guardar |
| **Checklist de aviación** (Gawande) | Listas breves, secuenciales, con confirmación explícita | Cierre de turno en 3 pasos: contar efectivo → ver diferencia en vivo → confirmar y enviar correo; apertura de caja con “mismo monto que ayer” |
| **Kanban / límite de WIP** | No abrir más de una tarea a la vez | En el POS, un solo flujo activo: la venta; los diálogos se cierran de a uno y los avisos no interrumpen |
| **Andon** (línea de producción) | La alerta baja con un botón para resolver | Banner de stock bajo con acción directa “Pedir a proveedor” / “Ajustar stock”, no solo un número |
| **Inbox zero** | Cada aviso se resuelve, se pospone o se archiva | Bandeja “Avisos” con `Atender`, `Posponer`, `Descartar`; contador en el header |
| **Mise en place** (cocina) | Todo listo antes del servicio | Recientes y favoritos prellenados al abrir el POS; apertura de caja en un paso; última configuración de pago recordada por usuario |
| **Kaizen** | Medir y mejorar de a poco | Registrar tiempo de venta y número de toques con eventos de auditoría; revisar cada fase con capturas antes/después |
| **Diseño para fatiga** (ergonomía de oficina) | Menos movimientos repetidos y menos lectura forzada | Total y cambio en 32–40 px, contraste AA, teclado para todo el ciclo de venta, tema oscuro/automático, sin centelleos |

---

## 3. Dirección de diseño (unslop)

Derivada del producto y de su mundo, no de una tendencia. **Confirmar con Riz (D1) antes de editar.**

- **Producto.** Punto de venta para farmacias y comercios de mostrador en México: vende rápido, cobra bien y cuadra la caja aunque no haya internet.
- **Carácter.** Preciso, tranquilo, un poco cálido. No es “moderno”, “limpio” ni “premium”: es el mostrador de una farmacia donde la gente confía.
- **Mundo.** Mostrador de farmacia de barrio: el papel térmico del ticket, la etiqueta impresa, las cajas de medicamento en fila, la luz blanca de la tienda y el verde de la marca. El neutro se tiñe hacia papel cálido en claro y grafito cálido en oscuro.
- **Momentos.** (1) El bloque de cobro del POS: el total escrito como el renglón final de un ticket, con cifras monoespaciadas y el botón Cobrar como única acción verde. (2) La cifra “Hoy” del dashboard: un solo número protagonista, con el conteo de ventas debajo, sin tarjetas de colores compitiendo.
- **Firma.** **La línea de ticket**: en totales, cortes de caja y la cifra del día, los conceptos se separan con puntos guía (`Subtotal ······ $48.00`) y las cifras van en monoespaciada tabular. Aparece solo en esas líneas, nunca como decoración del resto de la pantalla.

> La firma no sustituye al keycap de atajos (que ya existe y se conserva como convención de la casa): los keycaps dicen “cómo”, la línea de ticket dice “cuánto”.

---

## 4. Sistema visual objetivo (tokens)

Todo vive en `src/app/globals.css` (`@theme`). Se conserva `--radius` y la escala de 5 pasos; se añaden los pasos que faltan.

### 4.1 Espaciado y medidas

| Uso | Valor |
|---|---|
| Escala | 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 |
| Sidebar | 256 px (ya es `w-64`), filas de navegación **36 px** (hoy ~40 por `py-2.5`), gap 2 px, etiqueta de grupo 24 px arriba / 8 px abajo |
| Header | 64 px (ya cumple 56–64; sidebar y header comparten la misma altura) |
| Padding de página | 24 px en `md`, 32 px en `xl` (hoy `p-4 lg:p-6` = 16/24 → subir a 24/32) |
| Tarjeta | padding 20 px (`p-5`); tarjeta hero 24 px (`p-6`); todas las hermanas iguales |
| Filas de tabla | 44 px normales, 36 px densas; celdas `px-3 py-2.5` |
| Controles | 40 px alto normal; 44 px en `pointer: coarse`; inputs y botones de una misma fila comparten altura |
| POS | columna izquierda fluida, panel derecho fijo 360 px; botón Cobrar 56 px alto |

### 4.2 Color

**Claro (papel):**

| Rol | Valor |
|---|---|
| `--color-canvas` | `#f7f4ee` (papel cálido) |
| `--color-surface` | `#fffefb` |
| `--color-surface-2` | `#fffefb` |
| `--color-surface-3` | `#efe9df` |
| `--color-fg` | `#1f1b16` |
| `--color-fg-muted` | `#5e554a` |
| `--color-fg-subtle` | `#7b7266` |
| `--color-line` | `#e3ddd2` |
| `--color-line-strong` | `#cfc7b9` |
| `--color-brand-strong` | `#047857` (se conserva; contraste 5.4:1 con blanco) |
| `--color-brand` | `#059669` |

**Oscuro (grafito cálido):**

| Rol | Valor |
|---|---|
| `--color-canvas` | `#141311` |
| `--color-surface` | `#1c1a17` |
| `--color-surface-2` | `#1c1a17` |
| `--color-surface-3` | `#29251f` |
| `--color-fg` | `#efe9de` |
| `--color-fg-muted` | `#aaa398` |
| `--color-fg-subtle` | `#8a8378` |
| `--color-line` | `#3a352d` |
| `--color-line-strong` | `#4a443a` |

Semánticos tonados: positivo `#16a34a` (claro) / `#4cc38a` (oscuro); negativo `#dc2626` / `#e5484d`; aviso `#b45309` / `#fbbf24`. Reglas: **el acento verde solo para la acción primaria, la selección y la cifra que importa**; ni superficies verdes ni sombras verdes; bordes hairline; en claro `warn-700` sobre blanco para los impuestos (nunca `warn-400`).

### 4.3 Tipografía

- **Familias (D2):** `Instrument Sans` para interfaz (400/500/600) + `Geist Mono` (400/500) para cifras de ticket, keycaps y metadatos. Si no se aprueba el empaquetado, se queda `system-ui` y se usa `font-mono` del sistema en las cifras de ticket.
- **Escala:** `caption` 11/16 · `small` 12.5/18 · `body` 15/22 · `title` 18/24 · `h1` 26/32 · **nueva `figure` 32/36** (total POS, ingreso del día) · **nueva `figure-lg` 40/44** (solo el total del cobro).
- **Pesos:** 400 y 500; 600 solo en títulos de sección y el total. Se eliminan los 59 `font-bold` y los 3 `font-extrabold`.
- **Reglas:** sentence case en todas las etiquetas; sin `uppercase` ni `tracking-wider` en sidebar, tablas y cabeceras de tarjeta; tracking negativo solo ≥ 26 px; cifras siempre `tabular-nums` y con `formatCurrency`; sin cursivas.

### 4.4 Radios, sombras, iconos, movimiento

| Token | Valor |
|---|---|
| Radio control / input / botón | 8 px |
| Radio tarjeta | 14 px (`rounded-[14px]` o token) |
| Radio panel / diálogo | 18 px |
| Radio keycap | 5 px; píldora solo para estado (`rounded-full` máx. 1 por fila) |
| Sombra tarjeta | `0 1px 2px rgba(22,24,26,.05)` |
| Sombra flotante | `0 8px 24px rgba(22,24,26,.08)`; en oscuro, ninguna (escalón de superficie + hairline) |
| Iconos | `lucide-react`, 16 px inline / 18 px navegación, trazo 1.5, color del rol de texto; `aria-hidden` en decorativos |
| Movimiento | una curva `cubic-bezier(0.22, 1, 0.36, 1)`; hover/press 120–180 ms; menús 180–220 ms; entrada 300 ms; solo color, fondo, borde, opacidad y `transform` |

---

## 5. Las 9 pasadas de unslop (en este orden)

Cada pasada se termina en toda la pantalla antes de pasar a la siguiente. El orden importa: espaciado → color → iconos → copy → tipografía → layout → detalles → visuales → movimiento.

### Pasada 1 — Espaciado

- **Qué cambia:** filas del sidebar a 36 px con gap 2 px (`Sidebar.tsx:231,316,342` pasan de `py-2.5` a `h-9`); separación de grupos 24/8; padding de página 24/32 en `(dashboard)/layout.tsx`; tarjetas a `p-5`/`p-6` uniformes; POS: quitar el truco `-m-4 lg:-m-6` y hacer que la isla de búsqueda y la barra de pistas vivan en el flujo (no absolutas) — se detalla en Pasada 6; tablas: celdas consistentes y fechas en una línea; dashboard: un solo ritmo vertical (`space-y-6` entre bloques, `gap-4` dentro).
- **Archivos:** `src/app/globals.css`, `src/app/(dashboard)/layout.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/layout/Header.tsx`, `src/app/(dashboard)/pos/page.tsx`, `src/app/(dashboard)/page.tsx`, `src/app/(dashboard)/products/page.tsx`, `src/app/(dashboard)/sales/page.tsx`, `src/app/(dashboard)/admin/page.tsx`.
- **Aceptación:** ningún margen/padding fuera de la escala de 4 px en los archivos tocados; todas las tarjetas de una misma fila con la misma altura y padding; medir sidebar: fila 36 ± 0 y grupos 24/8; captura antes/después.

### Pasada 2 — Color

- **Qué cambia:** eliminar los dos gradientes (`page.tsx:283`, `finance/page.tsx:684`) por tarjeta `bg-surface` con hairline y la cifra en `text-brand-strong`; eliminar las 7 sombras con halo verde y sustituir las 14 sombras ad-hoc por `shadow-card` / `shadow-float`; pasar el tema claro a la rampa papel cálido y el oscuro a grafito cálido (§4.2); `warn-700`/`warn-300` para impuestos y estados de aviso; revisar contraste de `Cobrar` en estado deshabilitado (texto ≥ 4.5:1 o fondo con superficie legible, no `opacity-50` a secas); un solo acento por pantalla.
- **Archivos:** `globals.css`, `(dashboard)/page.tsx`, `finance/page.tsx`, `login/page.tsx`, `pos/page.tsx`, `products/page.tsx`, `ui/button.tsx`, `ui/dialog.tsx`, `ui/badge.tsx`.
- **Aceptación:** `grep -rn "bg-gradient\|rgba(5,150,105\|rgba(16,185,129" src --include=*.tsx` → 0; `grep -rhoE "shadow-\[[^]]+\]" src --include=*.tsx | sort -u` → como máximo 2; contraste AA verificado en claro y oscuro con capturas.

### Pasada 3 — Iconos

- **Qué cambia:** sustituir los 57 emojis por iconos `lucide-react` de 16/18 px, trazo 1.5, color heredado: mapa de tipos de movimiento de Finanzas (`finance/page.tsx:116-126`, 38 emojis) → `ShoppingCart, Banknote, HandCoins, CreditCard, ClipboardList, Package, Plus, ArrowLeftRight, Landmark, CircleHelp`; `importar/page.tsx:32-34,335,459,1092` (📦🚚🏢✅📊) → `Package, Truck, Building2, CheckCircle2, BarChart3`; `orders/page.tsx` y `pos/page.tsx` (⏸, ⚠️, etc.) → `Pause, TriangleAlert`; toasts sin emoji; iconos de acción de fila en un solo color (muted), con color semántico solo cuando el estado lo pide (borrar = danger al hover/en foco).
- **Archivos:** los 6 con emoji + `products`, `sales`, `customers`, `orders` (iconos de acción) + `ui/toast.tsx`.
- **Aceptación:** `grep -rnP "[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]" src --include=*.tsx` → 0; en una fila de tabla todos los iconos miden lo mismo y comparten una columna (`gap-1`); captura de Productos y Finanzas.

### Pasada 4 — Copy

- **Qué cambia:**
  - Traducir todo el inglés sobreviviente: `users/page.tsx` (Create/Edit/Delete User, Cancel), `departments/page.tsx` (Create/Edit/Delete Department, Cancel), `payment-methods/page.tsx` (Create/Edit/Delete Payment Method, Cancel, Yes/No), `sales/page.tsx` (View all completed sales, Start Date, End Date, Filter, Close, “Sale #”, “Reembolsar - Sale #”) → “Historial de ventas”, “Desde/Hasta”, “Filtrar”, “Cerrar”, “Venta #”, etc. Buscar también en `orders` (`Nuevo Pedido — Basado en Ventas` se queda) y en cualquier `Edit`/`Delete` con grep.
  - Dashboard: un solo `h1` (el del Header); el contenido abre con `<h2>` “Hoy” y fecha “martes, 22 de diciembre” sin `capitalize`; quitar el chip “Venta de hoy” duplicado; usar `formatCurrency()` en las dos cifras (`page.tsx:264,291`) para que sea `$1,432.42`.
  - Un formato de fecha para toda la app: `22 dic 2026, 21:53` (es-MX, 24 h) en lugar de mezclar “22 dic 2026, 09:53 p. m.”, “Martes, 22 De Diciembre De 2026” y `22/12/2026 10:19:21 p. m.`. Crear `formatDateTime`/`formatDateShort` en `src/lib/utils.ts`.
  - Etiquetas cortas y sentence case: “Buscar producto o código…”, “Cliente (fidelidad)” → “Cliente”; “Reemb.” → “Reembolsar” (o icono con tooltip); sin puntos finales en botones y etiquetas; fuera signos de exclamación.
- **Archivos:** `users`, `departments`, `payment-methods`, `sales`, `orders`, `customers`, `products`, `(dashboard)/page.tsx`, `login`, `src/lib/utils.ts`, `src/lib/shortcuts.ts` (títulos).
- **Aceptación:** `grep` de las cadenas en inglés → 0; una sola llamada a `toFixed(2)` para dinero en JSX; todas las fechas visibles con el helper nuevo.

### Pasada 5 — Tipografía

- **Qué cambia:** aplicar familias (§4.3) con `next/font/local` si D2 = A; bajar todos los `font-bold`/`font-extrabold` a 500/600; `uppercase tracking-wider` fuera de sidebar, cabeceras de tabla y `<Badge>` de rol (pasan a “Administración”, “Operación”, “Admin” en sentence case); añadir `--text-figure` y `--text-figure-lg`; `tracking-tight` solo en `h1` y cifras grandes; los totales del POS y el dashboard usan `tabular-nums` + `formatCurrency`.
- **Archivos:** `globals.css`, `layout.tsx`, `Sidebar.tsx`, `Header.tsx`, `ui/table.tsx`, `ui/badge.tsx`, `ui/button.tsx`, `pos/page.tsx`, `(dashboard)/page.tsx`, `reports`, `audit`.
- **Aceptación:** `grep -rn "font-extrabold\|font-bold" src --include=*.tsx` → 0 (sin contar una excepción documentada si el ticket impreso la necesita); `uppercase` fuera de keycaps → 0 en sidebar/tablas; capturas claro/oscuro de POS y Dashboard.

### Pasada 6 — Layout

- **POS (`pos/page.tsx`):**
  - Buscador en una fila estática arriba del área de venta (no `absolute`), ancho máximo 640 px, sombra `shadow-card` (no `shadow-2xl shadow-black/50`).
  - El panel derecho se convierte en el ticket: Subtotal, impuestos, Total y Cobrar; el total es la cifra más grande de la pantalla (`figure-lg`, mono, tabular), con líneas de ticket.
  - Barra de pistas: pie del panel izquierdo (o fila propia encima del panel de cobro), nunca tapando filas del carrito; las pistas inactivas se atenúan (ya existe) y F2/F3/F5 se muestran como keycaps reales.
  - La burbuja del asistente deja un margen inferior reservado en el POS o se integra al header; en listas, `bottom-6 right-6` con `padding-bottom` en el contenido para que no tape la última fila.
  - Estado vacío del carrito ocupa el espacio con la pista “Escanea un código o escribe para buscar”.
- **Dashboard (`(dashboard)/page.tsx`):** una sola cifra protagonista (“Hoy”), sin chip duplicado; las 2 tarjetas KPI secundarias (Productos, Usuarios) más compactas; “Filtros de inventario” y la lista de stock bajo a ancho completo con tope de 10 filas + “Ver todos”; barra fina por fila (sin saturar de rojo/ámbar).
- **Productos:** la barra de búsqueda/estado queda en una fila; los dos avisos informativos (“Gestión de piezas” / “Gestión de cajas”) pasan a un desplegable de ayuda junto a la tabla; columnas con anchos que quepan en 1440 px (hoy la última columna se corta); precios y stock a la derecha.
- **Ventas:** filtros alineados a 40 px, chips “Hoy · Ayer · 7 días · 30 días”; fechas en una línea; acciones en columna compacta.
- **Login:** tarjeta centrada de 400 px, sin cuadrícula decorativa pesada ni halo verde; marca plana (cuadrado verde con “F”) y jerarquía tipográfica; sigue siendo una pantalla breve, no una landing.
- **Administración:** índice de anclas `sticky top-16` con sección activa; `CollapsibleSection` con resumen de una línea al cerrarse (“Agente IA · configurado · modelo sim-model”, “Respaldo · automático desactivado”).
- **Archivos:** `pos/page.tsx`, `(dashboard)/page.tsx`, `products/page.tsx`, `sales/page.tsx`, `admin/page.tsx`, `login/page.tsx`, `AgentBubble.tsx`, `Sidebar.tsx`, `Header.tsx`.
- **Aceptación:** POS a 1366×768 y 1440×900 sin solapes (buscador, pistas, carrito, botón Cobrar y burbuja visibles); tabla de Productos sin scroll horizontal a 1440; capturas anotadas.

### Pasada 7 — Detalles

- **Qué cambia:** radios anidados según §4.4; componente `Kbd` (`src/components/ui/kbd.tsx`) para todos los atajos (hints del POS, hoja `?`, tooltip del sidebar); contadores como texto mono discreto en lugar de píldoras; `Badge` solo para estado; un solo `LoadingState` con texto “Cargando…” y skeletons en listas; estados vacíos con acción; foco visible en botones de fila; fila seleccionada/enfocada distinguible; `aria-live` en el total del carrito (“Total $48.00, 2 productos”); tooltips en botones de icono.
- **Archivos:** `ui/button.tsx`, `ui/badge.tsx`, `ui/table.tsx`, `ui/skeleton.tsx`, `ui/empty-state.tsx`, `ui/loading-state.tsx`, nuevo `ui/kbd.tsx`, páginas con tablas.
- **Aceptación:** inventario de radios (controles 8, tarjetas 14, paneles 18); cero `<span className="rounded …">F2</span>` caseros; `LoadingState` usado en las páginas tocadas.

### Pasada 8 — Visuales

- **Qué cambia:** no se generan ni introducen imágenes para la app (unslop: las pantallas de app casi nunca las necesitan). El “momento” es el ticket del POS y la cifra “Hoy” del dashboard, construidos con datos reales y la línea de ticket; los estados vacíos usan icono lucide + una línea de ticket punteada (CSS) como firma. El logo se queda plano (cuadrado verde + “F”); no se toca. Si más adelante se quiere una pantalla de bienvenida o marketing, se decide aparte (no en este plan).
- **Aceptación:** ninguna imagen nueva en el bundle; la firma de ticket aparece en POS (resumen), ticket impreso, corte de caja y cifra del dashboard, y en ningún otro lugar.

### Pasada 9 — Movimiento

- **Qué cambia:** un solo easing y duraciones (§4.4); quitar `transition-all` de `ui/button.tsx`, `ui/tabs.tsx` y `progress.tsx` por `transition-colors`/`transition-transform`; barras de progreso con `transform: scaleX` (no `width`); `hover:scale` fuera en el botón del asistente y en el avatar de Configuración (en su lugar cambio de color o superficie); conservar `animate-pulse` solo en estados vivos (sincronización “Reconectando…”, escáner activo) y en skeletons; el skeleton ya respeta `prefers-reduced-motion`.
- **Archivos:** `ui/button.tsx`, `ui/tabs.tsx`, `ui/progress.tsx`, `setup/page.tsx`, `settings/page.tsx`, `AgentBubble.tsx`, `SyncStatusBadge.tsx`.
- **Aceptación:** `grep -rn "transition-all\|hover:scale" src --include=*.tsx` → 0; `animate-pulse` solo en 4 usos justificados (skeleton, sincronización, escáner); revisar que con `prefers-reduced-motion` no haya movimiento.

---

## 6. Plan de comodidad por proceso

Cada punto declara **qué existe**, **qué cambia** y **cómo se comprueba**. Lo que toca lógica se marca **[LÓGICA]** y sale de las fases visuales.

### 6.1 POS: cobrar sin soltar el teclado

**Existe:** F2 enfoca búsqueda, F3 abre cobro, F5 huella, N venta nueva, Supr quita línea, +/− cantidad, Esc limpia búsqueda; Enter agrega solo si hay 1 resultado; montos rápidos Exacto/billetes y cambio calculado; carrito persistente; recientes; cliente por nombre/teléfono.

**Cambios:**

1. **Selección con flechas en resultados**: `↑/↓` mueven la fila activa (con fondo `surface-3` y barra de acento a la izquierda), `Enter` agrega el producto activo, `Esc` cierra la lista sin limpiar la búsqueda (segundo `Esc` limpia). El `Enter` con 1 resultado se conserva. Mantener el foco en el buscador tras agregar para escanear en serie.
2. **Cobro con teclado**: al abrir con F3, el foco va a “Efectivo recibido” (si el método es de caja); `Enter` confirma con el monto escrito o con “Exacto” si está vacío; `Esc` cancela sin cerrar la venta; el botón primario muestra “Cobrando…” y se deshabilita junto con Cerrar mientras se espera la respuesta (ya hay spinner; unificar).
3. **Deshacer en lo reversible [sin lógica nueva]**: “Vaciar carrito” y “Empezar venta nueva” con carrito dejan de abrir `ConfirmDialog`; guardan una copia del carrito y muestran toast “Carrito vaciado · Deshacer” (8 s). Si se pulsa Deshacer, se restaura tal cual. El borrado de producto, restauración de respaldo y corte de caja siguen con `ConfirmDialog`.
4. **Venta en espera (park sale) (D4)** — UI/localStorage por usuario: botón “Dejar en espera” en el encabezado del carrito (solo si hay ≥1 línea); guarda `{id, items, customer, createdAt}` en `pos-parked-<userId>`; un chip “En espera (2)” en la barra superior abre la lista para retomar o descartar. No toca `Sale` ni stock; se descarta al cerrar sesión si tiene > 24 h con aviso.
5. **Favoritos / más vendidos [LÓGICA ligera]**: fila de 5–8 mosaicos arriba de la lista vacía con los productos más vendidos de los últimos 30 días (misma consulta que el motor de propuestas o una agregación simple a `/api/products?view=pos`); si la consulta se complica, fase aparte. Los “Recientes” (ya existen) se muestran primero.
6. **Cliente más fácil**: al abrir el buscador de cliente, mostrar 3 últimos clientes usados; `F4` enfoca el campo de cliente; al crear cliente desde el POS, dejarlo seleccionado al volver.
7. **Feedback de escaneo**: mantener el toast de 1.2 s; añadir un “flash” de la fila agregada (ya existe `animate-fade-in`) y, opcional en Configuración, un tono corto al escanear (WebAudio, sin archivo; apagado por defecto y respeta reducción de movimiento).
8. **Panel derecho como ticket**: Subtotal/Impuestos/Total con la línea de ticket; “Cambio” en 24–28 px bajo el total cuando hay efectivo; Cobrar 56 px; nota al pie “F2 buscar · F3 cobrar” en keycaps.

**Aceptación:** una venta de 3 productos se completa con teclado sin tocar el ratón (F2 → escribir → ↓ → Enter ×3 → F3 → Enter → Enter); “Deshacer” restaura el carrito exacto; el total y el cambio no se desplazan al cambiar cantidades (tabular-nums); captura del POS en 1366×768 y 1440×900.

### 6.2 Caja y turno (inspiración: checklist de aviación + poka-yoke)

**Existe:** modal de apertura al entrar (`CashOpeningModal`) con monto inicial; cierre de turno desde Sidebar con `cashDelivered`, `cashLeft`, envío de correo opcional y `buildShiftPayload`.

**Cambios (UI; el endpoint no cambia):**

- **Apertura:** campo grande de monto, botón “Igual que ayer” (si hay última apertura), explicación de una línea (“Solo se pide cada N horas; se registra en tesorería”). Al confirmar, toast “Caja abierta · $500.00”.
- **Cierre como lista de verificación de 3 pasos** en el mismo diálogo: (1) el resumen del turno que ya trae `POST /api/shift-reports` con `preview: true` (ventas, impuestos, por método de pago) se presenta como ticket; (2) “Entregas” y “Dejas en caja” ya existen, se añade la línea **Esperado en efectivo** y la **Diferencia** en vivo (`Contado − Esperado`), grande y con color semántico; si el esperado no viene en el preview, se agrega ahí mismo **[LÓGICA menor]**; (3) confirmar, nota opcional si la diferencia no es 0 y enviar el corte por correo (el checkbox ya existe).
- **Resumen tipo ticket** antes de cerrar: “Esperado $X · Contado $Y · Diferencia $Z” con línea de ticket.
- El botón “Cerrar turno” dice “Cerrar turno · $Total” cuando hay ventas; si no hay ventas del día, dice “Sin ventas hoy” y no bloquea.

**Aceptación:** el corte se entiende de un vistazo (esperado/contado/diferencia) y se completa en < 60 s; si falla el envío, el diálogo no se cierra y conserva lo escrito; no cambia el payload salvo `notes` documentado.

### 6.3 Inventario (products/page.tsx)

- **Jerarquía**: búsqueda + chip de estado + departamento/proveedor + “Más filtros (N)” en una sola fila; las tarjetas “Gestión de piezas/cajas” pasan a un desplegable “Cómo funciona el inventario” junto al título.
- **Vistas rápidas** (Stripe/Loyverse): chips “Stock bajo”, “Agotados”, “Por caducar”, “Inactivos” con contador; cada una fija los filtros de la URL (ya sincronizados) y se puede compartir el enlace.
- **Tabla**: anchos que quepan en 1440 (la columna final hoy se corta), precios y stock a la derecha, cabecera sticky (ya está), fechas de una línea, icono de “Ajustar stock” con tooltip, estado de fila hover/foco.
- **Teclado en tabla**: `↑/↓` mueven la fila enfocada, `Enter` abre edición, `A` abre “Ajustar stock”, `Esc` cierra. (El foco visible ya existe global.)
- **Ajustar stock**: antes de guardar, mostrar “Stock actual 4 → nuevo 12” y exigir motivo (ya existe); el botón Guardar dice el resultado.
- **Acciones en lote** (opcional): seleccionar filas con checkbox y “Ajustar stock / Exportar / Retirar”; dejar para H3 si hay tiempo.

### 6.4 Ventas y clientes (sales, customers)

- **Rangos rápidos**: chips “Hoy · Ayer · 7 días · 30 días” encima de los calendarios; al elegir uno, los inputs se rellenan y se aplica el filtro. Inputs de fecha y “Filtrar” a la misma altura (40 px).
- **Fecha de una línea** en la tabla (`22 dic, 21:53`); “ID” y “Artículos” más angostos, “Acciones” compacta; fila clicable y con `Enter` para abrir el detalle; `Refunds` se muestra como “Reembolsado” en texto cuando hay.
- **Detalle de venta**: botón “Repetir esta venta” (abre el POS con el carrito de esa venta si los productos siguen activos y con stock; **[LÓGICA ligera]**) — es el atajo más pedido en farmacias para ventas de rutina.
- **Reembolso**: asistente de dos pasos (elegir artículos → motivo y confirmar) con resumen “Se devuelve $X en efectivo/tarjeta”; conservar validaciones actuales.
- **Clientes**: ficha con nivel/progreso (ya existe en G3.4), historial de compras y “Vender de nuevo”, teléfono con formato, búsqueda por nombre/teléfono (ya existe); alta rápida desde el POS conserva los campos mínimos.

### 6.5 Pedidos y recepción (orders)

- **Recibir como lista**: el diálogo de recepción muestra “Producto 3 de 12”, cantidad esperada y recibida en una fila grande, `Enter` avanza al siguiente; un botón “Recibir todo” (respetando lo que ya hace la API). Si ya existe recepción parcial, mostrar la diferencia en línea.
- **Escáner de recepción**: al enfocar el campo de producto, buscar por código de barras y resaltar la línea; la API de productos ya busca por código.
- **Estados**: pestañas con contador (ya están), fechas de una línea, acciones de fila con iconos lucide y tooltip.

### 6.6 Avisos, Administración y primeros pasos

- **Bandeja de avisos**: sustituir la pila de banners por un botón “Avisos” en el Header con contador; un panel lateral agrupa Stock bajo, Por caducar y Llegadas (pedidos y directas), cada uno con “Atender” (lleva a Ajustar stock / Ver pedido) y “Posponer” (recordar 1 h o 1 día en localStorage). El banner de entrega puede seguir apareciendo como aviso inmediato, pero solo uno a la vez.
- **Administración**: índice de anclas sticky con sección activa; `CollapsibleSection` recibe un prop `summary` opcional y lo muestra a la derecha cuando está cerrada (“Agente IA · configurado · modelo sim-model”, “Niveles · 3 niveles”, “Respaldos · automático desactivado”, “Sincronización · conectado”). El badge “Cambios sin guardar” se usa en todas las tarjetas de configuración.
- **Primeros pasos**: tarjeta descartable en el dashboard cuando el negocio tiene < 5 ventas o no hay respaldo: 1) Registra la apertura de caja, 2) Agrega o importa productos, 3) Haz tu primera venta, 4) Configura un respaldo. Cada paso enlaza a su ventana y muestra check si está hecho; se oculta para siempre con “No mostrar otra vez” en `localStorage`.
- **Borradores**: en formularios largos (producto, cliente, campaña, regla de impuesto) guardar borrador en `localStorage` al cambiar un campo y ofrecer “Restaurar borrador” al abrir; al cerrar con cambios sin guardar, `ConfirmDialog` propio (“Salir sin guardar”). No aplica a contraseñas ni configuración de IA.

### 6.7 Accesibilidad y ergonomía

- **Contraste**: auditoría AA con los pares nuevos de §4.2; el texto de impuestos, “Cobrar” deshabilitado, pistas del POS y badges deben pasar 4.5:1; en oscuro, lo mismo sobre `surface`.
- **Teclado**: todo el flujo de venta, cierre de turno y recepción; anillo de foco visible; el foco regresa al botón que abrió el diálogo (Radix ya lo hace; revisar POS y Productos con `Tab`).
- **Táctil**: 44 px en `pointer: coarse` para botones de carrito, métodos de pago, billetes y teclado; modo “mostrador táctil” opcional en Configuración que sube los controles del POS.
- **Lector de pantalla**: `aria-live="polite"` en total del carrito, contador de resultados del POS (ya existe) y resumen del cobro; `aria-label` en todos los iconos (ya cumple 43/43); `role="status"` en toasts (react-hot-toast ya lo usa).
- **Tema**: conservar claro/oscuro y añadir “Automático según la hora” (20:00–07:00 oscuro) como opción por usuario en `UserThemeToggle` (preferencia en `localStorage`).
- **Movimiento**: `prefers-reduced-motion` ya existe; no introducir nuevas animaciones de bucle.

### 6.8 Paleta de comandos y búsqueda global (Raycast / Linear)

- **Acciones además de navegación**: `CommandItem` gana un campo `actionId`; la paleta arma grupos: “Ir a” (NAV_PAGES filtrados por rol/ventanas, ya existe), “Acciones” (Nueva venta → `/pos?nueva=1`, Cobrar → `/pos` con foco y F3 solo si hay carrito no se dispara desde otra ventana, Abrir caja, Nuevo producto, Nuevo cliente, Nuevo pedido, Exportar inventario CSV) y “Buscar” (productos y clientes con debounce 200 ms: muestra 5 resultados con nombre y precio/stock o teléfono; `Enter` abre la ficha o agrega al carrito si se está en POS). Solo acciones permitidas por rol y por `cashierWindows`; se registran en `RECENT_KEY` (ya existe).
- **Búsqueda global**: reutiliza `/api/products?q=` y `/api/customers?q=`; sin índice nuevo ni dependencias. Si un rol no puede ver Productos/Clientes, el grupo no aparece.
- **Atajos**: la hoja `?` se alimenta de `SHORTCUTS` (ya); añadir los nuevos (`↑/↓`, `Enter`, `F4 cliente`) y mostrarlos en el tooltip del sidebar.

---

## 7. Fases de entrega

Orden recomendado. Cada fase cierra con **capturas antes/después (claro y oscuro, 1440×900 y 1366×768)**, `npx tsc --noEmit`, `npx vitest run`, `npm run build` y registro en `docs/MAPA-MODULOS.md`.

| Fase | Contenido | Archivos principales | Depende de | Aceptación de cierre |
|---|---|---|---|---|
| **H1 · Cimientos visuales** | Pasadas 1–5, 7 y 9 de unslop (espaciado, color, iconos, copy, tipografía, detalles, movimiento) + traducciones + fechas/dinero unificados | `globals.css`, `layout.tsx`, `Sidebar`, `Header`, `login`, `page.tsx`, `finance`, `sales`, `users`, `departments`, `payment-methods`, `products`, `importar`, `orders`, `ui/*` | D1, D2 | Greps de aceptación en 0 (emojis, inglés, gradientes, sombras verdes, `font-bold`, `transition-all`, `uppercase` no permitido); 180 pruebas verdes; capturas |
| **H2 · POS de mostrador** | Selección con flechas/Enter, foco del cobro, panel ticket, layout sin solapes, deshacer, venta en espera (D4), cliente reciente, feedback | `pos/page.tsx`, `store/pos-store.ts`, `AgentBubble.tsx`, `ui/kbd.tsx` | H1 | Venta completa solo con teclado; F5 conserva carrito; “Deshacer” restaura; POS 1366 y 1440 sin solapes; capturas |
| **H3 · Tablas y listas** | Inventario (filtros, vistas rápidas, columnas, teclado), Ventas (rangos, formato, fila), Clientes, Pedidos (recepción) | `products`, `sales`, `customers`, `orders`, `ui/table.tsx` | H1 | Tabla de Productos sin scroll horizontal a 1440; fechas de una línea; filtros alineados; `↑/↓`/Enter funcionan; capturas |
| **H4 · Caja, avisos y primeros pasos** | Checklist de cierre y apertura, bandeja de avisos, resúmenes de Admin, onboarding, borradores | `Sidebar`, `Header`, `admin/page.tsx`, `admin/*-section.tsx`, componentes nuevos `NoticeCenter`, `OnboardingCard`, `ConfirmDialog` | H1, H2 | Corte en 3 pasos con diferencia en vivo; un solo punto de avisos; Admin con resumen al cerrar; primeros pasos se descarta; capturas |
| **H5 · Paleta y búsqueda global** | Acciones en `Ctrl+K`, búsqueda de productos/clientes, nuevos atajos en hoja `?` | `GlobalShortcuts.tsx`, `lib/shortcuts.ts`, `hooks/useWindowAccess.ts` | H1 | `Ctrl+K` ejecuta 6 acciones y busca; respeta rol y ventanas; `?` lista todo; capturas |

**Esfuerzo estimado (sesiones de trabajo):** H1 2–3 · H2 2 · H3 2 · H4 2 · H5 1–2. Total 9–12 sesiones. Se puede entregar H1+H2 juntas si Riz quiere ver el cambio grande primero.

---

## 8. Verificación y métricas

### 8.1 Comprobaciones automáticas (en cada fase)

```bash
npx tsc --noEmit
npx vitest run            # 180 pruebas actuales, sin romper ninguna
npm run build

# Cero señales de slop
grep -rnP '[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]' src --include=*.tsx | wc -l      # esperado: 0
grep -rn 'bg-gradient\|rgba(5,150,105\|rgba(16,185,129' src --include=*.tsx | wc -l   # esperado: 0
grep -rhoE 'shadow-\[[^]]+\]' src --include=*.tsx | sort -u | wc -l                    # esperado: ≤ 2
grep -rn 'font-extrabold\|font-bold' src --include=*.tsx | wc -l                       # esperado: 0
grep -rn 'transition-all\|hover:scale' src --include=*.tsx | wc -l                     # esperado: 0
grep -rnE '>(Cancel|Close|Save|Delete|Edit|Filter|Start Date|End Date|View all|Sale #)' src --include=*.tsx | wc -l  # esperado: 0
```

### 8.2 Pruebas funcionales con datos reales

Se repite el procedimiento ya usado: copia de la BD en `/tmp/qa-pos.db`, importar `backup-2026-12-22T17-09-10.json` con `POST /api/backup/import` (22 tablas, 45 603 registros), usuario ADMIN de prueba, servidor standalone en 3010, Chrome headless con CDP a 1440×900 y 1366×768, claro y oscuro:

1. Siete pantallas clave (`/`, `/pos`, `/products`, `/sales`, `/orders`, `/admin`, `/login`) capturadas antes y después, con los mismos datos.
2. POS: venta de 3 productos solo con teclado; F5 conserva el carrito (clave `pos-cart-<id>`); deshacer restaura el carrito; confirmar que el botón Cobrar y el total no se solapan en 1366×768.
3. Cierre de turno: diferencia en vivo y resumen correcto; no se cierra si falla la petición.
4. Ventas: rangos rápidos aplican el filtro y la fecha no parte la fila.
5. `Ctrl+K`: cada acción abre la ventana o el diálogo correcto y respeta rol/ventanas; con un CASHIER no aparecen acciones de administración.
6. Consola del navegador: 0 errores de JavaScript; el único 404 aceptado es la imagen de producto cuyo archivo no vive en la BD.

### 8.3 Métricas de comodidad (línea base → meta)

Se miden con cronómetro y grabación de pantalla en el equipo de QA, además de los eventos de auditoría:

| Métrica | Línea base (est.) | Meta |
|---|---|---|
| Tiempo en cobrar una venta de 3 productos (con teclado) | ~35–45 s | ≤ 20 s |
| Toques de ratón en una venta de 3 productos | 6–8 | ≤ 2 (solo si se abre con clic) |
| Tiempo en cerrar turno | ~60–90 s | ≤ 45 s |
| Pasos para consultar “stock bajo de Bebidas” | 4–5 | 1 (vista rápida/enlace) |
| Tiempo en encontrar un producto entre 7 078 | 3–6 s | ≤ 2 s (búsqueda + recientes/favoritos) |
| SUS (10 preguntas, 2 cajeros) | sin medir | ≥ 80 |
| Errores de captura en cierre (diferencia mal escrita) | sin medir | 0 en 5 cierres de prueba |

---

## 9. Riesgos, fuera de alcance y preguntas abiertas

**Riesgos**

- **R1 · Cambio de paleta**: pasar de gris frío a papel cálido toca todos los tokens; verificar contraste en claro y oscuro y capturar las 7 pantallas clave antes de aceptar. Si a Riz no le gusta, se vuelve con un solo commit (los tokens viven en `globals.css`).
- **R2 · Tipografía**: `Instrument Sans` empaquetada suma peso al instalador; si `next/font` intenta descargar en build sin internet, falla. Mitigación: archivos locales en `src/fonts` y `next/font/local`; si no se aprueba, `system-ui`.
- **R3 · Posición del POS**: mover el buscador y la barra de pistas al flujo cambia el alto disponible del carrito; probar 1366×768 (pantallas de laptop) y 1440×900.
- **R4 · El código de cobro es sensible**: H2 solo toca presentación, foco y atajos; el payload de `POST /api/sales` no se modifica. La venta en espera vive en `localStorage` y no crea ventas ni mueve stock.
- **R5 · Traducciones**: los textos pueden estar referenciados en pruebas; correr `vitest` después de la pasada 4 y actualizar expectativas si alguna prueba comprueba copy.
- **R6 · Teclado en tablas**: los atajos de una tecla no deben dispararse cuando el foco está en un input (ya existe `isEditableTarget`); reutilizar esa regla.

**Fuera de alcance de este plan**

- Modelo de datos, migraciones, sincronización, respaldo, permisos de servidor, precios/impuestos/stock.
- Rediseño del ticket impreso (solo se adopta la línea de ticket en pantalla; el CSS de impresión se revisa si Riz lo pide).
- App móvil, modo offline con cola de ventas, IA (ya tiene su bloque C), WhatsApp, marketing.

**Preguntas abiertas**

1. ¿Se aprueba la dirección “mostrador de farmacia con papel térmico” y la rampa cálida (§3, §4.2)?
2. ¿Se empaqueta `Instrument Sans` + `Geist Mono` (D2) o seguimos con la fuente del sistema?
3. ¿El POS se usa con pantalla táctil en el mostrador o solo teclado/ratón? (define si H2 prioriza 44 px táctiles o atajos).
4. ¿Se implementa “venta en espera” (D4) en H2 o se deja para después?
5. ¿“Deshacer” sustituye a los diálogos actuales de vaciar carrito / nueva venta (D3) o se prefiere conservar la confirmación?
6. ¿Se quiere además el video de historia de unslop (antes/después animado) para presentar el cambio? (opcional, añade ~30 min).

**Crédito de método:** la estructura de auditoría, dirección y nueve pasadas proviene de **unslop** de Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licencia CC BY 4.0; adaptada aquí al POS System.


