#!/usr/bin/env bash
# Backs up and restores a throwaway stack shaped like Élise's (same volumes and mounts).
set -euo pipefail
scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ! docker info >/dev/null 2>&1; then
  echo "restore.test.sh: Docker absent, test ignoré"
  exit 0
fi
stack="$(mktemp -d)"
cd "$stack"
trap 'docker compose down --volumes --timeout 1 >/dev/null 2>&1; rm -rf -- "$stack"' EXIT
echo release > configuration.yaml
mkdir custom_components
cat > compose.yaml <<YAML
name: elise-restore-test-$$
x-idle: &idle
  image: postgres:18-bookworm
  init: true
  command: ['sleep', '900']
services:
  postgres:
    image: postgres:18-bookworm
    environment: { POSTGRES_DB: elise, POSTGRES_USER: elise, POSTGRES_PASSWORD: test }
    healthcheck: { test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U elise -d elise'], interval: 1s, retries: 60 }
  api: { <<: *idle, volumes: ['media:/var/lib/elise/media'] }
  worker: *idle
  ai: { <<: *idle, volumes: ['ai:/var/lib/elise-ai'] }
  homeassistant:
    <<: *idle
    volumes: ['ha:/config', './configuration.yaml:/config/configuration.yaml:ro', './custom_components:/config/custom_components:ro']
  zigbee2mqtt: { <<: *idle, volumes: ['z2m:/app/data'] }
volumes: { media: {}, ai: {}, ha: {}, z2m: {} }
YAML
sql() { docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -qAtX -U elise -d elise -c "$1" </dev/null; }
in_service() { docker compose exec -T "$1" sh -c "$2" </dev/null; }
expect() { [[ "$2" == "$3" ]] || { echo "restore.test.sh: $1 : « $2 » au lieu de « $3 »" >&2; exit 1; }; }

docker compose up -d --wait >/dev/null 2>&1
sql "CREATE TABLE home (id text PRIMARY KEY); INSERT INTO home VALUES ('before')"
in_service homeassistant 'mkdir -p /config/.storage && echo before > /config/.storage/core'
in_service zigbee2mqtt 'echo before > /app/data/configuration.yaml'
in_service api 'mkdir -p /var/lib/elise/media/photos && echo before > /var/lib/elise/media/photos/1'
ELISE_BACKUP_ALLOW_PLAINTEXT=true "$scripts/backup.sh" "$stack/backups" >/dev/null 2>&1
archive="$(ls "$stack"/backups/*.tar)"

# A newer release adds a table that points at an existing one, then everything changes.
sql "UPDATE home SET id = 'after'; CREATE TABLE newer (home text REFERENCES home (id))"
in_service homeassistant 'echo after > /config/.storage/core'
in_service zigbee2mqtt 'echo after > /app/data/configuration.yaml'
in_service api 'rm -r /var/lib/elise/media/photos'

# A damaged archive must leave the current database alone and start the services again.
mkdir damaged
tar -C damaged -xf "$archive"
head -c 600 damaged/database.dump > damaged/short && mv damaged/short damaged/database.dump
tar -C damaged -cf damaged.tar database.dump
if "$scripts/restore.sh" "$stack/damaged.tar" >/dev/null 2>&1; then
  echo "restore.test.sh: une sauvegarde abîmée a été acceptée" >&2
  exit 1
fi
expect 'base après une sauvegarde abîmée' "$(sql 'SELECT id FROM home')" after
expect 'services relancés' "$(docker compose ps --services --status running | wc -l)" 6

"$scripts/restore.sh" "$archive" >/dev/null 2>&1 || { echo "restore.test.sh: la restauration a échoué" >&2; exit 1; }
expect 'base' "$(sql 'SELECT id FROM home')" before
expect 'table d’une version plus récente' "$(sql "SELECT to_regclass('newer') IS NULL")" t
expect 'Home Assistant' "$(in_service homeassistant 'cat /config/.storage/core')" before
expect 'Zigbee2MQTT' "$(in_service zigbee2mqtt 'cat /app/data/configuration.yaml')" before
expect 'photos' "$(in_service api 'cat /var/lib/elise/media/photos/1')" before
expect 'services relancés' "$(docker compose ps --services --status running | wc -l)" 6
echo "restore.test.sh: sauvegarde et restauration vérifiées"
