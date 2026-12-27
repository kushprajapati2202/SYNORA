#!/usr/bin/env bash
# Build, migrate and deploy a release. Re-run for every release.
#
#   bash infra/gcp/deploy.sh            # tag = timestamp
#   TAG=v1.2.0 bash infra/gcp/deploy.sh
#
# Layout (one domain, one HTTPS load balancer):
#   https://$DOMAIN/api/* /mcp /oauth/* /.well-known/* /webhooks/* /health*  → Cloud Run devmemory-api
#   https://$DOMAIN/*                                                       → Cloud Run devmemory-web
#   worker (outbox, change analysis, single Irys writer)                    → Compute Engine VM + persistent disk
# Cloud Run services accept traffic only from the load balancer (ingress internal-and-cloud-load-balancing),
# which is what makes TRUST_PROXY=2 (client IP from X-Forwarded-For) safe.
set -euo pipefail
cd "$(dirname "$0")"
source ./config.env
gcloud config set project "$PROJECT_ID" >/dev/null
ROOT=$(cd ../.. && pwd)
TAG=${TAG:-$(date -u +%Y%m%d-%H%M%S)}
REPO="$REGION-docker.pkg.dev/$PROJECT_ID/devmemory"
NET=devmemory-vpc
SUBNET=devmemory-subnet
URL="https://$DOMAIN"
exists() { "$@" >/dev/null 2>&1; }
say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
sa() { echo "$1@$PROJECT_ID.iam.gserviceaccount.com"; }

say "Building images ($TAG) with Cloud Build"
gcloud builds submit "$ROOT" --config "$ROOT/infra/gcp/cloudbuild.yaml" --substitutions "_REGION=$REGION,_TAG=$TAG"

VPC_FLAGS=(--network "$NET" --subnet "$SUBNET" --vpc-egress private-ranges-only)
SECRETS_DB="DATABASE_URL_SYSTEM=devmemory-database-url-system:latest,DATABASE_URL_APP=devmemory-database-url-app:latest"

say "Running database migrations"
gcloud run jobs deploy devmemory-migrate --image "$REPO/migrate:$TAG" --region "$REGION" --service-account "$(sa devmemory-migrate)" \
  "${VPC_FLAGS[@]}" --set-secrets "DATABASE_URL_SYSTEM=devmemory-database-url-system:latest,DEVMEMORY_APP_DB_PASSWORD=devmemory-db-app-password:latest" \
  --max-retries 0 --task-timeout 600 --execute-now --wait

REDIS_ENV=""
if [[ "$ENABLE_REDIS" == "true" ]]; then
  REDIS_HOST=$(gcloud redis instances describe devmemory-redis --region "$REGION" --format='value(host)')
  REDIS_ENV=",REDIS_URL=redis://$REDIS_HOST:6379"
fi
COMMON_ENV="PUBLIC_API_URL=$URL,WEB_ORIGIN=$URL,COOKIE_SECURE=true,DEVMEMORY_ALLOW_LOCAL_REPOS=false,GITLAB_ALLOWED_HOSTS=${GITLAB_ALLOWED_HOSTS//,/;},LOG_LEVEL=info"
# Optional one-click demo sign-in (public demos / judging only): DEMO_EMAIL in config.env.
[[ -n "${DEMO_EMAIL:-}" ]] && COMMON_ENV="$COMMON_ENV,DEVMEMORY_DEMO_EMAIL=$DEMO_EMAIL"
# Optional Gemini on Vertex AI (AI_PROVIDER=vertex in config.env; setup.sh grants the role).
API_AI_ENV=""
WORKER_AI_ENV=""
if [[ "${AI_PROVIDER:-}" == "vertex" ]]; then
  AI_BASE="DEVMEMORY_AI_PROVIDER=vertex,GOOGLE_CLOUD_PROJECT=$PROJECT_ID,DEVMEMORY_VERTEX_LOCATION=global"
  API_AI_ENV=",$AI_BASE,DEVMEMORY_CONTEXT_RERANK=${AI_CONTEXT_RERANK:-on},DEVMEMORY_RERANK_MODEL=${AI_MODEL:-gemini-3.5-flash},DEVMEMORY_RERANK_EFFORT=low,DEVMEMORY_RERANK_TIMEOUT_MS=10000"
  WORKER_AI_ENV="$(echo "$AI_BASE,DEVMEMORY_SEMANTIC_REVIEW=${AI_SEMANTIC_REVIEW:-advisory},DEVMEMORY_SEMANTIC_MODEL=${AI_MODEL:-gemini-3.5-flash},DEVMEMORY_SEMANTIC_EFFORT=medium" | tr ',' '\n')"
fi

say "Deploying API (Cloud Run)"
gcloud run deploy devmemory-api --image "$REPO/api:$TAG" --region "$REGION" --service-account "$(sa devmemory-api)" \
  "${VPC_FLAGS[@]}" --ingress internal-and-cloud-load-balancing --allow-unauthenticated \
  --min-instances 1 --max-instances 10 --cpu 1 --memory 1Gi --concurrency 80 \
  --set-env-vars "^|^$(echo "$COMMON_ENV,TRUST_PROXY=2,IRYS_ADAPTER=disabled$REDIS_ENV$API_AI_ENV" | tr ',' '|' | tr ';' ',')" \
  --set-secrets "$SECRETS_DB,DEVMEMORY_ENCRYPTION_KEY=devmemory-encryption-key:latest,GITHUB_WEBHOOK_SECRET=devmemory-github-webhook-secret:latest"

