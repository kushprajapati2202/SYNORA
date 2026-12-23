# DevMemory architecture

This document covers how the MVP is built and why: its components, data flow, the tenancy model, and where it departs from the [PRD](product-requirements.md).

## Components

```
 Claude Code / Codex / any MCP client          Browser (Next.js dashboard)
            │  Streamable HTTP + bearer token          │  cookie session, same-origin /api proxy
            ▼                                          ▼
 ┌──────────────────────────── apps/api (Fastify) ───────────────────────────┐
 │  /mcp  (stateless MCP server per request)   /api/*  REST   /webhooks/github│
 └───────────────┬───────────────────────────────────────┬───────────────────┘
                 │ packages/core (domain)                 │ HMAC-verified, deduped
                 ▼                                        ▼
        PostgreSQL 16 ── row-level security ── outbox_events (transactional)
                 ▲                                        │ FOR UPDATE SKIP LOCKED
                 │                                        ▼
                 └──────────────── apps/worker ── change analysis, repo scans
                                        │ advisory lock 72710001 → single writer
                                        ▼
                         @iqidis/blackboard-mcp (stdio) → .blackboard/<workspace>/state.json
```

- **API** (`apps/api`): one Fastify process serves three surfaces.
  - **REST** for the dashboard.
  - **MCP** for agents. A new `McpServer` is built for each request and bound to the authenticated actor, so no session state is shared between requests.
  - **Webhook receivers** for GitHub (`/webhooks/github`) and GitLab (`/webhooks/gitlab`).
- **Worker** (`apps/worker`): drains the outbox. Jobs:
  - `change.process`: diff analysis, stale and verification detection, notifications
  - `repo.scan`: the initial repository analysis
  - `irys.sync`: anchoring a knowledge version in Irys
  - `irys.reconcile`: catching Irys up when it has fallen behind
- **Database**: PostgreSQL is the system of record. Irys is a replicated, append-only view of the same data and is never read on the request path.

## Agent sign-in (MCP OAuth)

DevMemory is both the MCP resource server and its own OAuth 2.1 authorization server, following the MCP spec's "Authorization" section (2025-11-25). Code: `packages/core/src/oauth.ts` and `apps/api/src/oauth.ts`. Consent page: `apps/web/app/connect/[id]`.

**The flow:**
1. A request to `/mcp` without a token gets a 401 with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. The client reads the Protected Resource Metadata (RFC 9728) and the Authorization Server Metadata (RFC 8414). The metadata advertises S256 PKCE, `client_id_metadata_document_supported` and a `registration_endpoint`.
3. The client identifies itself with a **Client ID Metadata Document** (its `client_id` is an https URL that DevMemory fetches) or with **Dynamic Client Registration** (RFC 7591). Only public clients are supported. Redirect URIs must be https, or http on a loopback host, which may use any port.
4. `/oauth/authorize` checks the client and redirect URI first. Until both are trusted, errors are shown on a page instead of being redirected. It then checks PKCE, `resource` and `scope`, and sends the browser to the dashboard's consent page.
5. The user signs in and picks an organisation and projects. Only projects the user can access are offered, and the server checks them again. Approving creates, or reuses for the same tool, an **agent installation** (`auth_method = oauth`). OAuth agents therefore get exactly the same permission ceiling, revocation and audit trail as token-based agents.
6. `/oauth/token` checks the single-use code, PKCE and `redirect_uri`, then issues an access token (`dmo_…`, 1 h, bound to the `/mcp` resource) and a refresh token (`dmr_…`, 30 days).

**Token rules:**
- Refresh tokens rotate on every use. Presenting an already-rotated refresh token revokes the whole grant, and so does replaying an authorization code.
- Revoking or disabling the installation in the dashboard ends access immediately.
- `/oauth/revoke` (RFC 7009) ends a grant from the client side.
- Codes and tokens are stored only as SHA-256 hashes, in system-only tables (`oauth_*`) that the RLS application role is not granted.

**Fetching client metadata documents** is protected against SSRF:
- https only, with no redirects
- 5 s timeout and a 64 KB size limit
- every resolved address must be public, and the check runs inside the socket's own DNS lookup, so DNS rebinding can't get past it
- validated documents are cached for 1 hour

The consent page cannot be framed (`X-Frame-Options: DENY`). It labels client names from dynamic registration as unverified, and warns when the code would go to a website instead of this computer.

## Tenancy and authorization

