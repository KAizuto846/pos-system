#!/usr/bin/env bash
# Verifica que prisma/migrations reproduzca exactamente prisma/schema.prisma.
# Si hay drift, sale con código 2 y muestra el SQL que faltaría.
# Uso: bash scripts/check-schema-drift.sh
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "[drift] Aplicando migraciones en una BD temporal…"
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "file:$tmp/shadow.db" \
  --exit-code
code=$?
if [ "$code" = "0" ]; then
  echo "[drift] OK: las migraciones coinciden con el schema."
elif [ "$code" = "2" ]; then
  echo "[drift] HAY DRIFT: crea una migración con el SQL de arriba."
else
  echo "[drift] Error inesperado ($code)."
fi
exit "$code"
