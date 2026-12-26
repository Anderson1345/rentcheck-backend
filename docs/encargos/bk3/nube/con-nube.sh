#!/usr/bin/env bash
# Corre algo con el almacén de mentira. Ejemplo:  bash docs/encargos/bk3/nube/con-nube.sh npm run test:e2e -- anuncio
# Con `--entorno` también carga .env.test, para levantar el servidor compilado:
#   bash docs/encargos/bk3/nube/con-nube.sh --entorno node --max-old-space-size=300 dist/src/main
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
grep -q '^# nube' .env.test || { echo 'Falta preparar.sh, o este .env.test no es de la nube'; exit 1; }
if [ "${1:-}" = --entorno ]; then shift; set -a; . ./.env.test; set +a; fi
NODE_OPTIONS="--require=$aqui/desvio.cjs ${NODE_OPTIONS:-}" exec "$@"
