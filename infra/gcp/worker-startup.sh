#!/bin/bash
# Startup script for the worker VM (Container-Optimized OS). Runs on every boot:
# mounts the persistent disk, fetches secrets into a tmpfs env file, (re)starts the worker container.
set -euo pipefail
MD=http://metadata.google.internal/computeMetadata/v1
md() { curl -sf -H "Metadata-Flavor: Google" "$MD/$1"; }

PROJECT=$(md project/project-id)
IMAGE=$(md instance/attributes/devmemory-image)
REGISTRY=${IMAGE%%/*}

# 1. Persistent disk for Blackboard (Irys) state: format once, then mount.
DEV=/dev/disk/by-id/google-devmemory-data
MNT=/mnt/disks/devmemory
mkdir -p "$MNT"
blkid "$DEV" >/dev/null 2>&1 || mkfs.ext4 -m 0 -E lazy_itable_init=0,lazy_journal_init=0,discard "$DEV"
mountpoint -q "$MNT" || mount -o discard,defaults "$DEV" "$MNT"
mkdir -p "$MNT/irys"
chown -R 1000:1000 "$MNT" # the container runs as the unprivileged "node" user (uid 1000)

# 2. Secrets from Secret Manager (VM service account), written only to tmpfs and removed after start.
TOKEN=$(md instance/service-accounts/default/token | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
secret() {
  curl -sf -H "Authorization: Bearer $TOKEN" "https://secretmanager.googleapis.com/v1/projects/$PROJECT/secrets/$1/versions/latest:access" |
    sed -n 's/.*"data": *"\([^"]*\)".*/\1/p' | base64 -d
}
install -d -m 700 /run/devmemory
ENVFILE=/run/devmemory/worker.env
umask 077
{
  echo "DATABASE_URL_SYSTEM=$(secret devmemory-database-url-system)"
  echo "DATABASE_URL_APP=$(secret devmemory-database-url-app)"
  echo "DEVMEMORY_ENCRYPTION_KEY=$(secret devmemory-encryption-key)"
  md instance/attributes/devmemory-env || true # non-secret settings, one KEY=VALUE per line
} >"$ENVFILE"

# 3. Pull and run.
export HOME=/var/lib/devmemory
mkdir -p "$HOME"
docker-credential-gcr configure-docker --registries="$REGISTRY"
docker pull "$IMAGE"
docker rm -f devmemory-worker >/dev/null 2>&1 || true
docker run -d --name devmemory-worker --restart=always --env-file "$ENVFILE" -v "$MNT:/app/data" --log-driver=gcplogs "$IMAGE"
rm -f "$ENVFILE"
