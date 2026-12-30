#!/usr/bin/env bash
set -euo pipefail

REPOSITORY="${ELISE_REPOSITORY:-Elise-OS/EliseOS}"
VERSION="${ELISE_VERSION:-__ELISE_VERSION__}"
ELISE_ROOT="${ELISE_ROOT:-/opt/elise}"
ELISE_STATE="${ELISE_STATE:-/var/lib/elise}"
ELISE_CONFIG="${ELISE_CONFIG:-/etc/elise}"
SOURCE_DIR="${ELISE_SOURCE_DIR:-}"
GITHUB_AUTH_FILE="${ELISE_GITHUB_AUTH_FILE:-$ELISE_CONFIG/github-auth}"
GITHUB_API="${ELISE_GITHUB_API:-https://api.github.com}"
GITHUB_USERNAME=""
GITHUB_TOKEN=""
docker_config_dir=""
UPDATE_LOCK_FILE="${ELISE_UPDATE_LOCK_FILE:-/run/elise-update/update.lock}"
# Present from the moment a first installation points `current` at its release until that
# release is confirmed healthy: a retry after a failed first attempt is still a first install,
# with no earlier release to save or restore and the installation screens to close at the end.
INSTALL_PENDING="$ELISE_STATE/.install-pending"
ELISE_FRESH_INSTALL=false
[[ -e "$ELISE_ROOT/current" || -L "$ELISE_ROOT/current" ]] || ELISE_FRESH_INSTALL=true
[[ ! -f "$INSTALL_PENDING" ]] || ELISE_FRESH_INSTALL=true
installation_tv_started=false

preparation_status() {
  [[ -d /run/elise-preparation ]] || return 0
  local message="${1//\\/\\\\}"
  message="${message//\"/\\\"}"
  printf '{"message":"%s","updatedAt":"%s","error":%s}\n' "$message" "$(date -u +%FT%TZ)" "${2:-false}" \
    > /run/elise-preparation/status.json
}
fail() {
  echo "Erreur : $*" >&2
  [[ "${ELISE_FIRST_BOOT:-false}" != true ]] \
    || preparation_status "Erreur : $*. Élise réessaiera automatiquement dans une minute." true
  exit 1
}
progress() {
  echo "→ $*"
  preparation_status "$*"
}

if [[ -f "$GITHUB_AUTH_FILE" ]]; then
  GITHUB_USERNAME="$(sed -n 's/^username=//p' "$GITHUB_AUTH_FILE" | tail -1)"
  GITHUB_TOKEN="$(sed -n 's/^token=//p' "$GITHUB_AUTH_FILE" | tail -1)"
fi

# Home connections drop and stall: retry each download (curl backs off 1, 2, 4, 8, 16 s) and
# give up on a transfer stuck below 1 kB/s for a minute instead of waiting on it forever.
CURL_RESILIENT=(--retry 5 --retry-all-errors --connect-timeout 20 --speed-limit 1024 --speed-time 60)

