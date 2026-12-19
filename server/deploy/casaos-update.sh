#!/usr/bin/env bash
# Run on the CasaOS host as the account that manages catatan-kelas.
set -euo pipefail

base=/DATA/AppData
repo=$base/rekap-kas-src
live=$base/website-kedua
state=$base/rekap-kas-deployed
container=catatan-kelas

exec 9>"$base/rekap-kas-update.lock"
flock -n 9 || exit 0

git -C "$repo" fetch origin main
target=$(git -C "$repo" rev-parse FETCH_HEAD)
previous=67e8427
if [[ -f "$state" ]]; then
  previous=$(cat "$state")
fi
[[ "$previous" != "$target" ]] || exit 0
git -C "$repo" merge-base --is-ancestor "$previous" "$target"

stage=$(mktemp -d)
restart=false
copying=false
cleanup() {
  if "$copying"; then
    echo "Deploy gagal. Memulihkan berkas aplikasi dari $backup." >&2
    docker stop "$container" >/dev/null 2>&1 || true
    rsync -a --from0 --files-from="$stage/changed" "$backup/" "$live/" || true
    while IFS= read -r -d '' path; do
      if [[ ! -e "$backup/$path" && ! -L "$backup/$path" ]]; then
        rm -f -- "$live/$path"
      fi
    done < "$stage/changed"
  fi
  if "$restart"; then
    docker start "$container" >/dev/null || true
  fi
  rm -rf -- "$stage"
}
trap cleanup EXIT

# Changes to deployment configuration and deletions are reviewed on the host.
git -C "$repo" diff --quiet "$previous" "$target" -- Dockerfile docker-compose.yml
git -C "$repo" diff --quiet --diff-filter=D --no-renames "$previous" "$target" -- public server
git -C "$repo" diff --name-only -z --no-renames "$previous" "$target" -- public server > "$stage/changed"

if [[ -s "$stage/changed" ]]; then
  while IFS= read -r -d '' path; do
    case "/$path/" in
      */data/*|*/backups/*|*/uploads/*|*/node_modules/*|*/.env*|*/cookies.txt/*|*.db*/*|*.sqlite*/*)
        echo "Berkas data atau konfigurasi lokal terdeteksi: $path" >&2
        exit 1
        ;;
    esac
    [[ "$(git -C "$repo" cat-file -t "$target:$path")" == blob ]]
    [[ "$(git -C "$repo" ls-tree "$target" -- "$path" | cut -d' ' -f1)" == 100644 ||
       "$(git -C "$repo" ls-tree "$target" -- "$path" | cut -d' ' -f1)" == 100755 ]]
    mkdir -p "$stage/source/${path%/*}"
    git -C "$repo" show "$target:$path" > "$stage/source/$path"
  done < "$stage/changed"

  backup=$(mktemp -d "$base/rekap-kas-release-backup.XXXXXX")
  docker stop "$container" >/dev/null
  restart=true
  while IFS= read -r -d '' path; do
    if [[ -e "$live/$path" || -L "$live/$path" ]]; then
      mkdir -p "$backup/${path%/*}"
      cp -a -- "$live/$path" "$backup/$path"
    fi
  done < "$stage/changed"

  copying=true
  rsync -a --from0 --files-from="$stage/changed" "$stage/source/" "$live/"
  docker start "$container" >/dev/null

  ready=false
  for attempt in {1..30}; do
    if curl -fsS --max-time 5 http://127.0.0.1:889/rekap-keuangan >/dev/null 2>&1; then
      ready=true
      break
    fi
    sleep 2
  done
  "$ready"
fi

printf '%s\n' "$target" > "$state.next"
mv -f -- "$state.next" "$state"
copying=false
restart=false
echo "CasaOS aktif pada $target"
