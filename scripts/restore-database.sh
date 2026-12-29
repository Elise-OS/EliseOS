#!/bin/sh
# Replaces the Élise database with the dump read on standard input.
# Usage: scripts/restore-database.sh COMPOSE_COMMAND... < database.dump
#
# The dump is loaded into a new database that takes the place of the current one only once it is
# complete. `pg_restore --clean` into the live database would keep the tables created by a newer
# release: the next update would then stop on « relation already exists » and never succeed again.
# Stop the services that use the database first.
set -eu
[ "$#" -gt 0 ] || { echo "Usage: scripts/restore-database.sh COMPOSE_COMMAND... < database.dump" >&2; exit 2; }

"$@" exec -T postgres sh -eu -c '
  export PGOPTIONS="-c client_min_messages=warning"
  admin() { psql -U elise -d postgres -v ON_ERROR_STOP=1 -qAtX "$@" </dev/null >/dev/null; }
  admin -c "DROP DATABASE IF EXISTS elise_restore WITH (FORCE)"
  admin -c "CREATE DATABASE elise_restore TEMPLATE template0"
  if ! pg_restore -U elise --exit-on-error --no-owner --dbname=elise_restore; then
    admin -c "DROP DATABASE IF EXISTS elise_restore WITH (FORCE)"
    echo "La sauvegarde est illisible ou incomplète : la base actuelle est conservée." >&2
    exit 1
  fi
  admin -c "DROP DATABASE IF EXISTS elise_replaced WITH (FORCE)"
  swap() {
    admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '"'elise'"'" &&
      admin --single-transaction \
        -c "ALTER DATABASE elise RENAME TO elise_replaced" \
        -c "ALTER DATABASE elise_restore RENAME TO elise"
  }
  # A probe may open a short connection between the two steps: try again.
  if ! swap && ! { sleep 2; swap; } && ! { sleep 5; swap; }; then
    admin -c "DROP DATABASE IF EXISTS elise_restore WITH (FORCE)"
    echo "La base est encore utilisée : elle est conservée telle quelle." >&2
    exit 1
  fi
  admin -c "DROP DATABASE IF EXISTS elise_replaced WITH (FORCE)" || true
'
