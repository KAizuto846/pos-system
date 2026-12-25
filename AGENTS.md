# AGENTS.md — Reglas de trabajo para Hermes Agent

Este archivo es obligatorio para todos los agentes que trabajen en Helios. La fuente de verdad del alcance es `PLAN.md`; la fuente de verdad del comportamiento es el código y las pruebas del checkout activo.

## 1. Contexto del proyecto

- POS local-first para pymes.
- Stack: Next.js 16 App Router, React 19, TypeScript, Prisma, SQLite y Electron.
- Sync entre bases locales por LAN y relay opcional.
- UI en español; nombres de variables, funciones, tipos y código en inglés.
- No asumir patrones de versiones previas de Next.js. Este proyecto usa Next.js 16 y puede tener cambios incompatibles con ejemplos antiguos.

## 2. Lectura obligatoria antes de modificar

1. Leer `PLAN.md` completo.
2. Leer este `AGENTS.md`.
3. Leer el archivo afectado, sus consumidores, las pruebas y el patrón equivalente del mismo módulo.
4. Para APIs de Next.js 16, leer la guía local correspondiente en `node_modules/next/dist/docs/` antes de escribir código. Atender deprecaciones y breaking changes de la versión instalada.
5. Para persistencia, comprobar si el consumidor usa `src/lib/db.ts` o `src/lib/prisma.ts`. El plan anterior documenta diferencias de inicialización/PRAGMAs; no intercambiar imports sin verificar el código actual.
6. Antes de modificar datos/sync, leer el contrato de eventos aprobado en `docs/adr/` (si todavía no existe o no está aprobado, detenerse).

## 3. Ramas, PR y aislamiento

- Una tarea = una rama exclusiva: `hermes/<TASK-ID>-<slug>`.
- Nunca trabajar directamente en `main`.
- Nunca compartir rama/worktree entre agentes.
- Antes de empezar: `git status --short`, `git branch --show-current`, `git rev-parse HEAD`.
- Si el árbol no está limpio o la rama/commit no coincide con la tarea, detenerse y reportar.
- No tocar archivos fuera de “Archivos que puede modificar” de la tarjeta Kanban.
- No modificar el mismo archivo en dos tareas paralelas. Si el archivo aparece en dos tarjetas, deben ejecutarse en secuencia según dependencias.
- Abrir PR con resumen, riesgo, pruebas, resultados y cualquier limitación.
- El autor no aprueba su propio PR: otro perfil/agente revisa diff, pruebas y alcance antes de integrar.
- No integrar automáticamente. La integración a `main` corresponde al responsable humano/orquestador.

## 4. Reglas de seguridad de datos

- Prohibido usar datos personales/reales de clientes en pruebas, fixtures, capturas, logs o seeds.
- Prohibido copiar `.env`, secretos, cookies, contraseñas, tokens, backups o bases de clientes a una PR.
- No imprimir secretos en consola ni adjuntarlos a reportes. Reportar únicamente nombre de variable y estado (presente/ausente), nunca el valor.
- No ejecutar `prisma db push`, `prisma migrate dev`, `prisma migrate deploy`, SQL destructivo ni scripts de reconciliación sobre una base real sin aprobación humana expresa para ese entorno y ese diff.
- No ejecutar restore de backup sobre la BD activa. Toda prueba de restore se hace sobre una copia aislada.
- No borrar archivos, tablas, registros, migraciones, backups o historial Git como parte de una “limpieza” sin aprobación humana.
- No crear, rotar, copiar, subir o cambiar permisos de secretos/certificados/llaves de firma sin aprobación humana específica.
- No publicar tags, Releases, paquetes, instaladores, despliegues ni cambios de producción sin aprobación humana específica.
- No instalar dependencias nuevas por comodidad. Justificar necesidad, licencia, mantenimiento y superficie de ataque.

## 5. Prioridad de integridad

- No refactorizar ventas, stock, FEFO ni sincronización hasta que las pruebas de caracterización estén integradas y el baseline esté registrado.
- No alterar resultados de pruebas para hacerlas pasar.
- No ocultar errores de sync; los fallos parciales deben seguir visibles y reintentables.
- No usar Last-Write-Wins para ventas, devoluciones, movimientos de stock ni caja.
- Cualquier reintento de operación financiera/de inventario debe ser idempotente.
- No considerar `Product.stock` y `StockMovement` dos fuentes de verdad simultáneas. Seguir el contrato de stock aprobado.
- No cambiar reglas de venta sin aprobación de las decisiones funcionales que correspondan en `PLAN.md`.

## 6. Convenciones de implementación

