# Respaldos y restauración (BACKUP-01 / D-09)

Implementación: `src/lib/backup.ts`, ruta `/api/backup`.

## Formato v2

```json
{
  "app": "pos-system",
  "backupVersion": "2.0",
  "createdAt": "2026-12-25T16:00:00.000Z",
  "encrypted": true,
  "checksum": "sha256 de JSON.stringify(data)",
  "counts": { "product": 120, "sale": 40 },
  "cipher": {
    "algorithm": "aes-256-gcm",
    "kdf": "scrypt",
    "salt": "…", "iv": "…", "tag": "…", "ciphertext": "…"
  }
}
```

- Sin `BACKUP_ENCRYPTION_KEY`, `encrypted` es `false` y los datos van en
  `data` (plano).
- Con `BACKUP_ENCRYPTION_KEY`, solo existe `cipher`; el contenido no es
  legible sin la clave. La clave se deriva con scrypt (sal aleatoria de 16 B)
  y se usa AES-256-GCM (IV de 12 B, tag de autenticación).
- `checksum` es el SHA-256 de los datos en claro. Se verifica al escribir
  (relectura), al copiar a la nube y antes de restaurar.
- Las copias v1 (sin `checksum`) se pueden restaurar pero no tienen
  verificación de integridad.

## Qué se respalda

Todas las tablas del modelo Prisma **excepto**:

- `session`, `account`, `verificationToken` (sesiones/tokens: se regeneran al
  iniciar sesión; no se restauran);
- `sync_log`, `sync_applied_events`, `sync_entity_map` (outbox y mapa de IDs
  del equipo: se conservan tras un restore para no perder eventos pendientes
  ni re-mapear identidades).

El orden de volcado y restauración se calcula del DMMF de Prisma respetando
llaves foráneas (referenciadas primero). `appSetting` conserva
`backupConfig` y `email_report.*` al restaurar.

## Configuración

`AppSetting.backupConfig`: `enabled`, `intervalHours`, `retentionDays`
(0 = conservar siempre), `folder`, `cloud { provider, path }`.
Si la carpeta configurada no es escribible, el respaldo cae a la carpeta por
defecto y lo anota en `lastResult` (no se pierde el respaldo).

## Restaurar (doble paso)

1. `POST /api/backup { "action": "preview", "file": "backup-….json" }`
   → devuelve `createdAt`, `backupVersion`, `checksum`, `checksumValid`,
   conteos por tabla y si está cifrado. No toca la base.
2. `POST /api/backup { "action": "restore", "file": "…", "confirm": "RESTAURAR", "checksum": "<checksum del preview>" }`
   → verifica checksum, crea automáticamente un respaldo de seguridad en la
   misma carpeta (`backup-<stamp>.json`), y recién entonces borra e inserta
   todo en una transacción. Devuelve `restored` (conteos) y `preRestoreFile`.

Errores frecuentes: clave ausente o incorrecta (el descifrado GCM falla),
checksum alterado, archivo que no es `pos-system`. Todos se reportan sin
ejecutar cambios. `folder` con ruta traversal se rechaza con
`path.basename` + validación de prefijo `backup-` y sufijo `.json`.

## Pruebas

`tests/contract/backup.test.ts` cubre: plano, cifrado, clave ausente/incorrecta,
alteración de datos y de ciphertext, respaldo previo, restauración real,
eliminación de datos posteriores y las rutas HTTP (preview, checksum
obligatorio, path traversal, GET admin).

## Pendiente operativo

- Probar restauración en una copia de una base real anonimizada (G-DATA).
- Guardar `BACKUP_ENCRYPTION_KEY` fuera del equipo (gestor de secretos) y
  documentar la rotación; perder la clave implica perder los respaldos
  cifrados.
