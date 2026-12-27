/**
 * DevMemory canonical schema (PostgreSQL is authoritative — PRD §12.1).
 *
 * Isolation rules (PRD §9.2):
 *  - every tenant-owned row carries organization_id
 *  - every project-owned row carries project_id
 *  - composite foreign keys (id, organization_id) / (id, project_id) make
 *    cross-tenant relationships impossible at the database level
 *  - RLS policies are applied in migrations/0001_rls.sql
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const orgId = () => uuid("organization_id").notNull();
const projectId = () => uuid("project_id").notNull();

// ── Identity ─────────────────────────────────────────────────────────

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash"),
  authSubject: text("auth_subject").unique(),
  status: text("status").notNull().default("active"),
  createdAt: createdAt(),
});

export const userSessions = pgTable(
  "user_sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("user_sessions_user_idx").on(t.userId)],
);

// ── Tenancy ──────────────────────────────────────────────────────────

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  plan: text("plan").notNull().default("free"),
  createdAt: createdAt(),
});

export const organizationMembers = pgTable(
  "organization_members",
  {
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // owner | admin | member
    status: text("status").notNull().default("active"), // active | deactivated
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), index("org_members_user_idx").on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    orgRole: text("org_role").notNull().default("member"),
    /** Optional project grants applied on acceptance: [{projectId, role}] */
    projectGrants: jsonb("project_grants").notNull().default(sql`'[]'::jsonb`),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").notNull().references(() => users.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("invitations_org_idx").on(t.organizationId)],
);

export const clients = pgTable(
  "clients",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [unique("clients_id_org_uq").on(t.id, t.organizationId)],
);

export const projects = pgTable(
  "projects",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    clientId: uuid("client_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    framework: text("framework"),
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("active"), // active | archived
    restricted: boolean("restricted").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("projects_id_org_uq").on(t.id, t.organizationId),
    unique("projects_org_slug_uq").on(t.organizationId, t.slug),
    foreignKey({ columns: [t.clientId, t.organizationId], foreignColumns: [clients.id, clients.organizationId] }),
  ],
);