- Mantener TypeScript estricto y validación de entrada con Zod según el patrón del proyecto.
- UI y mensajes visibles al usuario en español.
- Código/identificadores en inglés y consistentes con el módulo actual.
- Preferir cambios pequeños y localizados; no reorganizar carpetas ni renombrar módulos como parte de una corrección.
- No añadir abstracciones genéricas sin reutilización real y demostrable.
- Errores: incluir contexto operativo sin revelar datos sensibles; no usar `catch {}` para silenciar fallos críticos.
- Transacciones cortas. Un commit de venta debe incluir todas las escrituras que definen su integridad.
- Fechas/horarios de impuestos y vencimientos deben usar zona horaria comercial acordada; no asumir timezone del servidor.
- No usar `Float` para cálculos nuevos de dinero sin seguir la política monetaria aprobada.
- Los cambios en esquema deben incluir migración, compatibilidad con DB existente, test sobre copia histórica, respaldo y plan rollback.
- No modificar el `server.js` de raíz: el `PLAN.md` anterior lo identifica como LEGACY. Solo tocarlo si una tarjeta específica demuestra que forma parte del runtime soportado y lo autoriza.

## 7. Instalación y comandos

El repositorio mantiene `package-lock.json`; usar npm, no cambiar a pnpm/yarn.

### Instalación y preparación

```bash
node --version
npm --version
npm ci
npx prisma generate
```

No asumir que la versión instalada de Node coincide con CI. Registrar `node --version`; si un agente necesita cambiar de runtime, detenerse y reportar en vez de cambiarlo silenciosamente.

### Desarrollo web / escritorio

```bash
npm run dev
npm run electron:dev
```

### Validaciones disponibles en `package.json`

```bash
npm run lint
npm run build
npm run electron:build
npm run electron:build:linux
npm run electron:build:all
bash scripts/check-schema-drift.sh
```

`npm run electron:build` está orientado a Windows y debe ejecutarse en un entorno Windows compatible; no declarar validado el instalador solo por un build Linux.

### Pruebas

`vitest` está declarado como dependencia, pero en el `package.json` revisado no existe script `test`. La tarea `BOOT-01` debe crear el comando oficial y la configuración. Una vez integrada:

```bash
npm test
npm run test:watch
```

Durante la tarea de bootstrap, antes de que esos scripts existan, se permite verificar el runner con:

```bash
npx vitest run
```

Si Vitest no puede resolver alias, setup o dependencias, no introducir cambios a la lógica de negocio para hacer que arranque: documentar el bloqueo y asignarlo al responsable de bootstrap.

### Build local con variables requeridas

Usar valores ficticios solo en un entorno local aislado y nunca imprimirlos:

```bash
DATABASE_URL='file:./prisma/dev.db' \
AUTH_SECRET='local-test-only-not-for-production' \
AUTH_URL='http://localhost:3000' \
npm run build
```

No copiar estos valores a releases, documentación de producción ni configuraciones compartidas.

## 8. Comandos de inspección y reporte

```bash
git status --short
git rev-parse HEAD
npm ls --depth=0
find src/app/api -name 'route.ts' -print
grep -RInE 'stock[[:space:]]*[:=]|stock.*increment|stock.*decrement|productBatch|stockMovement' src/app/api src/lib
```

Los comandos de inventario sirven para localizar escritores y consumidores; no ejecutar sustituciones masivas basadas solo en grep.

## 9. Criterios para detener una tarea

El agente debe marcar **BLOCKED** y no continuar si:

- La rama, commit, versión, esquema o rutas no coinciden con el plan.
- No puede leer la totalidad de los archivos que necesita.
- No tiene un fixture/dataset aislado para probar una operación que muta datos.
- La tarea necesita cambiar esquema/migración, borrar/restaurar datos, manejar secretos, firmar, publicar o desplegar y no hay aprobación expresa.
- Una decisión funcional (precio, impuestos, caducidad, stock negativo, caja o conflicto offline) no está aprobada.
- Los resultados sugieren riesgo de pérdida/duplicación de datos.
- Aparece un archivo compartido con otra tarea paralela.

El reporte BLOCKED debe incluir: ID de tarea, rama/commit, archivo/línea, motivo, evidencia reproducible, decisión necesaria y qué pruebas no pudieron ejecutarse. No improvisar una alternativa silenciosa.

## 10. Entrega obligatoria por tarea

- Lista exacta de archivos cambiados.
- Qué comportamiento cambia y qué comportamiento se conserva.
- Pruebas ejecutadas con comandos y salida/resumen real.
- Riesgos conocidos y pasos no ejecutados.
- Migraciones/datos/secretos/releases: indicar explícitamente “no ejecutado” salvo autorización escrita.
- PR listo para revisión por otro agente.