# A power cut while Docker writes a layer can leave a download that is complete in size but
# damaged. containerd keeps it and every retry fails the same way. Once our pull has given
# up, a download that reached its full size without being saved can only be that: drop it.
# Partial downloads stay, so a slow connection resumes where it was.
discard_damaged_downloads() {
  local ingest total size
  for ingest in "${ELISE_CONTAINERD_ROOT:-/var/lib/containerd}"/io.containerd.content.v1.content/ingest/*/; do
    [[ -f "$ingest/data" && -f "$ingest/total" && -f "$ingest/ref" ]] || continue
    [[ "$(<"$ingest/ref")" == moby/* ]] || continue
    total="$(<"$ingest/total")"
    size="$(stat -c %s "$ingest/data")"
    [[ "$total" =~ ^[1-9][0-9]*$ ]] && ((size >= total)) || continue
    echo "→ Un fichier abîmé a été écarté, il sera téléchargé à nouveau"
    rm -rf -- "$ingest"
  done
}
github_get() {
  # A public repository needs no account; the bot only unlocks a private one.
  local auth=()
  [[ -z "$GITHUB_TOKEN" ]] || auth=(-H "Authorization: Bearer $GITHUB_TOKEN")
  curl -fsSL "${CURL_RESILIENT[@]}" \
    -H "Accept: ${GITHUB_ACCEPT:-application/vnd.github+json}" \
    "${auth[@]}" \
    -H 'X-GitHub-Api-Version: 2022-11-28' \
    -H 'User-Agent: elise-os-installer' \
    "$@"
}
github_release() {
  github_get "$GITHUB_API/repos/$REPOSITORY/releases/$1" && return 0
  [[ -n "$GITHUB_TOKEN" ]] || fail "release Élise $1 illisible sur GitHub (réseau indisponible, ou dépôt privé sans compte bot)"
  fail "release Élise introuvable : $1"
}

download_release_asset() {
  local release_json="$1"
  local asset_name="$2"
  local destination="$3"
  local asset_id asset_url
  read -r asset_id asset_url < <(python3 - "$release_json" "$asset_name" <<'PY'
import json, sys
release = json.load(open(sys.argv[1], encoding='utf-8'))
for asset in release.get('assets', []):
    if asset.get('name') == sys.argv[2] and asset.get('state') == 'uploaded':
        print(asset['id'], asset.get('browser_download_url', ''))
        break
PY
) || true
  [[ -n "${asset_id:-}" ]] || fail "asset GitHub absent : $asset_name"
  # Anonymous API calls are limited to 60 an hour per address, which an install retried every
  # minute would exhaust: a public release downloads from github.com, outside that quota.
  # Its integrity comes from the SHA-256 and cosign checks below, not from the URL.
  if [[ -z "$GITHUB_TOKEN" && "${asset_url:-}" == https://github.com/* ]]; then
    curl -fsSL "${CURL_RESILIENT[@]}" -H 'User-Agent: elise-os-installer' "$asset_url" -o "$destination" \
      || fail "téléchargement impossible : $asset_name"
    return 0
  fi
  # A private release needs the bot account, which only the API accepts.
  # GitHub honours only the first Accept header: a second one returns the asset's JSON.
  GITHUB_ACCEPT=application/octet-stream github_get \
    "$GITHUB_API/repos/$REPOSITORY/releases/assets/$asset_id" -o "$destination" \
    || fail "téléchargement impossible : $asset_name"
}

[[ "${EUID}" -eq 0 ]] || fail "l’installation doit être lancée avec sudo"
install -d -m 0755 "$(dirname "$UPDATE_LOCK_FILE")"
if [[ "${ELISE_UPDATE_LOCK_HELD:-false}" != true ]]; then
  exec 9>"$UPDATE_LOCK_FILE"
  flock -n 9 || fail "une mise à jour est déjà en cours"
fi
[[ -r /etc/os-release ]] || fail "Ubuntu Server 24.04 est requis"
# In a subshell: os-release defines VERSION too, which would replace the Élise version.
os_release="$(. /etc/os-release && printf '%s %s' "${ID:-}" "${VERSION_ID:-}")"
[[ "$os_release" == "ubuntu 24.04" ]] || fail "Ubuntu Server 24.04 LTS est requis"
case "$(dpkg --print-architecture)" in amd64|arm64) ;; *) fail "architecture non prise en charge" ;; esac
(( $(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo) >= 3500 )) || fail "4 Go de mémoire sont requis"
# 27 Gio: the root filesystem of the smallest "32 Go" SD card or disk, once the boot partition
# and ext4's own tables are taken out; a 16 Go medium stays well below.
(( $(df -Pm / | awk 'NR==2 {print $2}') >= 27648 )) || fail "un stockage de 32 Go minimum est requis"
if [[ -L "$ELISE_ROOT/current" ]]; then
  # An update only adds one release and its images next to the running one.
  (( $(df -Pm / | awk 'NR==2 {print $4}') >= 4096 )) || fail "au moins 4 Go libres sont requis pour la mise à jour"
else
  (( $(df -Pm / | awk 'NR==2 {print $4}') >= 16384 )) || fail "au moins 16 Go libres sont requis"
fi
getent hosts github.com >/dev/null || fail "connexion Internet indisponible"

# The preparation page is the QR fallback during a fresh installation. Appliance images start
# that very page before this script so the family sees progress immediately; it is the only
# existing listener that may legitimately own port 80.
preparation_owns_port() {
  # A first attempt that failed leaves its own preparation page running for the retry.
  [[ "${ELISE_FIRST_BOOT:-false}" == true || -f "$INSTALL_PENDING" ]] \
    && systemctl is-active --quiet elise-preparation.service
}
if [[ "$ELISE_FRESH_INSTALL" == true ]] \
  && ss -H -ltn "sport = :80" 2>/dev/null | grep -q . \
  && ! preparation_owns_port; then
  fail "le port 80 est déjà utilisé"
fi

if [[ "$ELISE_FRESH_INSTALL" == true ]]; then
  install -d -m 0755 /run/elise-preparation
fi

http_port_preflight=8080
[[ -f "$ELISE_CONFIG/elise.env" ]] && http_port_preflight="$(sed -n 's/^ELISE_HTTP_PORT=//p' "$ELISE_CONFIG/elise.env" | tail -1)"
for port in "${http_port_preflight:-8080}" 18080 8555; do
  if [[ "$port" == "${http_port_preflight:-8080}" ]] && preparation_owns_port; then
    continue
  fi
  if ss -H -ltn "sport = :$port" 2>/dev/null | grep -q . && [[ ! -L "$ELISE_ROOT/current" ]]; then
    fail "le port $port est déjà utilisé"
  fi
done

if [[ "${ELISE_SKIP_SYSTEM_PACKAGES:-false}" != true ]]; then
  progress "Installation de Docker, Tailscale et des services réseau"
  export DEBIAN_FRONTEND=noninteractive
  # A fresh Ubuntu runs unattended-upgrades right after boot: wait for its dpkg lock.
  apt=(apt-get -o DPkg::Lock::Timeout=900)
  "${apt[@]}" update -qq
  system_packages=(age ca-certificates curl gnupg avahi-daemon docker.io docker-compose-v2 nftables python3 xz-utils)
  if [[ "$ELISE_FRESH_INSTALL" == true ]]; then
    system_packages+=(python3-pil python3-qrcode fonts-dejavu-core)
  fi
  "${apt[@]}" install -y -qq "${system_packages[@]}"
  install -d -m 0755 /usr/share/keyrings
  # Both files are needed: a connection lost between or during the two downloads must not leave
  # one of them behind, or every later attempt would skip this block and never find tailscale.
  tailscale_keyring=/usr/share/keyrings/tailscale-archive-keyring.gpg
  tailscale_list=/etc/apt/sources.list.d/tailscale.list
  if [[ ! -s "$tailscale_keyring" || ! -s "$tailscale_list" ]]; then
    curl -fsSL "${CURL_RESILIENT[@]}" https://pkgs.tailscale.com/stable/ubuntu/noble.noarmor.gpg -o "$tailscale_keyring.download" \
      || fail "téléchargement de la clé Tailscale impossible"
    curl -fsSL "${CURL_RESILIENT[@]}" https://pkgs.tailscale.com/stable/ubuntu/noble.tailscale-keyring.list -o "$tailscale_list.download" \
      || { rm -f -- "$tailscale_keyring.download"; fail "téléchargement du dépôt Tailscale impossible"; }
    mv "$tailscale_keyring.download" "$tailscale_keyring"
    mv "$tailscale_list.download" "$tailscale_list"
    "${apt[@]}" update -qq
  fi
  "${apt[@]}" install -y -qq tailscale
fi
systemctl enable --now docker tailscaled avahi-daemon

if ! command -v cosign >/dev/null; then
  progress "Installation de l’outil de vérification des signatures"
  cosign_arch="$(dpkg --print-architecture)"
  case "$cosign_arch" in
    amd64) cosign_sha256=783b5d6c74105401c63946c68d9b2a4e1aab3c8abce043e06b8510b02b623ec9 ;;
    arm64) cosign_sha256=bffabe4cf183122b7de3111257a863c99e7dc6cf1093bfd7bf961de1795589b8 ;;
  esac
  curl -fsSL "${CURL_RESILIENT[@]}" "https://github.com/sigstore/cosign/releases/download/v2.5.3/cosign-linux-${cosign_arch}" -o /usr/local/bin/cosign.download \
    || fail "téléchargement de cosign impossible"
  echo "$cosign_sha256  /usr/local/bin/cosign.download" | sha256sum -c - >/dev/null \
    || { rm -f /usr/local/bin/cosign.download; fail "cosign téléchargé non valide"; }
  chmod 0755 /usr/local/bin/cosign.download
  mv /usr/local/bin/cosign.download /usr/local/bin/cosign
fi

install -d -m 0755 "$ELISE_ROOT/releases" "$ELISE_STATE/backups" "$ELISE_CONFIG"
if getent group elise-agent >/dev/null; then
  AGENT_GID="$(getent group elise-agent | cut -d: -f3)"
else
  groupadd --system elise-agent
  AGENT_GID="$(getent group elise-agent | cut -d: -f3)"
fi

work_dir="$(mktemp -d)"
previous=""
rollback_dump=""
# Set once `current` points at the new release, cleared once it is confirmed healthy:
# any exit in between, even an unexpected one, puts the previous release back.
restore_on_exit=false
containers_changed=false
cleanup() {
  if [[ "$restore_on_exit" == true ]]; then
    echo "Retour à la version précédente…" >&2
    if [[ "$containers_changed" == true ]]; then
      restore_previous || true
    else
      restore_previous_files || true
    fi
  fi
  # A dump left at this point is one the database may still need by hand.
  [[ -z "$rollback_dump" || "$containers_changed" == true ]] || rm -f -- "$rollback_dump"
  rm -rf -- "$work_dir"
  [[ -z "$docker_config_dir" ]] || rm -rf -- "$docker_config_dir"
}
trap cleanup EXIT
# A handed-over installer runs from a private temporary copy: remove it on the way out.
[[ "${ELISE_INSTALLER_HANDOFF:-false}" != true || "$0" != /tmp/* ]] || rm -f -- "$0"
if [[ -n "$SOURCE_DIR" ]]; then
  VERSION="${ELISE_VERSION:-dev}"
  mkdir -p "$work_dir/runtime"
  cp -a "$SOURCE_DIR/." "$work_dir/runtime/"
else
  [[ "$VERSION" != __ELISE_VERSION__ ]] || VERSION="$(github_release latest | python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])')"
  asset="elise-runtime-${VERSION}.tar.gz"
  progress "Téléchargement d’Élise OS ${VERSION}"
  release_json="$work_dir/release.json"
  github_release "tags/$VERSION" > "$release_json"
  python3 - "$release_json" "$VERSION" <<'PY'
import json, sys
release = json.load(open(sys.argv[1], encoding='utf-8'))
if release.get('tag_name') != sys.argv[2] or release.get('draft') or release.get('prerelease'):
    raise SystemExit('La release demandée n’est pas une version stable publiée')
PY
  download_release_asset "$release_json" "$asset" "$work_dir/$asset"
  download_release_asset "$release_json" "$asset.sha256" "$work_dir/$asset.sha256"
  download_release_asset "$release_json" "$asset.sigstore.json" "$work_dir/$asset.sigstore.json"
  (cd "$work_dir" && sha256sum -c "$asset.sha256") || fail "archive Élise non valide"
  cosign verify-blob "$work_dir/$asset" --bundle "$work_dir/$asset.sigstore.json" \
    --certificate-identity-regexp "^https://github.com/${REPOSITORY}/.github/workflows/release.yml@refs/heads/main$" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com >/dev/null \
    || fail "signature de l’archive Élise non valide"
  mkdir "$work_dir/runtime"
  tar -xzf "$work_dir/$asset" -C "$work_dir/runtime"
  # An update started from the app runs the installer of the release already in place, whose
  # list of host files predates this release (v0.1.17 never installed the Zigbee agent).
  # Hand over to the installer that ships with the verified archive, once, keeping the lock.
  # Piped into bash (the documented `curl | sudo bash`), there is no script file to compare.
  new_installer="$work_dir/runtime/install/install-elise.sh"
  if [[ "${ELISE_INSTALLER_HANDOFF:-false}" != true && -f "$new_installer" ]] \
    && ! cmp -s "$new_installer" "${BASH_SOURCE[0]:-/dev/null}"; then
    handoff="$(mktemp)"
    install -m 0700 "$new_installer" "$handoff"
    rm -rf -- "$work_dir"
    trap - EXIT
    echo "→ Passage à l’installateur d’Élise OS ${VERSION}"
    ELISE_INSTALLER_HANDOFF=true ELISE_UPDATE_LOCK_HELD=true ELISE_VERSION="$VERSION" exec "$handoff"
  fi
fi

# Docker Compose prefers this variable to elise.env. `elise update` passes it as a placeholder,
# and a rollback must report the previous version: from here on elise.env is the only source.
unset ELISE_VERSION

if [[ "$VERSION" != dev ]]; then
  [[ -n "${release_json:-}" ]] || {
    release_json="$work_dir/release.json"
    github_release "tags/$VERSION" > "$release_json"
    python3 - "$release_json" "$VERSION" <<'PY'
import json, sys
release = json.load(open(sys.argv[1], encoding='utf-8'))
if release.get('tag_name') != sys.argv[2] or release.get('draft') or release.get('prerelease'):
    raise SystemExit('La release demandée n’est pas une version stable publiée')
PY
  }
  download_release_asset "$release_json" release-manifest.json "$work_dir/release-manifest.json"
  download_release_asset "$release_json" release-manifest.json.sha256 "$work_dir/release-manifest.json.sha256"
  download_release_asset "$release_json" release-manifest.json.sigstore.json "$work_dir/release-manifest.json.sigstore.json"
  (cd "$work_dir" && sha256sum -c release-manifest.json.sha256) || fail "manifeste de version non valide"
  cosign verify-blob "$work_dir/release-manifest.json" --bundle "$work_dir/release-manifest.json.sigstore.json" \
    --certificate-identity-regexp "^https://github.com/${REPOSITORY}/.github/workflows/release.yml@refs/heads/main$" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com >/dev/null \
    || fail "signature du manifeste non valide"
fi

installed_version=""
# No settings file on a first installation: reading it would stop the installer without a word.
[[ ! -f "$ELISE_CONFIG/elise.env" ]] \
  || installed_version="$(sed -n 's/^ELISE_VERSION=//p' "$ELISE_CONFIG/elise.env" | tail -1)"
if [[ "$VERSION" != dev && "$installed_version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+ && "${ELISE_ALLOW_DOWNGRADE:-false}" != true ]]; then
  # An older release may not understand a database migrated by a newer one.
  python3 - "$installed_version" "$VERSION" <<'PY' || fail "Élise OS $installed_version est plus récente que $VERSION ; retour arrière refusé"
import re, sys
def key(value):
    major, minor, patch, suffix = re.match(r"^v(\d+)\.(\d+)\.(\d+)(?:-(.*))?$", value).groups()
    return (int(major), int(minor), int(patch), suffix or "~stable")
raise SystemExit(0 if key(sys.argv[2]) >= key(sys.argv[1]) else 1)
PY
fi

release_dir="$ELISE_ROOT/releases/$VERSION"
if [[ -d "$release_dir" && "$(readlink -f "$ELISE_ROOT/current" 2>/dev/null)" != "$(readlink -f "$release_dir")" ]]; then
  # Left by an earlier attempt: install what was just verified, not what is on disk.
  rm -rf -- "$release_dir"
fi
if [[ ! -d "$release_dir" ]]; then
  mv "$work_dir/runtime" "$release_dir"
fi
# readlink -f resolves a missing link to its own path: only a real link is a previous install.
# A release left by a failed first attempt was never confirmed: there is nothing to go back to.
if [[ "$ELISE_FRESH_INSTALL" != true && -L "$ELISE_ROOT/current" && -d "$ELISE_ROOT/current" ]]; then
  previous="$(readlink -f "$ELISE_ROOT/current")"
fi
previous_env="$ELISE_STATE/previous.env"
[[ -f "$ELISE_CONFIG/elise.env" ]] && cp "$ELISE_CONFIG/elise.env" "$previous_env"
if [[ -n "$previous" ]]; then
  old_compose=(docker compose --project-name elise-os --env-file "$previous_env" -f "$previous/compose.yaml" -f "$previous/compose.release.yaml")
  [[ "$(dpkg --print-architecture)" == arm64 ]] && old_compose+=(-f "$previous/compose.raspberry.yaml" -f "$previous/compose.raspberry.release.yaml")
  rollback_dump="$(mktemp "$ELISE_STATE/rollback-XXXXXXXX.dump")"
  chmod 600 "$rollback_dump"
  progress "Sauvegarde de sécurité avant la mise à jour"
  "${old_compose[@]}" up -d --wait postgres >/dev/null \
    || { rm -f -- "$rollback_dump"; fail "la base de la version installée ne démarre pas"; }
  "${old_compose[@]}" exec -T postgres pg_dump -U elise --format=custom elise > "$rollback_dump" \
    || { rm -f -- "$rollback_dump"; fail "impossible de sauvegarder la base avant la mise à jour"; }
fi
[[ "$ELISE_FRESH_INSTALL" != true ]] || touch "$INSTALL_PENDING"
ln -sfn "$release_dir" "$ELISE_ROOT/current"
[[ -z "$previous" ]] || restore_on_exit=true

# Host files of this release: installed below and checked before the update is confirmed.
HOST_FILES="$(cat <<'FILES'
0755 appliance/elise-update-agent.py /usr/lib/elise/elise-update-agent.py
0755 install/elise /usr/local/bin/elise
0644 appliance/systemd/elise-update-agent.service /etc/systemd/system/
0755 appliance/remote-access-agent.py /usr/lib/elise/remote-access-agent.py
0644 appliance/systemd/elise-remote-access-agent.service /etc/systemd/system/
0755 appliance/elise-tailscale-firewall.sh /usr/lib/elise/elise-tailscale-firewall.sh
0644 appliance/systemd/elise-tailscale-firewall.service /etc/systemd/system/
0755 appliance/elise-screen-setup.sh /usr/lib/elise/elise-screen-setup
0644 appliance/systemd/elise-screen-setup.service /etc/systemd/system/
0644 appliance/systemd/elise-screen-setup.timer /etc/systemd/system/
0755 appliance/elise-zigbee-setup.sh /usr/lib/elise/elise-zigbee-setup
0755 appliance/elise-zigbee-agent.py /usr/lib/elise/elise-zigbee-agent.py
0644 appliance/elise-zigbee-adapters.json /usr/lib/elise/elise-zigbee-adapters.json
0644 appliance/systemd/elise-zigbee-agent.service /etc/systemd/system/
0644 appliance/systemd/elise-zigbee-setup.service /etc/systemd/system/
0755 appliance/elise-health-agent.py /usr/lib/elise/elise-health-agent.py
0755 appliance/elise-backup.sh /usr/lib/elise/elise-backup.sh
0644 appliance/systemd/elise-health-agent.service /etc/systemd/system/
0644 appliance/systemd/elise-backup.service /etc/systemd/system/
0644 appliance/systemd/elise-backup.timer /etc/systemd/system/
0644 appliance/udev/90-elise-zigbee.rules /etc/udev/rules.d/
0644 appliance/elise_install_state.py /usr/lib/elise/elise_install_state.py
0644 appliance/elise_install_texts.py /usr/lib/elise/elise_install_texts.py
0644 appliance/elise_language.py /usr/lib/elise/elise_language.py
0755 appliance/elise-install-screen.py /usr/lib/elise/elise-install-screen.py
0644 appliance/systemd/elise-install-screen.service /etc/systemd/system/
0755 appliance/elise-preparation.py /usr/lib/elise/elise-preparation.py
0644 appliance/systemd/elise-preparation.service /etc/systemd/system/
FILES
)"

# install-screen.sh runs only once: afterwards the TV files must follow each release too.
update_screen_files() {
  local source="$1" host="${2:-/usr/lib/elise}"
  [[ -f "$host/elise-screen-agent.py" ]] || return 0
  [[ ! -f "$source/appliance/elise-screen-agent.py" ]] \
    || install -m 0755 "$source/appliance/elise-screen-agent.py" "$host/elise-screen-agent.py"
  [[ ! -f "$source/appliance/elise-screen-session.sh" ]] \
    || install -m 0755 "$source/appliance/elise-screen-session.sh" "$host/elise-screen-session"
}

install_host_files() {
  local source="$1" mode from to
  # This installer copies another release's files: only what keeps updates working is required,
  # so a release that drops or renames a component can still be installed (or rolled back to).
  [[ -f "$source/appliance/elise-update-agent.py" && -f "$source/install/elise" ]] || return 1
  install -d -m 0755 /usr/lib/elise
  while read -r mode from to; do
    if [[ -f "$source/$from" ]]; then
      install -m "$mode" "$source/$from" "$to"
    else
      echo "Absent de $(basename "$source") : $from" >&2
    fi
  done <<<"$HOST_FILES"
  update_screen_files "$source"
  udevadm control --reload-rules 2>/dev/null || true
}

# A USB Zigbee key unplugged during an update must not cancel it: Docker refuses to create a
# container whose device is missing. Zigbee2MQTT then stays stopped while the rest of the stack
# starts, and elise-zigbee-setup (started by udev) runs it again when the key is plugged back in.
zigbee_key_unplugged() {
  local adapter
  adapter="$(sed -n 's/^ZIGBEE_ADAPTER=//p' "$1" 2>/dev/null | tail -n 1)"
  [[ -n "$adapter" && "$adapter" != /dev/null && "$adapter" != tcp://* && ! -e "$adapter" ]]
}

restore_previous_files() {
  restore_on_exit=false
  [[ -n "$previous" ]] || return 0
  ln -sfn "$previous" "$ELISE_ROOT/current"
  cp "$previous_env" "$ELISE_CONFIG/elise.env"
  # The agents and units must match the release that runs again.
  install_host_files "$previous" || echo "Les fichiers système de $previous doivent être vérifiés." >&2
  systemctl daemon-reload || true
  systemctl restart elise-tailscale-firewall.service || true
}

restore_previous() {
  restore_previous_files
  [[ -n "$previous" ]] || return 0
  # An unexpected exit can leave the new containers running: they must not write to the database.
  "${old_compose[@]}" stop api worker || true
  # `up` alone returns before PostgreSQL accepts connections, and the restore would fail.
  "${old_compose[@]}" up -d --wait postgres || true
  if [[ -n "$rollback_dump" && -s "$rollback_dump" ]]; then
    if "$release_dir/scripts/restore-database.sh" "${old_compose[@]}" < "$rollback_dump"; then
      # The dump holds the family's data in clear: keep it only while it is still needed.
      rm -f -- "$rollback_dump"
      rollback_dump=""
    else
      echo "La restauration de la base doit être vérifiée manuellement : $rollback_dump" >&2
    fi
  fi
  local old_up=(up -d)
  ! zigbee_key_unplugged "$previous_env" || old_up+=(--scale zigbee2mqtt=0)
  "${old_compose[@]}" "${old_up[@]}"
}

install_host_files "$release_dir"
printf 'ELISE_AGENT_GID=%s\n' "$AGENT_GID" > "$ELISE_CONFIG/agent.env"

if [[ ! -f "$ELISE_CONFIG/elise.env" ]]; then
  cp "$release_dir/.env.example" "$ELISE_CONFIG/elise.env"
fi
sed -i "s/^ELISE_VERSION=.*/ELISE_VERSION=$VERSION/" "$ELISE_CONFIG/elise.env"
sed -i "s/^ELISE_AGENT_GID=.*/ELISE_AGENT_GID=$AGENT_GID/" "$ELISE_CONFIG/elise.env"
hostname_value="$(hostname -s | tr '[:upper:]_' '[:lower:]-' | tr -cd 'a-z0-9-')"
http_port="$(sed -n 's/^ELISE_HTTP_PORT=//p' "$ELISE_CONFIG/elise.env" | tail -1)"
local_suffix=":${http_port:-8080}"
[[ "${http_port:-8080}" == 80 ]] && local_suffix=""
sed -i "s|^ELISE_LOCAL_URL=.*|ELISE_LOCAL_URL=http://${hostname_value:-elise}.local${local_suffix}|" "$ELISE_CONFIG/elise.env"
if [[ -f "$work_dir/release-manifest.json" ]]; then
  sed -i '/^ELISE_.*_IMAGE=/d' "$ELISE_CONFIG/elise.env"
  python3 - "$work_dir/release-manifest.json" "$ELISE_CONFIG/elise.env" "$VERSION" <<'PY'
import json, re, sys
manifest = json.load(open(sys.argv[1], encoding="utf-8"))
if manifest.get("version") != sys.argv[3]:
    raise SystemExit("Le manifeste ne correspond pas à cette version d’Élise")
with open(sys.argv[2], "a", encoding="utf-8") as output:
    for name, image in manifest.get("images", {}).items():
        if not re.fullmatch(r"[a-z0-9]+", name) or not re.fullmatch(r"sha256:[a-f0-9]{64}", image["digest"]):
            raise SystemExit("Image de version invalide")
        output.write(f"ELISE_{name.upper()}_IMAGE={image['name']}@{image['digest']}\n")
PY
fi

systemctl daemon-reload
if [[ "$ELISE_FRESH_INSTALL" == true ]]; then
  # Do not enable either temporary service at boot on a generic Ubuntu host. The installer owns
  # their complete lifetime; the resident LightDM screen can be installed independently later.
  systemctl disable elise-preparation.service elise-install-screen.service 2>/dev/null || true
  systemctl start elise-preparation.service
  if /usr/lib/elise/elise-install-screen.py --detect-display; then
    systemctl start elise-install-screen.service
    installation_tv_started=true
  else
    echo "→ Aucun écran détecté ; installation sans affichage TV"
  fi
fi
systemctl enable --now elise-remote-access-agent.service elise-update-agent.service elise-tailscale-firewall.service
systemctl daemon-reload
systemctl enable --now elise-health-agent.service elise-backup.timer
# A oneshot unit already active is not run again by `enable --now`: apply this release's rules.
systemctl restart elise-tailscale-firewall.service
[[ ! -f /etc/systemd/system/elise-zigbee-setup.service ]] || systemctl enable elise-zigbee-setup.service
[[ ! -f /etc/systemd/system/elise-zigbee-agent.service ]] || systemctl enable --now elise-zigbee-agent.service

progress "Détection des équipements Zigbee"
"$release_dir/scripts/detect-zigbee-adapter.sh" --write-env "$ELISE_CONFIG/elise.env" || true

compose=(docker compose --project-name elise-os --env-file "$ELISE_CONFIG/elise.env" -f "$release_dir/compose.yaml" -f "$release_dir/compose.release.yaml")
if [[ "$(dpkg --print-architecture)" == arm64 ]]; then
  compose+=(-f "$release_dir/compose.raspberry.yaml" -f "$release_dir/compose.raspberry.release.yaml")
fi
if [[ "$VERSION" == dev ]]; then
  compose=(docker compose --project-name elise-os --env-file "$ELISE_CONFIG/elise.env" -f "$release_dir/compose.yaml")
  if [[ "$(dpkg --print-architecture)" == arm64 ]]; then
    compose+=(-f "$release_dir/compose.raspberry.yaml")
  fi
elif [[ -n "$GITHUB_TOKEN" ]]; then
  docker_config_dir="$(mktemp -d "$ELISE_STATE/docker-auth-XXXXXXXX")"
  chmod 700 "$docker_config_dir"
  printf '%s' "$GITHUB_TOKEN" | DOCKER_CONFIG="$docker_config_dir" docker login ghcr.io \
    --username "$GITHUB_USERNAME" --password-stdin >/dev/null \
    || fail "authentification GHCR impossible avec le compte bot"
  export DOCKER_CONFIG="$docker_config_dir"
fi
stack_up=(up -d)
if zigbee_key_unplugged "$ELISE_CONFIG/elise.env"; then
  echo "→ Clé Zigbee débranchée : Zigbee repartira dès qu’elle sera rebranchée"
  stack_up+=(--scale zigbee2mqtt=0)
fi
if [[ "$VERSION" == dev ]]; then
  progress "Construction des composants Élise"
  containers_changed=true
  pull_or_build=("${stack_up[@]}" --build)
else
  progress "Téléchargement des composants Élise"
  pull_or_build=(pull)
fi
# A dropped connection to the registry (EOF, reset) is common on home networks:
# try again, Docker keeps the layers already downloaded.
pull_attempt=1
until "${compose[@]}" "${pull_or_build[@]}"; do
  discard_damaged_downloads
  if [[ "$VERSION" == dev || "$pull_attempt" -ge 4 ]]; then
    # The exit handler puts the previous release back; its containers never stopped.
    # A mini PC starting for the first time has no command to run again: it retries alone.
    [[ "${ELISE_FIRST_BOOT:-false}" != true ]] || fail "le téléchargement a été interrompu"
    fail "le téléchargement a été interrompu ; relancez la même commande"
  fi
  printf 'Téléchargement interrompu, nouvel essai dans %s s…\n' "$((pull_attempt * 15))"
  sleep "$((pull_attempt * 15))"
  pull_attempt=$((pull_attempt + 1))
done
progress "Démarrage et vérification d’Élise"
if [[ "${ELISE_FIRST_BOOT:-false}" == true || "$ELISE_FRESH_INSTALL" == true ]]; then
  systemctl stop elise-preparation.service || true
fi
# Compose renames a container to <id>_<name> while recreating it; an interrupted
# run leaves that copy behind and the next `up` fails on a name conflict.
docker ps -a --format '{{.Names}}' \
  | grep -E '^[0-9a-f]{12}_elise-os-' \
  | xargs -r docker rm -f >/dev/null || true
containers_changed=true
if ! "${compose[@]}" "${stack_up[@]}"; then
  "${compose[@]}" down || true
  restore_previous
  fail "le démarrage a échoué ; la version précédente a été restaurée"
fi

host_files_current() {
  local mode from to
  while read -r mode from to; do
    [[ -f "$release_dir/$from" ]] || continue
    [[ "$to" == */ ]] && to="$to$(basename "$from")"
    cmp -s "$release_dir/$from" "$to" || { echo "Fichier système non à jour : $to" >&2; return 1; }
  done <<<"$HOST_FILES"
  # The app manages the Zigbee key through this agent: a release that ships it needs it running.
  [[ ! -f "$release_dir/appliance/systemd/elise-zigbee-agent.service" ]] \
    || systemctl is-active --quiet elise-zigbee-agent.service \
    || { echo "L’agent Zigbee ne fonctionne pas." >&2; return 1; }
}
release_healthy() {
  local health
  health="$(curl --fail --silent --max-time 10 "http://127.0.0.1:${http_port:-8080}/api/v1/system/health")" || return 1
  [[ "$VERSION" == dev ]] && return 0
  # The API reports its own ELISE_VERSION: only the new containers answer with it.
  python3 -c 'import json, sys; raise SystemExit(0 if json.loads(sys.argv[1]).get("version") == sys.argv[2] else 1)' \
    "$health" "$VERSION"
}
deadline=$((SECONDS + 300))
until release_healthy; do
  if (( SECONDS >= deadline )); then
    "${compose[@]}" down || true
    restore_previous
    fail "les contrôles de santé ont échoué ; retour à la version précédente"
  fi
  sleep 3
done

# A release whose host files did not land (an older installer, a failed copy) is not installed.
host_attempt=0
until host_files_current; do
  host_attempt=$((host_attempt + 1))
  if (( host_attempt >= 10 )); then
    "${compose[@]}" down || true
    restore_previous
    fail "les fichiers système de $VERSION ne sont pas installés ; retour à la version précédente"
  fi
  sleep 3
done

restore_on_exit=false
rm -f -- "$INSTALL_PENDING"
if [[ -n "$rollback_dump" ]]; then rm -f -- "$rollback_dump"; fi
rollback_dump=""

# The new release is confirmed: housekeeping below must never turn this success into a failure.
set +e

progress "Nettoyage des anciennes versions"
for old_release in "$ELISE_ROOT"/releases/*; do
  [[ -d "$old_release" ]] || continue
  old_release="$(readlink -f "$old_release")"
  [[ "$old_release" == "$(readlink -f "$release_dir")" || "$old_release" == "${previous:-}" ]] && continue
  rm -rf -- "$old_release"
done
# Images of older releases lose their tag once replaced; running containers keep theirs.
docker image prune --force >/dev/null 2>&1 || true

# The host's Avahi announces Élise reliably; the app checks the identity over HTTP.
# Avahi reads the file as soon as it appears: write it aside, then rename it in place.
if [[ -f "$release_dir/appliance/avahi/elise.service" ]]; then
  install -d -m 0755 /etc/avahi/services
  sed "s/@PORT@/${http_port:-8080}/g" "$release_dir/appliance/avahi/elise.service" > /etc/avahi/services/elise.tmp \
    && chmod 0644 /etc/avahi/services/elise.tmp \
    && mv /etc/avahi/services/elise.tmp /etc/avahi/services/elise.service
fi

# Confirms the coordinator driver, trying each family when the USB name is generic.
systemctl start --no-block elise-zigbee-setup.service || true

if [[ "$(sed -n 's/^ELISE_SCREEN_ENABLED=//p' "$ELISE_CONFIG/elise.env" | tail -1)" == true ]]; then
  progress "Planification de l’écran et de Jitsi"
  [[ ! -f /etc/systemd/system/elise-screen-setup.timer ]] || systemctl enable --now elise-screen-setup.timer
  # Do not block the core installation if private-network pairing still awaits the user.
  systemctl start --no-block elise-screen-setup.service || true
else
  systemctl disable --now elise-screen-setup.timer 2>/dev/null || true
fi

# Agents keep running their old code until restarted; their sockets survive it.
systemctl try-restart elise-remote-access-agent.service || true
systemctl try-restart elise-zigbee-agent.service || true
systemctl try-restart elise-health-agent.service || true
systemctl try-restart elise-screen-agent.service || true
if [[ "${ELISE_UPDATE_LOCK_HELD:-false}" != true ]]; then
  # A manual `elise update`; the dashboard's runner restarts the update agent itself.
  systemctl try-restart elise-update-agent.service || true
fi

progress "Élise est prête"
echo "✓ Ouvrez http://${hostname_value:-elise}.local${local_suffix}"
echo "  L’accès privé Tailscale se configure dans l’assistant ou dans Réglages."
if [[ "${ELISE_FIRST_BOOT:-false}" == true ]]; then
  # An Élise box: the TV keeps the ready screen, with the QR code for the app, after a restart
  # too. It leaves by itself once the resident screen takes the TV over.
  systemctl disable --now elise-preparation.service 2>/dev/null || true
  systemctl enable elise-install-screen.service 2>/dev/null || true
elif [[ "$ELISE_FRESH_INSTALL" == true ]]; then
  # A generic Ubuntu host: leave the success screen visible briefly, then restore the text
  # console. install-screen.sh also stops it before LightDM when resident-screen setup wins.
  [[ "$installation_tv_started" != true ]] || sleep "${ELISE_INSTALL_SCREEN_READY_SECONDS:-5}"
  systemctl disable --now elise-install-screen.service elise-preparation.service 2>/dev/null || true
fi
