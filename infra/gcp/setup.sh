#!/usr/bin/env bash
# One-time foundation for DevMemory on Google Cloud. Safe to re-run: existing resources are kept.
#
#   cp infra/gcp/config.env.example infra/gcp/config.env   # edit it
#   bash infra/gcp/setup.sh
#
# Creates: APIs, VPC + private services access, Cloud NAT, Cloud SQL (private IP only),
# Artifact Registry, Secret Manager secrets, service accounts, the worker's persistent disk,
# a global HTTPS load balancer IP and (optionally) Memorystore Redis.
set -euo pipefail
cd "$(dirname "$0")"
source ./config.env
gcloud config set project "$PROJECT_ID" >/dev/null

NET=devmemory-vpc
SUBNET=devmemory-subnet
SQL=devmemory-db
exists() { "$@" >/dev/null 2>&1; }
say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
secret() { # secret NAME VALUE  → creates the secret once; never overwrites an existing value
  if ! exists gcloud secrets describe "$1"; then
    printf '%s' "$2" | gcloud secrets create "$1" --replication-policy=automatic --data-file=- >/dev/null
    echo "  created secret $1"
  else
    echo "  secret $1 exists (kept)"
  fi
}
randpw() { openssl rand -base64 36 | tr -d '/+=' | cut -c1-32; }

say "Enabling APIs"
gcloud services enable run.googleapis.com sqladmin.googleapis.com compute.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com secretmanager.googleapis.com servicenetworking.googleapis.com iam.googleapis.com
[[ "$ENABLE_REDIS" == "true" ]] && gcloud services enable redis.googleapis.com

say "Network: VPC, subnet, private services access, Cloud NAT"
exists gcloud compute networks describe $NET || gcloud compute networks create $NET --subnet-mode=custom
exists gcloud compute networks subnets describe $SUBNET --region "$REGION" ||
  gcloud compute networks subnets create $SUBNET --network $NET --region "$REGION" --range 10.10.0.0/24 --enable-private-ip-google-access
exists gcloud compute addresses describe devmemory-psa --global ||
  gcloud compute addresses create devmemory-psa --global --purpose=VPC_PEERING --prefix-length=20 --network=$NET
gcloud services vpc-peerings connect --service=servicenetworking.googleapis.com --ranges=devmemory-psa --network=$NET 2>/dev/null ||
  gcloud services vpc-peerings update --service=servicenetworking.googleapis.com --ranges=devmemory-psa --network=$NET --force
exists gcloud compute routers describe devmemory-router --region "$REGION" || gcloud compute routers create devmemory-router --network $NET --region "$REGION"
exists gcloud compute routers nats describe devmemory-nat --router devmemory-router --region "$REGION" ||
  gcloud compute routers nats create devmemory-nat --router devmemory-router --region "$REGION" --auto-allocate-nat-external-ips --nat-all-subnet-ip-ranges
# The worker VM has no public IP; allow Google's IAP range to reach SSH for operators.
exists gcloud compute firewall-rules describe devmemory-allow-iap-ssh ||
  gcloud compute firewall-rules create devmemory-allow-iap-ssh --network $NET --allow tcp:22 --source-ranges 35.235.240.0/20 --target-tags devmemory-worker

say "Cloud SQL for PostgreSQL 16 (private IP only, backups + point-in-time recovery)"
if ! exists gcloud sql instances describe $SQL; then
  AVAIL=zonal; [[ "$SQL_HA" == "true" ]] && AVAIL=regional
  gcloud sql instances create $SQL --database-version=POSTGRES_16 --edition=ENTERPRISE --region "$REGION" --tier "$SQL_TIER" \
    --availability-type=$AVAIL --network=projects/$PROJECT_ID/global/networks/$NET --no-assign-ip \
    --backup-start-time=02:00 --enable-point-in-time-recovery --storage-auto-increase --deletion-protection
fi
exists gcloud sql databases describe devmemory --instance $SQL || gcloud sql databases create devmemory --instance $SQL
SQL_IP=$(gcloud sql instances describe $SQL --format='value(ipAddresses[0].ipAddress)')

say "Secrets"
# Owner role (runs migrations, owns tables). The restricted devmemory_app role is created by
# migration 0001 and given its password by the migrate job; it is NOT created with gcloud.
if ! exists gcloud secrets describe devmemory-db-owner-password; then
  OWNER_PW=$(randpw)
  secret devmemory-db-owner-password "$OWNER_PW"
  gcloud sql users create devmemory --instance $SQL --password "$OWNER_PW"