export const projectMembers = pgTable(
  "project_members",
  {
    organizationId: orgId(),
    projectId: projectId(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // lead | developer | viewer
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.userId] }),
    foreignKey({ columns: [t.projectId, t.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete("cascade"),
    index("project_members_user_idx").on(t.userId),
  ],
);

// ── Repositories ─────────────────────────────────────────────────────

export const repositories = pgTable(
  "repositories",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    provider: text("provider").notNull().default("github"), // github | gitlab
    /** GitHub repository id / GitLab project id. */
    repoExternalId: text("repo_external_id").notNull(),
    /** owner/name (GitHub) or group/subgroup/project (GitLab). */
    fullName: text("full_name").notNull(),
    defaultBranch: text("default_branch").notNull().default("main"),
    installationExternalId: text("installation_external_id"),
    /** GitLab only: instance base URL (self-managed). Null means the server default (gitlab.com). */
    apiBaseUrl: text("api_base_url"),
    /**
     * Per-repository credentials, AES-256-GCM encrypted with DEVMEMORY_ENCRYPTION_KEY and bound to this row
     * (see packages/core/src/vault.ts). Never returned by the API.
     */
    accessTokenEnc: text("access_token_enc"),
    webhookSecretEnc: text("webhook_secret_enc"),
    webhookSigningTokenEnc: text("webhook_signing_token_enc"),
    credentialsUpdatedAt: timestamp("credentials_updated_at", { withTimezone: true }),
    /** Development only: local clone used instead of the provider API. */
    localPath: text("local_path"),
    status: text("status").notNull().default("active"), // active | disconnected | error
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    lastError: text("last_error"),
    scannedCommitSha: text("scanned_commit_sha"),
    createdAt: createdAt(),
  },
  (t) => [
    // One live connection per provider repository. Disconnected rows keep their history and do not
    // block the repository from being connected again (by this or another organisation).
    uniqueIndex("repositories_provider_ext_live_uq").on(t.provider, t.repoExternalId).where(sql`${t.status} <> 'disconnected'`),
    unique("repositories_id_project_uq").on(t.id, t.projectId),
    foreignKey({ columns: [t.projectId, t.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete("cascade"),
  ],
);

export const webhookDeliveries = pgTable("webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(),
  provider: text("provider").notNull().default("github"),
  event: text("event").notNull(),
  repositoryId: uuid("repository_id"),
  status: text("status").notNull().default("received"), // received | queued | ignored
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

// ── Agents ───────────────────────────────────────────────────────────

export const agentInstallations = pgTable(
  "agent_installations",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id").notNull().references(() => users.id),
    name: text("name").notNull(),
    toolType: text("tool_type").notNull(), // claude_code | codex | antigravity | other
    scopes: text("scopes").array().notNull(),
    status: text("status").notNull().default("active"), // active | disabled | revoked
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    /** token = static dm_ token pasted into the tool; oauth = issued through the MCP OAuth flow. */
    authMethod: text("auth_method").notNull().default("token"),
    oauthClientId: text("oauth_client_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique("agent_installations_id_org_uq").on(t.id, t.organizationId)],
);

export const agentProjectScopes = pgTable(
  "agent_project_scopes",
  {
    installationId: uuid("installation_id").notNull(),
    organizationId: orgId(),
    projectId: projectId(),
    scopes: text("scopes").array().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.installationId, t.projectId] }),
    foreignKey({ columns: [t.installationId, t.organizationId], foreignColumns: [agentInstallations.id, agentInstallations.organizationId] }).onDelete("cascade"),
    foreignKey({ columns: [t.projectId, t.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete("cascade"),
  ],
);

export const agentSessions = pgTable(
  "agent_sessions",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    installationId: uuid("installation_id").notNull(),
    externalSessionRef: text("external_session_ref").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    toolCalls: integer("tool_calls").notNull().default(0),
  },
  (t) => [
    unique("agent_sessions_ref_uq").on(t.installationId, t.projectId, t.externalSessionRef),
    foreignKey({ columns: [t.projectId, t.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete("cascade"),
  ],
);

// ── Knowledge ────────────────────────────────────────────────────────

export const knowledgeItems = pgTable(
  "knowledge_items",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    content: jsonb("content").notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("reported"),
    confidence: real("confidence").notNull().default(0.7),
    sourceType: text("source_type").notNull(), // agent_report | repository_scan | repository_evidence | human | system
    module: text("module"),
    filePaths: text("file_paths").array().notNull().default(sql`'{}'::text[]`),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    pinned: boolean("pinned").notNull().default(false),
    version: integer("version").notNull().default(1),
    schemaVersion: integer("schema_version").notNull().default(1),
    createdByUserId: uuid("created_by_user_id"),
    createdByInstallationId: uuid("created_by_installation_id"),
    agentSessionId: uuid("agent_session_id"),
    supersededById: uuid("superseded_by_id"),
    staleReason: text("stale_reason"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: text("verified_by"),
    lastVerifiedCommit: text("last_verified_commit"),
    idempotencyKey: text("idempotency_key"),
    // Slashes become spaces before indexing: Postgres reads "/api/v1/auth/login" as one file token,
    // so "login" or "payments" inside an API path would never match. ("/" is never structural in JSON text.)
    search: tsvector("search").generatedAlwaysAs(
      sql`setweight(to_tsvector('english', translate(coalesce(title, ''), '/', ' ')), 'A') ||
          setweight(to_tsvector('english', translate(coalesce(summary, ''), '/', ' ')), 'B') ||
          setweight(to_tsvector('english', coalesce(module, '')), 'B') ||
          setweight(jsonb_to_tsvector('english', translate(content::text, '/', ' ')::jsonb, '["string"]'), 'C')`,
    ),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("knowledge_id_project_uq").on(t.id, t.projectId),
    uniqueIndex("knowledge_idem_uq").on(t.projectId, t.idempotencyKey),
    index("knowledge_project_type_idx").on(t.projectId, t.type, t.status),
    index("knowledge_search_idx").using("gin", t.search),
    index("knowledge_files_idx").using("gin", t.filePaths),
    foreignKey({ columns: [t.projectId, t.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete("cascade"),
  ],
);

export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    knowledgeId: uuid("knowledge_id").notNull(),
    sourceType: text("source_type").notNull(),
    externalRef: text("external_ref"),
    commitSha: text("commit_sha"),
    prNumber: integer("pr_number"),
    filePath: text("file_path"),
    contentHash: text("content_hash"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("knowledge_sources_k_idx").on(t.knowledgeId),
    foreignKey({ columns: [t.knowledgeId, t.projectId], foreignColumns: [knowledgeItems.id, knowledgeItems.projectId] }).onDelete("cascade"),
  ],
);

export const knowledgeRelations = pgTable(
  "knowledge_relations",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    fromId: uuid("from_id").notNull(),
    toId: uuid("to_id").notNull(),
    relationType: text("relation_type").notNull(), // depends_on | supports | contradicts | supersedes | implements | relates_to
    createdAt: createdAt(),
  },
  (t) => [
    unique("knowledge_relations_uq").on(t.fromId, t.toId, t.relationType),
    foreignKey({ columns: [t.fromId, t.projectId], foreignColumns: [knowledgeItems.id, knowledgeItems.projectId] }).onDelete("cascade"),
    foreignKey({ columns: [t.toId, t.projectId], foreignColumns: [knowledgeItems.id, knowledgeItems.projectId] }).onDelete("cascade"),
  ],
);

export const knowledgeVersions = pgTable(
  "knowledge_versions",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    knowledgeId: uuid("knowledge_id").notNull(),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").notNull(),
    changedByUserId: uuid("changed_by_user_id"),
    changedByInstallationId: uuid("changed_by_installation_id"),
    changeReason: text("change_reason").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("knowledge_versions_uq").on(t.knowledgeId, t.version),
    foreignKey({ columns: [t.knowledgeId, t.projectId], foreignColumns: [knowledgeItems.id, knowledgeItems.projectId] }).onDelete("cascade"),
  ],
);

// ── Repository change intelligence ───────────────────────────────────

export const changeEvents = pgTable(
  "change_events",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    repositoryId: uuid("repository_id").notNull(),
    eventType: text("event_type").notNull(), // push | pull_request
    deliveryId: text("delivery_id"),
    commitSha: text("commit_sha"),
    beforeSha: text("before_sha"),
    branch: text("branch"),
    prNumber: integer("pr_number"),
    title: text("title").notNull().default(""),
    author: text("author"),
    url: text("url"),
    changedFiles: jsonb("changed_files").notNull().default(sql`'[]'::jsonb`),
    analysis: jsonb("analysis").notNull().default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("pending"), // pending | analysed | failed
    error: text("error"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("change_events_id_project_uq").on(t.id, t.projectId),
    uniqueIndex("change_events_dedupe_uq").on(t.repositoryId, t.eventType, t.commitSha, t.prNumber),
    index("change_events_project_idx").on(t.projectId, t.occurredAt),
    foreignKey({ columns: [t.repositoryId, t.projectId], foreignColumns: [repositories.id, repositories.projectId] }).onDelete("cascade"),
  ],
);

export const changeImpacts = pgTable(
  "change_impacts",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    changeEventId: uuid("change_event_id").notNull(),
    knowledgeId: uuid("knowledge_id").notNull(),
    impactStatus: text("impact_status").notNull(), // possible_impact | needs_review | confirmed_impact | no_impact | resolved
    kind: text("kind").notNull().default("stale"), // stale | verification | dependent
    reason: text("reason").notNull(),
    evidence: jsonb("evidence").notNull().default(sql`'{}'::jsonb`),
    confidence: real("confidence").notNull().default(0.5),
    reviewedByUserId: uuid("reviewed_by_user_id"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("change_impacts_uq").on(t.changeEventId, t.knowledgeId, t.kind),
    foreignKey({ columns: [t.changeEventId, t.projectId], foreignColumns: [changeEvents.id, changeEvents.projectId] }).onDelete("cascade"),
    foreignKey({ columns: [t.knowledgeId, t.projectId], foreignColumns: [knowledgeItems.id, knowledgeItems.projectId] }).onDelete("cascade"),
  ],
);

// ── Irys mapping ─────────────────────────────────────────────────────

export const irysWorkspaces = pgTable(
  "irys_workspaces",
  {
    projectId: uuid("project_id").primaryKey(),
    organizationId: orgId(),
    adapter: text("adapter").notNull(),
    workspaceRef: text("workspace_ref"),
    stateVersion: text("state_version"),
    syncStatus: text("sync_status").notNull().default("pending"), // pending | synced | error
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    /** Snapshot of the Blackboard state read back by the single Irys writer after sync. */
    stateSummary: jsonb("state_summary"),
    createdAt: createdAt(),
  },
  (t) => [foreignKey({ columns: [t.projectId, t.organizationId], foreignColumns: [projects.id, projects.organizationId] }).onDelete("cascade")],
);

export const irysSyncRecords = pgTable(
  "irys_sync_records",
  {
    id: id(),
    organizationId: orgId(),
    projectId: projectId(),
    knowledgeId: uuid("knowledge_id").notNull(),
    knowledgeVersion: integer("knowledge_version").notNull(),
    workspaceRef: text("workspace_ref").notNull(),
    entryRef: text("entry_ref"),
    stateVersion: text("state_version"),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("irys_sync_records_uq").on(t.knowledgeId, t.knowledgeVersion),
    foreignKey({ columns: [t.knowledgeId, t.projectId], foreignColumns: [knowledgeItems.id, knowledgeItems.projectId] }).onDelete("cascade"),
  ],
);

// ── Reliability: transactional outbox / job queue ────────────────────

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: id(),
    organizationId: uuid("organization_id"),
    projectId: uuid("project_id"),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    eventType: text("event_type").notNull(), // irys.sync_knowledge | repo.process_event | repo.scan_repository
    payload: jsonb("payload").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    status: text("status").notNull().default("pending"), // pending | processing | done | failed | dead
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lastError: text("last_error"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("outbox_claim_idx").on(t.status, t.nextAttemptAt)],
);

// ── Audit & notifications ────────────────────────────────────────────

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    organizationId: uuid("organization_id"),
    projectId: uuid("project_id"),
    actorType: text("actor_type").notNull(), // user | agent | system | anonymous
    actorId: text("actor_id"),
    onBehalfOfUserId: uuid("on_behalf_of_user_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    outcome: text("outcome").notNull().default("success"), // success | denied | failure
    metadata: jsonb("metadata").notNull().default(sql`'{}'::jsonb`),
    requestId: text("request_id"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_org_idx").on(t.organizationId, t.createdAt), index("audit_project_idx").on(t.projectId, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    organizationId: orgId(),
    projectId: uuid("project_id"),
    userId: uuid("user_id"), // null = all members with access to the project/org
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_org_idx").on(t.organizationId, t.createdAt)],
);


// ── MCP OAuth (authorization server for agent tools) ─────────────────
// System-only tables: read and written before any tenant is known, never granted to devmemory_app.

/** OAuth clients: registered dynamically (RFC 7591) or described by a Client ID Metadata Document (client_id is an https URL). */
export const oauthClients = pgTable("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  kind: text("kind").notNull(), // dcr | cimd
  clientName: text("client_name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  metadata: jsonb("metadata").notNull().default({}),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** A pending authorization request, waiting for the user's decision on the consent page. */
export const oauthRequests = pgTable("oauth_requests", {
  id: text("id").primaryKey(),
  clientId: text("client_id").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  state: text("state"),
  codeChallenge: text("code_challenge").notNull(),
  resource: text("resource").notNull(),
  scope: text("scope").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | denied
  userId: uuid("user_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull(),
  userId: uuid("user_id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  installationId: uuid("installation_id").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  resource: text("resource").notNull(),
  scope: text("scope").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Access + refresh token pairs. Refresh tokens rotate; presenting a rotated one revokes the whole grant. */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: id(),
    grantId: uuid("grant_id").notNull(),
    clientId: text("client_id").notNull(),
    organizationId: uuid("organization_id").notNull(),
    installationId: uuid("installation_id").notNull().references(() => agentInstallations.id, { onDelete: "cascade" }),
    accessHash: text("access_hash").notNull().unique(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
    refreshHash: text("refresh_hash").notNull().unique(),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
    resource: text("resource").notNull(),
    scope: text("scope").notNull(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("oauth_tokens_grant_idx").on(t.grantId), index("oauth_tokens_installation_idx").on(t.installationId)],
);