DevMemory enforces access in three layers, so a bug in one is caught by the next.

1. **Application permissions.** These are in `packages/core/src/permissions.ts`.
   - Organisation roles are owner, admin and member. Project roles are lead, developer and viewer.
   - Restricted projects require explicit membership, even for admins. Owners keep access.
   - Archived projects are read-only.
   - An agent gets the **intersection** of four sets: the installing user's permissions, the installation's scopes, the scopes granted for that project, and the agent ceiling `AGENT_SCOPES`. Agents can read and record knowledge. They can never manage members, repositories or tokens.
2. **Row-level security.** Every tenant table has the policy `organization_id = app_current_org()`.
   - Each request runs inside `withTenant(db, orgId, fn)`, which sets `app.organization_id` with `SET LOCAL` on the `devmemory_app` role.
   - That role cannot read `user_sessions` or `webhook_deliveries`. It can read only a few columns of `users`.
3. **Composite foreign keys.** Keys such as `(project_id, organization_id)` make it impossible to link a row to another tenant's parent, even with a forged ID.

The owner role (`DATABASE_URL_SYSTEM`) bypasses RLS. Only these code paths use it:

- migrations
- login and token resolution, which happen before the org is known
- webhook routing from a repository ID to its org
- outbox claiming
- writing audit entries for denied requests

The audit log is append-only. A database trigger rejects `UPDATE` and `DELETE` on it.

## Repository hosts: GitHub and GitLab

Everything after webhook intake works the same for both hosts. Two layers keep the host-specific code apart:

- **Normalizers.** `github.ts` and `gitlab.ts` map each host's payloads onto the same `NormalizedPush` and `NormalizedPullRequest` types. For GitLab merge requests:
  - `open` maps to opened and `reopen` to reopened.
  - `update` with `oldrev` maps to synchronize. An `update` without it is a metadata-only edit and is ignored.
  - `merge` maps to closed with merged set to true.
- **Providers.** `RepoProvider` defines compare, commit, listFiles, resolveRef and readFile. It has three implementations:
  - `GitHubApiProvider`
  - `GitLabApiProvider`: REST v4 with a `PRIVATE-TOKEN` header and keyset pagination
  - `LocalGitProvider`: development only

  For each repository, `createProviderResolver` picks the first of these that applies:
  1. the local clone
  2. the repository's own encrypted token
  3. the server-level credentials for its host
  4. none, in which case analysis uses webhook metadata only

**Webhook authentication** (`receiveWebhook`):
1. The repository is looked up from the payload, which is still untrusted, only to choose which secret to check against.
2. Nothing is written until the delivery is authenticated.
3. An unknown repository gets the same 401 as a bad signature.

GitHub deliveries are accepted with either the repository's own secret or the App-wide secret. GitLab deliveries are accepted with either the repository's `X-Gitlab-Token` secret or, on GitLab ≥ 19, its signing token. Signed deliveries must have a `webhook-timestamp` within ±5 minutes. Delivery IDs are prefixed by host (`gh:` / `gl:`) for deduplication.

**Credentials at rest** (`vault.ts`):
- Values are encrypted with AES-256-GCM using `DEVMEMORY_ENCRYPTION_KEY`.
- The additional authenticated data is `repository:<id>:<field>`, so a ciphertext copied into another row or column will not decrypt.
- `toPublicRepository` is the only shape in which repositories leave the API. It exposes `hasAccessToken`, `hasWebhookSecret` and `hasSigningToken`, never the values.
- Audit entries record only that a credential changed.

**SSRF.** The worker only calls GitLab hosts that the operator has listed in `GITLAB_ALLOWED_HOSTS`:
- Only https is allowed.
- URLs with embedded credentials or a query string are rejected.
- The allowlist is checked when the repository is connected and again every time the worker uses it.
- Redirects are not followed.
- Pagination links that point to another host are dropped.

Branch names from payloads are validated before they reach git or an API path, which prevents option injection.

## Knowledge lifecycle

```
reported ──verify──▶ verified ──(commit removes what it cites)──▶ stale ──review──▶ verified | archived
   │                    │                                                   │
   └──dispute──▶ disputed                         superseded ◀──new decision┘
```

- Agents can only create records as `reported`. An agent cannot mark its own claim verified.
- Every change writes a new version row (`knowledge_versions`), an audit entry and an `irys.sync` outbox job, all in the same transaction.
- Optimistic concurrency: an update must name the expected version. Editing a verified record sends it back to `reported`.
- Duplicates are handled two ways. An idempotency key makes retries safe. An exact title, type and content match is suppressed.

