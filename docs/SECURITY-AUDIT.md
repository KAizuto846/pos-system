# Auditoría de dependencias y controles de seguridad (SEC-DEPS-01 / Fase 7)

## `npm audit --omit=dev` (2026-12-26)

| Momento | Críticas | Altas | Notas |
|---|---|---|---|
| Línea base (0.9.74) | 4 | 10 | `next` 16.2.6 (Turbopack middleware bypass, DoS en Server Actions), `next-auth`/`@auth/core` (homoglyph @, getToken), `postcss`, `sharp`, `nodemailer`, `xlsx`, etc. |
| Tras actualizar `next`/`eslint-config-next` a **16.5.3** y `next-auth` a **5.0.0-beta.32** + `@auth/prisma-adapter` **2.11.3** | **0** | 5 | Quedan: `xlsx` (sin fix publicado; prototipo/ReDoS), `nodemailer` (fix en 11.x = cambio mayor), `@auth/core` (aviso sin fix en la línea beta; mitigado por el uso solo de Credentials + JWT), `next-auth` (el fix es 1.x, salto mayor), `@auth/prisma-adapter`. |

El CI bloquea **críticas** (`npm audit --omit=dev --audit-level=critical`) y
publica las altas como paso informativo. La actualización mayor de
`nodemailer` (11.x) y el reemplazo de `xlsx` (p. ej. `exceljs`) quedan como
tareas con aprobación (dependencia nueva / cambio mayor), registradas en
`docs/QA-REPORT.md`.

> Nota: `npm install` en este entorno reinstaló `node_modules` real (ya no hay
> hardlinks con el repositorio original). `npx prisma generate` es necesario
> tras instalar.

## Controles aplicados

| Área | Control | Prueba |
|---|---|---|
| Auth | Rate limit persistente por usuario e IP (5 fallos/15 min → 15 min de bloqueo; ventana deslizante), auditoría de fallos/bloqueos, JWT con `maxAge` 8 h, contraseña mín. 8 en altas/cambios. | `tests/security/auth/auth.test.ts` |
| Sync | `SYNC_SECRET` obligatorio (fail-closed), comparación en tiempo constante, límite de payload 1 MB, validación de campos por evento. | `tests/characterization/sync`, `tests/contract/sync-protocol.test.ts`, `relay.test.ts` |
| HTTP | CSP sin `unsafe-eval` en producción, `object-src 'none'`, `frame-ancestors 'self'`, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy (cámara/mic solo self), HSTS en producción. Orígenes personales fuera del bundle. | `tests/security/headers/headers.test.ts` |
| Electron | `app.enableSandbox()` + `sandbox: true` en todas las ventanas, `contextIsolation`/`nodeIntegration:false`, navegación restringida a archivos de la app y loopback en puertos locales, `setWindowOpenHandler` deniega y abre solo http(s), `will-attach-webview` bloqueado, DevTools deshabilitadas empaquetado (F12/Ctrl+Shift+I bloqueados), IPC con allowlist/saneo (`set-config`, impresión, peerUrl, Tailscale, wizard). | `tests/electron/security.test.ts` |
| Backup | AES-256-GCM + scrypt con `BACKUP_ENCRYPTION_KEY`, checksum SHA-256 verificado al escribir/copiar/restaurar, sin sesiones/tokens en el respaldo. | `tests/contract/backup.test.ts` |
| Datos | Migración aditiva de identidad/outbox probada sobre base legacy; drift sin diferencias; `init-db.js` reconcilia sin DROP. | `tests/migrations/sync-identity.test.ts`, `scripts/check-schema-drift.sh` |
| Secretos | `SYNC_SECRET`, `AUTH_SECRET`, `BACKUP_ENCRYPTION_KEY` solo por entorno; `.env` ignorado; CI usa valores ficticios. | revisión + CI |

## Pendientes de seguridad (con aprobación)

- Firmar el instalador (Authenticode) y `verifyUpdateCodeSignature` (G-RELEASE,
  requiere certificado y secretos).
- Fuses de Electron (`@electron/fuses`: RunAsNode, EnableNodeCliInspectArguments,
  OnlyLoadAppFromAsar) — requiere dependencia y rebuild (DEC-11).
- Reemplazar `xlsx` y actualizar `nodemailer` mayor (SEC-DEPS-02).
- TLS del relay: documentado detrás de Caddy/nginx; no se despliega desde aquí
  (G-DEPLOY).
- Revisión independiente (otro perfil/agente) antes de release.
