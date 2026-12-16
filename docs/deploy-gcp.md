# Deploying DevMemory on Google Cloud

This guide sets up a production DevMemory on Google Cloud and covers what to check after each release.

## Architecture

```
                        https://devmemory.example.com  (one domain)
                                     │
                     Global external HTTPS Load Balancer  ── managed TLS certificate
                      │ /api/* /mcp /oauth/* /.well-known/*        │ everything else
                      │ /webhooks/* /health*                       │
                      ▼                                            ▼
          Cloud Run: devmemory-api                      Cloud Run: devmemory-web
          (ingress: load balancer only)                 (ingress: load balancer only)
                      │ private IP (Direct VPC egress)
                      ▼
          Cloud SQL PostgreSQL 16  ◄──────────  Compute Engine VM: devmemory-worker
          (private IP, backups, PITR)            (COS, no public IP, Cloud NAT egress)
                                                 └─ persistent disk: Blackboard / Irys state
          Secret Manager: DB URLs, encryption key, webhook secret
          Optional: Memorystore Redis (shared rate-limit counters)
```

**Why the pieces are arranged this way:**
- **One load balancer, one domain.** Cookies, OAuth redirects and the MCP URL all share one origin. The API also gets the client's real IP from the load balancer, which `TRUST_PROXY=2` relies on.
- **Cloud Run ingress is restricted to the load balancer.** Without that restriction, a client could call the `run.app` URL directly and forge `X-Forwarded-For`.
- **The worker runs on a VM, not Cloud Run.** It is a long-running poll loop, and the Blackboard MCP keeps its state in local files. Cloud Run disks are ephemeral, so that state would be lost on every restart. The VM uses a persistent disk with daily snapshots. The worker also holds the single Irys-writer lock.
- **The database runs as two roles.**
  - `devmemory` owns the tables and runs migrations.
  - `devmemory_app` is restricted and subject to row-level security. It is created by migration `0001`, not by `gcloud`, so it gets no extra Cloud SQL privileges. The migrate job sets its password.
  - The API refuses to start if `DATABASE_URL_APP` could bypass row-level security.

## Prerequisites

- A Google Cloud project with billing enabled, and `gcloud` signed in with Owner or equivalent permissions on it.
- A domain whose DNS you control.
- `openssl` on the machine you run the scripts from.

## 1. Configure

```bash
cp infra/gcp/config.env.example infra/gcp/config.env
# edit PROJECT_ID, REGION, ZONE, DOMAIN (and sizes)
```

`config.env` contains no secrets. All secrets are generated into Secret Manager.

## 2. Create the foundation (once)

```bash
bash infra/gcp/setup.sh
```

This creates:
- the VPC, private services access and Cloud NAT
- Cloud SQL (private IP only, with backups and point-in-time recovery)
- Artifact Registry
- the secrets (`devmemory-database-url-*`, `devmemory-encryption-key`, `devmemory-github-webhook-secret`)
- one service account per component, each with access only to its own secrets
- the worker's persistent disk with daily snapshots
- the load balancer's static IP
- optionally, Memorystore Redis

Then add a DNS record: **`A  <DOMAIN>  →  <IP printed by setup.sh>`**.

## 3. Deploy a release (every time)

```bash
bash infra/gcp/deploy.sh            # or: TAG=v1.0.0 bash infra/gcp/deploy.sh
```

The script:
1. Builds the four images (`api`, `web`, `worker`, `migrate`) with Cloud Build, from `infra/docker/Dockerfile`.
2. Runs the migrations as a Cloud Run job.
3. Deploys the API and the dashboard.
4. Creates or updates the load balancer.
5. Creates the worker VM, or rolls it to the new image (`instances reset` reruns the startup script).

## 4. Verify

| Check | Expected |
|---|---|
| `curl https://<DOMAIN>/health` | `{"status":"ok"}` (the certificate can take 15–60 minutes after DNS points at the load balancer) |
| `curl https://<DOMAIN>/health/ip` | **Your** public IP. If it shows a Google address, the hop count is wrong: change `TRUST_PROXY` in `deploy.sh` |
| `curl -I https://<DOMAIN>-<hash>.run.app` (the Cloud Run URL) | 404/403: the service can't be reached around the load balancer |
| Sign up in the dashboard and create an organisation | Works over HTTPS, and the session cookie is `Secure` |
| `claude mcp add --transport http devmemory https://<DOMAIN>/mcp`, then `/mcp` → Authenticate | The browser shows the DevMemory consent page; after **Allow** the agent can call `list_projects` |
| Worker logs (Logs Explorer → `devmemory-worker`) | `acquired Irys writer lock`, `repository providers` |

## Operating

**Secrets:**
- To rotate the webhook secret, add a new version in Secret Manager and redeploy.
- Per-repository secrets are rotated from the dashboard (Repositories → Credentials).
- **Never change `devmemory-encryption-key`**: stored repository credentials would become unreadable, and there is no re-encryption tool yet. Keep a copy of it outside the project.

**Backups:**
- Cloud SQL has automated backups and point-in-time recovery.
- The worker disk has daily snapshots, kept for 14 days.

**Scaling:**
- The API scales on Cloud Run between 1 and 10 instances.
- With more than one API instance, set `ENABLE_REDIS=true` so rate limits are shared across instances. Cloud Armor rate-limit rules on the load balancer are a cheaper alternative for the login and OAuth endpoints.

**Worker:**
- Run exactly one worker VM. If several worker processes run, only the one holding the advisory lock writes to Irys, and the others still process change analysis.
- To see the worker directly, run `gcloud compute ssh devmemory-worker --tunnel-through-iap`, then `docker logs devmemory-worker`.

**Housekeeping:** the worker prunes expired OAuth rows, completed jobs older than 14 days and webhook delivery IDs older than 30 days, every 15 minutes.

## Not covered yet

- **CI/CD:** for example a Cloud Build trigger on push to `main` that runs `deploy.sh`.
- **Cloud Armor:** WAF and edge rate-limit policies on the backend services.
- **Email:** no email delivery for invitations, and no password reset or SSO.
- **Untested scripts:** these scripts have not yet been run against a real project. Run them first in a staging project.