## Change analysis

Change analysis has two stages. The first is deterministic and always runs. The second asks a language model and is off unless the operator turns it on.

### Stage 1: deterministic (no LLM)

When a push or pull/merge request webhook arrives, the worker fetches the diff through the repository's provider. For a merge request without a base SHA, it compares the target branch with the head commit. Code: `packages/core/src/analysis.ts` and `processChangeEvent` in `changes.ts`.

1. **Classify each changed file.** Categories are api_route, api_schema, db_migration, db_model, frontend, test, ci, config, docs, source and other. Each category belongs to a layer: API, database, frontend or other.
2. **Extract signals from the patch**, each with the files it came from:
   - object keys and routes that were removed or added, for example `status` → `paymentStatus`. Names a declaration introduces (`const payment = …`) are local variables and are ignored;
   - request inputs the handler stopped reading: `req.body.amount`, or `const { a, b } = req.body` (also `query` and `params`);
   - schema changes: `RENAME COLUMN`, `DROP COLUMN`, `ADD COLUMN`, renamed and dropped tables, knex-style `renameColumn` / `dropColumn`, and column definitions edited in place in a `.sql` file.
3. **Judge each record that cites a changed file**, using only signals from the files it cites:
   - It mentions a removed key, route or column → `stale` (impact `possible_impact`). A removed request input marks an `api_contract` stale only when the contract lists it in `request_fields`; other mentions of the word go to review.
   - Decisions, conventions, architecture notes, tasks, questions and risks are never marked stale automatically: a matching word in a diff cannot show that a decision was abandoned. They get `needs_review`.
   - A cited file was moved or renamed → `needs_review` with the new path. A move is not evidence that the code changed, so it never verifies a record.
   - Every file a code claim cites was deleted → `stale`.
   - An `api_contract` whose endpoint file gained fields it does not list → `needs_review`.
   - Otherwise, as before: an agent code claim is verified when the commit changed every file it cites; decisions only gain an evidence link.
4. **Flag dependents** that mention a removed key or column but do not cite a changed file. Common names such as `status` exist in many modules, so a record qualifies only when (a) it belongs to a module the change touched (from the changed paths and the modules of the records that cite them) and (b) its layer can see the change. Data flows database → API → frontend: an API rename does not change a table, and a column rename reaches UI code only through an API, which is analysed on its own. Removed routes are specific and match on their own.
5. **Flag linked records.** Records linked by `depends_on`, `implements` or `relates_to` to a record that just went stale get `needs_review`.
6. **Limit authority.** Only pushes to the default branch can mark records stale. Pull requests and other branches are recorded as context only.

### Stage 2: semantic review (optional)

Regex cannot see that a route changed from PATCH to PUT, that a status code changed, or that a vendor was swapped. With `DEVMEMORY_SEMANTIC_REVIEW` set, the worker enqueues a `repo.semantic_review` job after each default-branch analysis. Code: `packages/core/src/semantic-stage.ts`; the Claude client is in `claude.ts`.

- **Separate job.** The model call runs after the deterministic result has committed, holds no transaction open, and is retried on its own. If the model is down, stage 1's result stands.
- **What the model sees.** The diff and up to 40 candidate records: those citing a changed file, those stage 1 flagged, those sharing domain words with the change, and records linked to them. Docs-only and test-only changes are skipped without a call. Record text and diffs are fenced as untrusted data.
- **What it may do.**
  - `advisory` (recommended): the model can only add a `needs_review` impact (kind `semantic`) for a record stage 1 did not flag. It never marks a record stale.
  - `assertive`: as advisory, and an `invalidated` verdict with confidence ≥ 0.8 on a code record also marks it stale. Decisions are still only sent for review.
  - In both modes, the model never clears a stage 1 flag. When it confidently disagrees with one, its opinion is added to the record as a note for the reviewer.
- **Privacy.** When on, diffs and record text are sent to the Anthropic API. It is off by default.

Reviewers resolve each impact in the dashboard as confirmed impact, no impact or resolved. Choosing *no impact* restores the status the record had before it went stale. A confirmed record is then edited or archived.

## Irys integration

The `IrysAdapter` interface (`packages/irys-adapter`) has these implementations:

- `BlackboardMcpAdapter`: spawns the pinned `@iqidis/blackboard-mcp@0.2.4` over stdio and calls its `bb_*` tools
- `InMemoryIrysAdapter`: for tests; can simulate an outage
- `DisabledIrysAdapter`

Each DevMemory project gets one Blackboard workspace. Each knowledge version becomes one entry. The entry for a new version supersedes the entry for the previous one. Secrets are redacted before anything is written.

Upstream Blackboard has two gaps, and DevMemory works around both:

| Gap | Workaround |
|---|---|
| No idempotency key on writes | Each entry carries a marker `⟦dm:<knowledge-id>:v<version>⟧`. Before writing, the adapter calls `bb_search` for that marker, so a retried job never creates a duplicate |
| The state cache lives inside one process, so two writers overwrite each other | The worker takes a PostgreSQL advisory lock. Only the process holding it runs `irys.*` jobs; other workers skip them |

Both are good candidates for upstream contributions. See [upstream-blackboard-notes.md](upstream-blackboard-notes.md).

**Importing from a developer's own Blackboard.** A developer's agent may keep findings in its own local Blackboard (`npx @iqidis/blackboard-mcp`, state in that developer's project folder), which DevMemory's server cannot reach. The MCP tool `import_blackboard_entries` takes what `bb_get_state` returns and records it in the project:

- Active and disputed entries become observations. Disputed ones are tagged `bb:disputed`.
- `gap` entries and open question signals become open questions.
- Superseded and retracted entries are skipped.

Every imported record is `reported`, carries the Blackboard id and entry id as provenance, and uses an idempotency key derived from both, so importing the same entry again does nothing. Imported content is data like any other record, and the agent's project scope applies.

If Irys is down, `irys.sync` jobs retry with exponential backoff and jitter, then dead-letter. The project's Irys page shows the gap between the database and Irys. **Reconcile** re-enqueues every version that is missing.

## Deliberate deviations from the PRD

| PRD | MVP | Why |
|---|---|---|
| Redis + BullMQ queue | Transactional outbox in PostgreSQL | Jobs commit atomically with the change that causes them, and there is one less service to run. Throughput is far beyond what the MVP needs |
| Vector / semantic retrieval | PostgreSQL full-text search plus deterministic ranking: type, status, file overlap, module, recency. An optional language-model re-ranker (`DEVMEMORY_CONTEXT_RERANK`, `rerank.ts`) can drop matched facts that are unrelated to the task; it never drops the overview, project-wide rules or urgent work, and on timeout the package is returned unranked | Explainable and testable, with no embedding provider. Embeddings are not built yet (see Known gaps) |
| LLM-assisted impact analysis | Deterministic diff signals, plus an optional semantic review stage that by default can only add reviews | Stage 1 is reproducible and sends nothing to a third party. Stage 2 is opt-in |

## Known gaps

- **MCP OAuth.**
  - The OAuth endpoints send no CORS headers, so browser-based MCP clients can't complete sign-in yet. Native CLIs and IDEs are unaffected.
  - The consent page grants the fixed agent scope set; it does not offer per-scope choices.
  - Pruning expired OAuth rows (`pruneOAuth`) is not scheduled yet.

- **GitHub App onboarding.** The installation flow (`installation` webhook, repository picker) is not built. Repositories are connected by entering owner/name and the repository ID.
- **GitLab.**
  - There is no OAuth "connect with GitLab" flow; tokens are pasted in.
  - Pushes that touch more than 3 branches or tags trigger no GitLab webhook at all (GitLab's `push_event_hooks_limit`).
  - There is no git grep for suggested files: suggestions work only with local clones.
- **Encryption key rotation.** Stored credentials have a version prefix (`v1.`), but there is no tool to re-encrypt them with a new key yet.
- **GitHub Enterprise Server** (a custom API URL) is not supported yet.
- **Antigravity.** Its MCP configuration has not been validated.
- **Deployment.** There are no Dockerfiles, CI workflow or production deployment yet.
- **Embeddings.** Retrieval has no vector search. Adding it needs an embedding provider and pgvector (the PostgreSQL image would change), which is an operator decision.
- **Semantic stage measurement.** The policy is measured by `npm run bench:semantic`, which needs a model and costs real usage; the latest numbers are in [benchmark.md](benchmark.md).
- **Self-service.** There is no email delivery for invitations (links are copied by hand), no password reset and no SSO.
