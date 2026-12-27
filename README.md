# SYNORA · DevMemory

**Shared, permission-aware project memory for developers and their AI coding agents.**

![A push renames a field; DevMemory marks the memory that cited it stale, queues it for review, and agents connect with one sign-in](docs/images/demo.gif)

Every Claude Code, Codex or other MCP session starts with no knowledge of decisions, API contracts or work that other developers and agents already did. DevMemory holds that knowledge in one shared store:

- **Agents read and write it over MCP.** They ask for a project context package before they work, and they record what they decided or built.
- **Git keeps it honest.** Authenticated GitHub and GitLab webhooks turn each push and merged pull/merge request into a change event. Knowledge that cited a changed file is verified. Knowledge that mentions a removed field or route is marked stale. Anything that depends on it is queued for human review.
- **Tenancy is enforced in the database.** Each org's data is isolated by PostgreSQL row-level security. Agents can never do more than the human who installed them.
- **Irys works both ways.** Every knowledge version is written to the Irys Stateful Swarms Blackboard MCP (`@iqidis/blackboard-mcp`) as shared agent state, and survives a Blackboard outage without loss or duplicates. Agents that keep findings in their own local Blackboard can import them with `import_blackboard_entries`, so the rest of the team sees them.

Product scope and requirements are in [docs/product-requirements.md](docs/product-requirements.md). How the system is put together is in [docs/architecture.md](docs/architecture.md).

## Screenshots

All screenshots use the demo workspace from `npm run db:seed`.

| | |
|---|---|
| ![Change event: a commit renames `status` to `paymentStatus`; the contract and implementation that cited it are marked stale](docs/images/04-change-impact.png) **Change impact.** A push renames `status` to `paymentStatus`. The API contract and implementation that used the old name become stale, and the frontend code that still uses it is listed. | ![Review queue](docs/images/05-review-queue.png) **Impact review.** A project lead confirms each impact or marks it as no impact. |
| ![Memory explorer](docs/images/03-memory.png) **Memory explorer.** Decisions, contracts and implementations, each with its trust state and source. | ![Connect an agent in one step](docs/images/06-agents-connect.png) **Agents.** One command connects Claude Code, Codex or any MCP client. |
| ![OAuth consent page](docs/images/07-oauth-consent.png) **Sign-in.** The developer picks the organisation and projects. The agent never gets more access than the developer has. | ![GitLab repository on a restricted project](docs/images/08-repositories-gitlab.png) **GitHub and GitLab.** Each repository has its own encrypted credentials and webhook secret. |
| ![Project overview](docs/images/02-project-overview.png) **Project overview.** | ![Irys sync](docs/images/09-irys-sync.png) **Irys sync.** Each knowledge version is written to the Stateful Swarms Blackboard. |

## Quick start

Requirements: Node ≥ 20.10, Docker, and git.

```bash
npm install
cp .env.example .env            # then set DEVMEMORY_ENCRYPTION_KEY (openssl rand -base64 32)
npm run db:up                   # PostgreSQL 16 on localhost:54329
npm run db:migrate

npm run dev:api                 # http://localhost:4000  (REST, /mcp, /webhooks/github)
npm run dev:worker              # outbox: change analysis, repo scans, Irys sync
npm run dev:web                 # http://localhost:3000  (dashboard)
```

### Demo data

`npm run db:seed` builds a full demo workspace through the public API, MCP and signed webhooks. It runs PRD §30 scenes 1–4:

1. An organisation with three users, a client, and a normal project plus a restricted one. A sample repository is scanned.
2. Dev A's Claude Code records a payment decision, an API contract, an implementation and tasks.
3. Dev B's Codex starts with no memory, gets the decision and the verified contract, and builds the checkout UI.
4. A commit renames `status` → `paymentStatus`. The contract and implementation become **stale**, and the checkout UI is flagged **needs review**.
5. The restricted billing project is connected to **GitLab**. A GitLab push renames `amountDue`, and its invoice contract becomes stale.

To run it:

1. Set `DEVMEMORY_ALLOW_LOCAL_REPOS=true` in `.env`. The demo repository is a local git clone under `data/demo-repo`.
2. Start the API and the worker.
3. Run `npm run db:seed`.

When it finishes, sign in as `owner@acme.test`, `dev.a@acme.test` or `dev.b@acme.test`. The password is `devmemory-demo-pass`.

## Connecting an agent

Each developer connects their coding agent with one command, then signs in from the browser. No token needs to be copied.

**Claude Code**

```bash
claude mcp add --transport http devmemory https://<api-host>/mcp
# then inside Claude Code: /mcp → devmemory → Authenticate
```

**Codex**

```bash
codex mcp add devmemory --url https://<api-host>/mcp
codex mcp login devmemory
```

What happens next:
1. The browser opens DevMemory's sign-in page.
2. The developer picks the organisation and the projects the agent may use, and clicks **Allow**.
3. The connection appears under **Agents**, where it can be revoked at any time.