say "Deploying dashboard (Cloud Run)"
gcloud run deploy devmemory-web --image "$REPO/web:$TAG" --region "$REGION" --service-account "$(sa devmemory-web)" \
  --ingress internal-and-cloud-load-balancing --allow-unauthenticated --min-instances 0 --max-instances 5 --cpu 1 --memory 512Mi

say "Load balancer (HTTPS, path routing, managed certificate)"
for svc in api web; do
  exists gcloud compute network-endpoint-groups describe "devmemory-$svc-neg" --region "$REGION" ||
    gcloud compute network-endpoint-groups create "devmemory-$svc-neg" --region "$REGION" --network-endpoint-type=serverless --cloud-run-service="devmemory-$svc"
  if ! exists gcloud compute backend-services describe "devmemory-$svc-backend" --global; then
    gcloud compute backend-services create "devmemory-$svc-backend" --global --load-balancing-scheme=EXTERNAL_MANAGED
    gcloud compute backend-services add-backend "devmemory-$svc-backend" --global --network-endpoint-group "devmemory-$svc-neg" --network-endpoint-group-region "$REGION"
  fi
done
if ! exists gcloud compute url-maps describe devmemory-lb --global; then
  gcloud compute url-maps create devmemory-lb --global --default-service devmemory-web-backend
  API_PATHS="/api/*,/mcp,/mcp/*,/oauth/*,/.well-known/*,/webhooks/*,/health,/health/*"
  RULES=$(echo "$API_PATHS" | tr ',' '\n' | sed 's|$|=devmemory-api-backend|' | paste -sd, -)
  gcloud compute url-maps add-path-matcher devmemory-lb --global --path-matcher-name devmemory-paths \
    --default-service devmemory-web-backend --backend-service-path-rules "$RULES" --new-hosts "$DOMAIN"
fi
exists gcloud compute ssl-certificates describe devmemory-cert --global || gcloud compute ssl-certificates create devmemory-cert --global --domains "$DOMAIN"
exists gcloud compute target-https-proxies describe devmemory-https-proxy --global ||
  gcloud compute target-https-proxies create devmemory-https-proxy --global --url-map devmemory-lb --ssl-certificates devmemory-cert
exists gcloud compute forwarding-rules describe devmemory-https --global ||
  gcloud compute forwarding-rules create devmemory-https --global --load-balancing-scheme=EXTERNAL_MANAGED --address devmemory-lb-ip --target-https-proxy devmemory-https-proxy --ports 443
# Plain HTTP only redirects to HTTPS.
if ! exists gcloud compute url-maps describe devmemory-http-redirect --global; then
  printf 'name: devmemory-http-redirect\ndefaultUrlRedirect:\n  redirectResponseCode: MOVED_PERMANENTLY_DEFAULT\n  httpsRedirect: true\n' |
    gcloud compute url-maps import devmemory-http-redirect --global --source /dev/stdin --quiet
  gcloud compute target-http-proxies create devmemory-http-proxy --global --url-map devmemory-http-redirect
  gcloud compute forwarding-rules create devmemory-http --global --load-balancing-scheme=EXTERNAL_MANAGED --address devmemory-lb-ip --target-http-proxy devmemory-http-proxy --ports 80
fi

say "Worker VM (Container-Optimized OS + persistent disk)"
WORKER_ENV=$(printf 'IRYS_ADAPTER=blackboard\nIRYS_BLACKBOARD_COMMAND=node-local\nGITLAB_ALLOWED_HOSTS=%s\nPUBLIC_API_URL=%s\nWEB_ORIGIN=%s\nLOG_LEVEL=info\n%s\n' "$GITLAB_ALLOWED_HOSTS" "$URL" "$URL" "$WORKER_AI_ENV")
META_FILE=$(mktemp)
printf '%s' "$WORKER_ENV" >"$META_FILE"
if ! exists gcloud compute instances describe devmemory-worker --zone "$ZONE"; then
  gcloud compute instances create devmemory-worker --zone "$ZONE" --machine-type "$WORKER_MACHINE" \
    --image-family cos-stable --image-project cos-cloud --subnet "$SUBNET" --no-address --tags devmemory-worker \
    --service-account "$(sa devmemory-worker)" --scopes cloud-platform \
    --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring \
    --disk "name=devmemory-worker-data,device-name=devmemory-data,mode=rw,boot=no,auto-delete=no" \
    --metadata "devmemory-image=$REPO/worker:$TAG,google-logging-enabled=true" \
    --metadata-from-file "startup-script=worker-startup.sh,devmemory-env=$META_FILE"
else
  gcloud compute instances add-metadata devmemory-worker --zone "$ZONE" --metadata "devmemory-image=$REPO/worker:$TAG" \
    --metadata-from-file "startup-script=worker-startup.sh,devmemory-env=$META_FILE"
  gcloud compute instances reset devmemory-worker --zone "$ZONE" # reruns the startup script with the new image
fi
rm -f "$META_FILE"

cat <<MSG

✅ Release $TAG deployed.
   Dashboard:   $URL
   MCP:         claude mcp add --transport http devmemory $URL/mcp
   Webhooks:    $URL/webhooks/github   $URL/webhooks/gitlab
   Check:       curl $URL/health      (the certificate can take 15–60 min after DNS points at the LB)
   Client IP:   curl $URL/health/ip   should show YOUR public IP; if not, adjust TRUST_PROXY.
MSG