fi
OWNER_PW=$(gcloud secrets versions access latest --secret devmemory-db-owner-password)
secret devmemory-db-app-password "$(randpw)"
APP_PW=$(gcloud secrets versions access latest --secret devmemory-db-app-password)
secret devmemory-database-url-system "postgres://devmemory:${OWNER_PW}@${SQL_IP}:5432/devmemory?sslmode=require"
secret devmemory-database-url-app "postgres://devmemory_app:${APP_PW}@${SQL_IP}:5432/devmemory?sslmode=require"
secret devmemory-encryption-key "$(openssl rand -base64 32)"
secret devmemory-github-webhook-secret "$(randpw)"
unset OWNER_PW APP_PW

say "Artifact Registry"
exists gcloud artifacts repositories describe devmemory --location "$REGION" ||
  gcloud artifacts repositories create devmemory --repository-format=docker --location "$REGION"

say "Service accounts (least privilege)"
for sa in devmemory-api devmemory-web devmemory-worker devmemory-migrate; do
  exists gcloud iam service-accounts describe "$sa@$PROJECT_ID.iam.gserviceaccount.com" || gcloud iam service-accounts create "$sa" --display-name "$sa"
done
grant() { gcloud secrets add-iam-policy-binding "$1" --member "serviceAccount:$2@$PROJECT_ID.iam.gserviceaccount.com" --role roles/secretmanager.secretAccessor >/dev/null; }
for s in devmemory-database-url-system devmemory-database-url-app devmemory-encryption-key devmemory-github-webhook-secret; do grant $s devmemory-api; grant $s devmemory-worker; done
grant devmemory-database-url-system devmemory-migrate
grant devmemory-db-app-password devmemory-migrate
gcloud artifacts repositories add-iam-policy-binding devmemory --location "$REGION" \
  --member "serviceAccount:devmemory-worker@$PROJECT_ID.iam.gserviceaccount.com" --role roles/artifactregistry.reader >/dev/null
for r in roles/logging.logWriter roles/monitoring.metricWriter; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:devmemory-worker@$PROJECT_ID.iam.gserviceaccount.com" --role $r --condition=None >/dev/null
done
# Optional Gemini on Vertex AI (AI_PROVIDER=vertex): the API re-ranks context, the worker reviews changes.
if [[ "${AI_PROVIDER:-}" == "vertex" ]]; then
  gcloud services enable aiplatform.googleapis.com
  for sa in devmemory-api devmemory-worker; do
    gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$sa@$PROJECT_ID.iam.gserviceaccount.com" --role roles/aiplatform.user --condition=None >/dev/null
  done
fi

say "Worker persistent disk (Blackboard / Irys state)"
exists gcloud compute disks describe devmemory-worker-data --zone "$ZONE" ||
  gcloud compute disks create devmemory-worker-data --zone "$ZONE" --size "${WORKER_DISK_GB}GB" --type pd-balanced
exists gcloud compute resource-policies describe devmemory-daily-snapshot --region "$REGION" ||
  gcloud compute resource-policies create snapshot-schedule devmemory-daily-snapshot --region "$REGION" --daily-schedule --start-time 03:00 --max-retention-days 14
gcloud compute disks add-resource-policies devmemory-worker-data --zone "$ZONE" --resource-policies devmemory-daily-snapshot 2>/dev/null || true

say "Load balancer IP"
exists gcloud compute addresses describe devmemory-lb-ip --global || gcloud compute addresses create devmemory-lb-ip --global
LB_IP=$(gcloud compute addresses describe devmemory-lb-ip --global --format='value(address)')

if [[ "$ENABLE_REDIS" == "true" ]]; then
  say "Memorystore Redis (rate-limit counters)"
  exists gcloud redis instances describe devmemory-redis --region "$REGION" ||
    gcloud redis instances create devmemory-redis --region "$REGION" --tier basic --size 1 --network $NET --connect-mode PRIVATE_SERVICE_ACCESS --redis-version redis_7_2
fi

cat <<MSG

✅ Foundation ready.
   1. Point DNS:  ${DOMAIN}  A  ${LB_IP}
   2. Deploy:     bash infra/gcp/deploy.sh
MSG
