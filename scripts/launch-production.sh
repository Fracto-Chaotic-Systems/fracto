#!/bin/sh

set -eu

repository_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repository_dir"
node scripts/cold_boot_preflight.js prod
node scripts/production_release.js import
scripts/ensure_exclusive.sh prod

node scripts/windows_host_startup.js --port 3001
docker compose up -d --no-build fracto
node scripts/production_release.js ready