Under the hood this is the standard MCP authorization flow (OAuth 2.1). It includes discovery, Client ID Metadata Documents or dynamic client registration, PKCE, and tokens bound to the `/mcp` audience. Access tokens last 1 hour, and refresh tokens rotate and last 30 days.

For tools without MCP sign-in, **Agents → Manual token** creates a `dm_…` token, which is shown once and stored only as a hash. Use it with any Streamable-HTTP MCP client:

```json
{ "mcpServers": { "devmemory": { "type": "http", "url": "https://<api-host>/mcp",
  "headers": { "Authorization": "Bearer dm_..." } } } }
```

Locally, `<api-host>` is `localhost:4000` over `http`.

### MCP tools

| Tool | Purpose |
|---|---|
| `list_projects` | Projects this agent can access |
| `get_project_context` | A ranked context package for a task: decisions, contracts, implementations, open questions, stale warnings and recent changes, within a size budget |
| `search_project_memory` | Full-text search with type, status and module filters |
| `get_knowledge` | One record with its sources, relations and version history |
| `record_observation` / `record_decision` / `record_api_contract` / `record_implementation` / `record_task` | Record knowledge. Agent records always start as `reported` and become `verified` from git evidence or a human |
| `update_task_state` | Move a task or question through its lifecycle |
| `report_conflict` | Flag that two records disagree, for a human to review |

An optional `x-devmemory-session` header groups calls into one agent session in the audit log.

## Connecting GitHub or GitLab

Connect each repository on the project's **Repositories** page, choosing GitHub or GitLab. DevMemory then shows a webhook URL and a webhook secret for that repository. **The secret is shown only once.**

| | GitHub | GitLab |
|---|---|---|
| Identify the repository | `owner/name` + numeric repository id | `group/subgroup/project` + numeric project id |
| Webhook URL | `https://<api-host>/webhooks/github` | `https://<api-host>/webhooks/gitlab` |
| Webhook authentication | HMAC `X-Hub-Signature-256` with the per-repository secret, or the GitHub App's `GITHUB_WEBHOOK_SECRET` | `X-Gitlab-Token` = the per-repository secret. On GitLab ≥ 19 you can also paste GitLab's signing token (`whsec_…`) to verify `webhook-signature` |
| Events | push, pull request | Push events, Merge request events |
| Read access to code (diffs, scans) | GitHub App installation, a per-repository fine-grained token (Contents: read), or the server's `GITHUB_TOKEN` | A per-repository project or group access token (`read_repository`, `read_api`), or the server's `GITLAB_TOKEN` |
| Self-hosted | – | Instance URL per repository. The host must be listed in `GITLAB_ALLOWED_HOSTS` |

**Credential storage:**
- Per-repository tokens and secrets are encrypted with `DEVMEMORY_ENCRYPTION_KEY` (AES-256-GCM). Each value is bound to its repository and can't be used for another one.
- The API never returns them.
- The **Credentials** action replaces or removes a token and rotates the webhook secret.

**Without an access token**, DevMemory still records every change from the webhook metadata, and claims whose files changed are still verified. Field and route-level stale detection, such as "`status` was renamed", needs diff access.

For local testing without a Git host, `npm run simulate:push -- <repo-dir> <id> <full-name> [--gitlab] [--secret <webhook-secret>]` sends an authenticated push webhook for the latest commit in a local clone.

## Repository layout

```
apps/api            Fastify REST API, MCP endpoint (/mcp), GitHub webhook receiver
apps/worker         Outbox consumer; single elected Irys writer (advisory lock)
apps/web            Next.js 16 dashboard
packages/db         Drizzle schema, SQL migrations (incl. RLS policies), tenant-scoped client
packages/core       Domain logic: identity, permissions, knowledge, retrieval, change analysis, Irys sync, audit
packages/shared     Enums, zod schemas, lifecycle rules shared by API, MCP and web
packages/irys-adapter  IrysAdapter interface; Blackboard MCP (stdio), in-memory and disabled adapters
tests/              Acceptance (PRD §23.4) and tenant-isolation/security (§23.3) suites
scripts/            Demo seed, webhook simulator
```

## Testing

```bash
npm run typecheck
npm test                 # unit + integration (needs the docker postgres; uses database devmemory_test)
npm run test:unit
npm run test:integration
```

The integration suites start the real API and talk to it over HTTP with real MCP clients. They cover:

- the 14-step acceptance scenario: two agents, a commit, stale detection, human review and Irys sync
- GitLab end to end:
  - push and merge request hooks
  - secret-token and signing-token checks
  - secret rotation and credential encryption
  - host allowlist and input validation
- tenant-isolation and security checks:
  - cross-org reads and writes, using RLS and composite foreign keys
  - restricted projects
  - revoked, disabled and expired tokens
  - agent scope ceilings
  - webhook signature and replay handling
  - CSRF origin checks
  - path traversal
  - the append-only audit log

## Configuration

See [.env.example](.env.example). The settings that matter most:

