#!/bin/sh
set -eu

backup="${1:?Usage: scripts/restore.sh BACKUP_FILE}"
scripts_dir="$(cd "$(dirname "$0")" && pwd)"
work_dir="$(mktemp -d)"
stopped=""
finish() {
  status=$?
  trap - EXIT
  rm -rf "$work_dir"
  if [ -n "$stopped" ]; then
    # shellcheck disable=SC2086 # one word per service
    docker compose start $stopped || {
      echo "Élise n’a pas redémarré : relancez la machine ou « elise update »." >&2
      [ "$status" -ne 0 ] || status=1
    }
  fi
  exit "$status"
}
trap finish EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

case "$backup" in
  *.age)
    age --decrypt "$backup" > "$work_dir/archive.tar"
    ;;
  *)
    cp "$backup" "$work_dir/archive.tar"
    ;;
esac

database="$work_dir/archive.tar"
if tar -tf "$work_dir/archive.tar" >/dev/null 2>&1; then
  tar -C "$work_dir" -xf "$work_dir/archive.tar"
  database="$work_dir/database.dump"
  # These two belong to the installed release and are mounted read-only: Docker refuses to
  # overwrite them, which used to stop the restore before Home Assistant and Zigbee.
  rm -rf "$work_dir/homeassistant/configuration.yaml" "$work_dir/homeassistant/custom_components"
fi

# Running services would keep writing to the database, and Home Assistant and Zigbee2MQTT save
# their in-memory state when they stop, over the files just restored.
for service in $(docker compose ps --services --status running); do
  case "$service" in
    api | worker | ai | homeassistant | zigbee2mqtt) stopped="$stopped $service" ;;
  esac
done
# shellcheck disable=SC2086 # one word per service
[ -z "$stopped" ] || docker compose stop $stopped

"$scripts_dir/restore-database.sh" docker compose < "$database"

restore_files() {
  [ -d "$work_dir/$1" ] || return 0
  # A service that has no container (Zigbee key unplugged at start-up) gets one, left stopped.
  [ -n "$(docker compose ps --all --quiet "$2")" ] || docker compose create --no-recreate "$2"
  docker compose cp "$work_dir/$1/." "$2:$3"
}
restore_files media api /var/lib/elise/media/
restore_files ai-models ai /var/lib/elise-ai/
restore_files homeassistant homeassistant /config/
restore_files zigbee2mqtt zigbee2mqtt /app/data/
