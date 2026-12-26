# Checklist de release (RELEASE-01 / G-RELEASE)

> Ninguna versión fue publicada, etiquetada ni firmada durante la
> estabilización. El workflow de release produce un **borrador**; publicar
> exige aprobación humana explícita.

## Antes de versionar

- [ ] `PLAN.md` §10 completo (ver `docs/QA-REPORT.md` para lo cubierto y lo
      pendiente).
- [ ] `npm test`, `npm run lint`, `npm run typecheck`,
      `bash scripts/check-schema-drift.sh`, `npm run build` en verde.
- [ ] `npm audit --omit=dev --audit-level=critical` en verde.
- [ ] Migración probada sobre copia de cada versión soportada (G-DB).
- [ ] Backup + restore probado sobre copia aislada (G-DATA).
- [ ] Instalador probado en VM Windows 10/11 limpia y Linux (INSTALL-01 /
      E2E-01).
- [ ] Issue #4 verificada en VM y actualizada/cerrada.
- [ ] Piloto controlado de 2–3 negocios con consentimiento y backup previo.
- [ ] Revisión independiente por un segundo perfil/agente.

## Versionado

- Subir `package.json` a `0.9.75` (protocolo de sync nuevo; D-10).
- Nota de release: cambios de sync (eventos idempotentes, fallo cerrado sin
  `SYNC_SECRET`), backup v2 cifrado, endurecimiento de auth/Electron/CSP,
  precio de catálogo y override auditado, FEFO sin caducados, libro de stock.
- Impacto de base de datos: migración aditiva `20261226000000_sync_event_identity`
  (columnas/tablas nuevas; sin DROP). `electron/init-db.js` la reconcilia en
  BD existentes.

## Proceso

1. PR a `main` con gates de CI en verde.
2. `git tag v0.9.75` o `workflow_dispatch` → el workflow produce borrador con
   `Helios-Setup-0.9.75.exe`, `latest.yml`, `.blockmap` y `SHA256SUMS.txt`.
3. Revisar hashes (`SHA256SUMS.txt`), metadatos de actualización y que el
   borrador esté marcado `prerelease`.
4. Firma Authenticode (si hay certificado aprobado) antes de publicar.
5. Publicar manualmente (gate G-RELEASE) y conservar la release anterior para
   rollback.

## Rollback

- Instalador anterior: `Helios-Setup-<versión-previa>.exe` conservado en
  Releases.
- Datos: los respaldos v2 previos al release están en la carpeta configurada;
  restaurar con preview + `RESTAURAR` + checksum (ver `docs/BACKUP.md`).
- Sync: el protocolo tolera clientes ≤ 0.9.74 como eventos legacy; si se
  revierte un equipo a 0.9.74, sus ventas nuevas no transportan stock/caja
  (marcado `legacy`) hasta volver a 0.9.75.

## Estado actual

- **v0.9.78 publicada** en `KAizuto846/pos-system` (tag `v0.9.78`).

- **v0.9.77 publicada** en `KAizuto846/pos-system` (tag `v0.9.77`).

- **v0.9.76 publicada** en `KAizuto846/pos-system` (tag `v0.9.76`).

- **v0.9.75 publicada** en `KAizuto846/pos-system` (tag `v0.9.75`, assets:
  `Helios-Setup-0.9.75.exe`, `.blockmap`, `latest.yml`, `SHA256SUMS.txt`).
- CI y release con gates en Ubuntu + build Windows; borrador revisado y publicado.
- Node 22 en ambos workflows.
- Firma Authenticode pendiente (requiere certificado).
