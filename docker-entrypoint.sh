#!/bin/sh
set -e

set +e
node dist/db-bootstrap.js
rc=$?
set -e

if [ "$rc" -eq 10 ]; then
  echo "[entrypoint] Exécution de la migration et du seed initial..."
  node dist/migrate.js
  node dist/seed.js
elif [ "$rc" -ne 0 ]; then
  echo "[entrypoint] Échec du bootstrap base de données (code $rc)."
  exit "$rc"
fi

exec node dist/index.js
