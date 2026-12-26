#!/usr/bin/env bash
# Deja listas las pruebas en la nube: PostgreSQL local, almacenamiento de mentira y .env.test con valores inventados.
# Uso, desde la carpeta del repositorio o de un worktree:  bash docs/encargos/bk3/nube/preparar.sh p    (principal; a y b para los dos agentes)
# Nada de aquí sirve fuera de esta máquina. En el computador de Jesús no se usa.
set -euo pipefail
carril="${1:?Falta el carril: p, a o b}"
[ "$(uname -s)" = Linux ] || { echo 'Esto es solo para la nube'; exit 1; }
case "$carril" in a) almacen=4999; puerto=3000 ;; b) almacen=4998; puerto=3001 ;; p) almacen=4997; puerto=3002 ;; *) echo 'El carril es p, a o b'; exit 1 ;; esac
aqui="$(cd "$(dirname "$0")" && pwd)"
base="rentcheck_test_$carril"
if [ -e .env.test ] && ! grep -q '^# nube' .env.test; then echo 'Ya hay un .env.test que no es de la nube: no lo toco'; exit 1; fi

raiz() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
comoPostgres() { if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else sudo -u postgres bash -c "$1"; fi; }
command -v pg_lsclusters >/dev/null || { raiz apt-get update -qq; raiz apt-get install -y -qq postgresql >/dev/null; }
raiz service postgresql start >/dev/null
for _ in $(seq 30); do pg_isready -q && break; sleep 1; done
comoPostgres "psql -qtAc \"select 1 from pg_roles where rolname='nube'\"" | grep -q 1 || comoPostgres "psql -qc \"create role nube login superuser password 'nube'\""
comoPostgres "psql -qtAc \"select 1 from pg_database where datname='$base'\"" | grep -q 1 || comoPostgres "createdb -O nube $base"
pg="$(comoPostgres 'psql -qtAc "show port"')"

cat > .env.test <<FIN
# nube: valores inventados, solo para esta máquina
DATABASE_URL=postgresql://nube:nube@127.0.0.1:$pg/$base
JWT_SECRET=solo-para-pruebas-en-la-nube-$carril
SUPABASE_URL=https://nube-$carril.supabase.co
SUPABASE_SERVICE_ROLE_KEY=de-mentira
SUPABASE_BUCKET=pruebas
SUPABASE_PREFIJO_RUTA=$carril
PORT=$puerto
FIN
(echo > "/dev/tcp/127.0.0.1/$almacen") 2>/dev/null || { setsid nohup node "$aqui/almacen-falso.mjs" "$almacen" > "/tmp/almacen-$carril.log" 2>&1 & sleep 1; }
[ -d node_modules/@prisma/client ] || npm ci --no-audit --no-fund
npx prisma generate >/dev/null 2>&1 || PRISMA_SCHEMA_ENGINE_BINARY=/bin/true npx prisma generate >/dev/null
# Prisma baja un programa para migrar. Si la red de la nube no lo deja, las migraciones se aplican una por una con psql.
if ! npm run -s test:e2e:setup >/tmp/migrar-$carril.log 2>&1; then
  echo 'Prisma no pudo migrar (casi siempre es la red): se aplican con psql'
  url="postgresql://nube:nube@127.0.0.1:$pg/$base"
  psql "$url" -qc 'create table if not exists _nube_migraciones (nombre text primary key)'
  for m in prisma/migrations/*/; do
    n="$(basename "$m")"
    [ "$(psql "$url" -qtAc "select 1 from _nube_migraciones where nombre='$n'")" = 1 ] && continue
    psql "$url" -v ON_ERROR_STOP=1 -qf "$m/migration.sql" >/dev/null || { echo "Falló $n"; exit 1; }
    psql "$url" -qc "insert into _nube_migraciones values ('$n')"
  done
fi
echo "Listo: carril $carril, base $base, almacén $almacen, puerto $puerto"