| Variable | Meaning |
|---|---|
| `DATABASE_URL_SYSTEM` | Owner role. Used only for migrations, login and token resolution, webhook routing and outbox claiming |
| `DATABASE_URL_APP` | `devmemory_app` role. Row-level security applies to every query made with it |
| `DEVMEMORY_ENCRYPTION_KEY` | 32-byte key (`openssl rand -base64 32`) that encrypts per-repository credentials. It enables per-repository webhook secrets and tokens, and is required for GitLab unless `GITLAB_WEBHOOK_SECRET` is set. Keep it stable |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY_PATH`, `GITHUB_WEBHOOK_SECRET` | The DevMemory GitHub App: multi-tenant read access plus its webhook secret |
| `GITHUB_TOKEN` / `GITLAB_TOKEN` | Optional server-wide read tokens, used for repositories without their own token. For a single team or development |
| `GITLAB_ALLOWED_HOSTS`, `GITLAB_URL` | The GitLab hosts the worker may call (default `gitlab.com`) and the default instance URL |
| `GITLAB_WEBHOOK_SECRET` | Optional shared GitLab secret token (development) |
| `IRYS_ADAPTER` | `blackboard` (default; real Blackboard MCP), `memory` or `disabled` |
| `IRYS_BLACKBOARD_DIR` | Where the Blackboard MCP keeps its `.blackboard/` state |
| `WEB_ORIGIN` / `PUBLIC_API_URL` | The only allowed origins for state-changing requests that use cookies |
| `COOKIE_SECURE` | Set `true` behind HTTPS |
| `DEVMEMORY_ALLOW_LOCAL_REPOS` | Development only: allow repositories backed by a local path |
| `TRUST_PROXY` | How many proxy hops may report the client IP. Leave empty locally; use `2` for Cloud Run behind the load balancer |
| `REDIS_URL` | Optional shared rate-limit store when running several API instances |

## Benchmark

Fresh Claude Code sessions (Sonnet 5.5) were given continuation tasks under four conditions. On a **held-out** scenario, written separately and not used for tuning (7 tasks × 3 trials):

| What the agent had | Tasks passed |
|---|---|
| Repository only | 10/21 (48%) |
| Repository + notes that had fallen behind | 12/21 (57%) |
| **Repository + DevMemory over MCP** | **21/21 (100%)** |
| Repository + notes kept perfectly current by hand | 21/21 (100%) |

DevMemory matched perfectly kept notes without anyone keeping them; it did not beat them. When the user said a recorded decision had changed, agents followed the user and filed a conflict on the old record.

The first run on the development scenario scored DevMemory at 18/24. It exposed a ranking bug, and showed that agents overrode recorded client constraints. Both were fixed and re-measured. The first ranking fix turned out to be overfitted: it was slightly worse on the held-out retrieval set.

DevMemory still has weaknesses:

- It costs more per task: $0.083, against $0.056 with no memory.
- Stale detection, on 20 held-out commits written by a session that never saw the detector: 100% precision and 75% recall. One in five invalidated records still reaches agents with no warning. Changes of meaning, such as PATCH → PUT, a new status code or a swapped vendor, need the optional semantic review stage, which has not been measured yet.
- On held-out retrieval, it covers 75% of required facts at 28% precision. That beats full-text search (67% / 26%), but the original ranking covered 81%. Inside 2,000 unrelated records it keeps 76% coverage, but precision drops to 23%.

Methodology, every fix, failures, scoring corrections and raw transcripts: [docs/benchmark.md](docs/benchmark.md). To re-run: `npm run bench:system` (free, deterministic) or `npm run bench:agent -- --scenario heldout` (uses Claude Code).

**Irys Blackboard compared with other agent memory stores.** The Irys Blackboard, the reference MCP memory server, Basic Memory and DevMemory were run on the same 20 facts and 10 tasks. The Blackboard had the richest record model and the fastest writes. It found nothing from a task sentence, duplicated a retried write, and lost or crashed on two concurrent writers. That is why DevMemory keeps PostgreSQL as the record and replicates to Irys through a single writer. Full findings and upstream suggestions: [reports/Irys Blackboard compared with other agent memory tools.md](reports/Irys%20Blackboard%20compared%20with%20other%20agent%20memory%20tools.md). Re-run with `npm run bench:memory`.

## Deploying

- **Container images:** `infra/docker/Dockerfile` builds the `api`, `worker`, `migrate` and `web` images.
- **Google Cloud:** see [docs/deploy-gcp.md](docs/deploy-gcp.md). It uses Cloud Run behind one HTTPS load balancer, Cloud SQL, a worker VM with a persistent disk, and Secret Manager. `infra/gcp/setup.sh` creates the foundation once; `infra/gcp/deploy.sh` ships each release.

## Status

This is an MVP vertical slice for Irys Hackathon Challenge 02. What still needs work is listed in [docs/architecture.md § Known gaps](docs/architecture.md#known-gaps).

## License

[MIT](LICENSE)
