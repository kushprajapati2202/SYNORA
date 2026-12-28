import { and, desc, eq, inArray, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import {
  changeEvents,
  changeImpacts,
  knowledgeItems,
  knowledgeRelations,
  knowledgeSources,
  knowledgeVersions,
  repositories,
  webhookDeliveries,
  withTenant,
  type Databases,
  type Tx,
} from "@devmemory/db";
import type { KnowledgeStatus } from "@devmemory/shared";
import { reviewImpactSchema } from "@devmemory/shared";
import type { z } from "zod";
import { requireProject } from "./access.js";
import type { Actor } from "./actor.js";
import { audit } from "./audit.js";
import { classifyFile, detectRoutes, extractPatchSignals, findRoute, mentionedIdentifiers, SENSITIVE_CATEGORIES, type DetectedRoute, type FileCategory } from "./analysis.js";
import { AppError, notFound } from "./errors.js";
import { sha256Hex, verifyGithubSignature } from "./crypto.js";
import { normalizePullRequest, normalizePush } from "./github.js";
import { gitlabDeliveryId, gitlabProjectId, normalizeGitlabMergeRequest, normalizeGitlabPush, verifyGitlabWebhook } from "./gitlab.js";
import type { ProviderResolver } from "./providers.js";
import { isSafeRef, ZERO_SHA, type ChangedFile, type NormalizedEvent, type RepoHost } from "./repo-provider.js";
import { repoAad, type CredentialVault } from "./vault.js";
import { buildOrTsQuery, transitionInTx, type KnowledgeRow } from "./knowledge.js";
import { notifyProject } from "./notifications.js";
import { enqueue } from "./outbox.js";
import { pgArray } from "./sql.js";

/** Knowledge types whose claims can be corroborated by repository evidence. */
const CODE_CLAIM_TYPES = new Set(["implementation", "api_contract", "database_model", "module", "test_evidence"]);
/**
 * Knowledge that records intent rather than describing code. A commit cannot prove it
 * (see verification below), and a matching identifier in a diff cannot disprove it
 * either: such records are sent for review, never marked stale automatically.
 */
export const INTENT_TYPES: ReadonlySet<string> = new Set(["decision", "convention", "architecture", "task", "question", "risk"]);

type Layer = "api" | "db" | "frontend" | "other";

function layerOf(cat: FileCategory): Layer {
  if (cat === "api_route" || cat === "api_schema") return "api";
  if (cat === "db_migration" || cat === "db_model") return "db";
  if (cat === "frontend") return "frontend";
  return "other";
}

/** Layers a knowledge record is about, from its type and the files it cites. */
export function recordLayers(type: string, filePaths: string[]): Set<Layer> {
  const out = new Set<Layer>(filePaths.map((p) => layerOf(classifyFile(p))));
  if (type === "api_contract") out.add("api");
  if (type === "database_model") out.add("db");
  return out;
}

/**
 * Whether a change in one layer can affect a record about another without passing
 * through a layer that is reported separately. Data flows database → API → frontend:
 * renaming a response field does not change a table, and renaming a column reaches
 * UI code only through an API, whose own change is analysed on its own.
 * Unknown layers ("other", e.g. shared services) always connect.
 */
export function layersConnect(signal: Set<Layer>, record: Set<Layer>): boolean {
  if (!signal.size || !record.size || signal.has("other") || record.has("other")) return true;
  for (const s of signal)
    for (const r of record) {
      if (s === r) return true;
      if (s === "db" && r === "api") return true;
      if (s === "api" && r === "frontend") return true;
    }
  return false;
}

const GENERIC_TOKENS = new Set(["src", "lib", "app", "apps", "api", "route", "router", "routes", "component", "components", "web", "server", "client", "test", "tests", "spec", "migration", "migrations", "index", "packages", "package", "controller", "controllers", "service", "services", "model", "models", "handler", "handlers", "page", "pages", "view", "views", "util", "utils", "common", "shared", "core", "main", "type", "types", "schema", "schemas", "frontend", "backend", "public", "internal", "module", "modules", "rename", "create", "update", "delete", "add", "drop", "alter"]);

function normToken(t: string) {
  return t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t;
}

/** Domain words in a path or module name: `web/components/OrderSummary.jsx` → order, summary. */
export function scopeTokens(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((t) => t.length >= 3 && !GENERIC_TOKENS.has(t) && !/^(jsx?|tsx?|mjs|cjs|sql|py|go|rb)$/.test(t))
    .map(normToken)
    .filter((t) => !GENERIC_TOKENS.has(t));
}

// ── Webhook ingestion (synchronous part: authenticate → dedupe → store → enqueue) ──

export type IngestResult = { status: "duplicate" | "ignored" | "queued"; reason?: string; changeEventId?: string };
export type WebhookResult = IngestResult | { status: "unauthorized" } | { status: "pong" } | { status: "bad_request"; reason: string };

export interface WebhookRequest {
  provider: RepoHost;
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer;
  payload: unknown;
}

export interface WebhookSecrets {
  vault: CredentialVault | null;
  /** Server-wide secrets: the GitHub App's webhook secret / a shared GitLab secret token (development). */
  githubSecret?: string | null;
  gitlabSecret?: string | null;
}

const h = (headers: WebhookRequest["headers"], name: string) => {
  const v = headers[name];
  return typeof v === "string" ? v : undefined;
};

/**
 * Entry point for both providers. The repository is looked up from the (still untrusted) payload only to
 * choose which secret to verify against; nothing is written until the delivery is authenticated, and an
 * unknown repository is indistinguishable from a bad signature.
 */
export async function receiveWebhook(dbs: Databases, secrets: WebhookSecrets, req: WebhookRequest): Promise<WebhookResult> {
  const p = req.payload as any;
  const event = req.provider === "github" ? h(req.headers, "x-github-event") : h(req.headers, "x-gitlab-event");
  if (!event) return { status: "bad_request", reason: "missing event header" };
  const externalId = req.provider === "github" ? (typeof p?.repository?.id === "number" ? String(p.repository.id) : null) : gitlabProjectId(p);

  // Routing lookup crosses tenants by design: system connection, identifiers only.
  const repo = externalId ? await dbs.system.query.repositories.findFirst({ where: and(eq(repositories.provider, req.provider), eq(repositories.repoExternalId, externalId), ne(repositories.status, "disconnected")) }) : undefined;
  const dec = (field: "webhook_secret" | "webhook_signing_token", v: string | null | undefined) => (repo ? (secrets.vault?.tryDecrypt(v, repoAad(repo.id, field)) ?? null) : null);
  const repoSecret = dec("webhook_secret", repo?.webhookSecretEnc);

  let authentic: boolean;
  if (req.provider === "github") {
    const sig = h(req.headers, "x-hub-signature-256");
    authentic = [repoSecret, secrets.githubSecret].some((s) => !!s && verifyGithubSignature(req.rawBody, sig, s));
  } else {
    authentic = verifyGitlabWebhook(req.headers, req.rawBody, {
      secretTokens: [repoSecret, secrets.gitlabSecret].filter((s): s is string => !!s),
      signingTokens: [dec("webhook_signing_token", repo?.webhookSigningTokenEnc)].filter((s): s is string => !!s),
    });
  }
  if (!authentic) return { status: "unauthorized" };

  if (req.provider === "github" && event === "ping") return { status: "pong" };
  const rawDelivery = req.provider === "github" ? h(req.headers, "x-github-delivery") : (gitlabDeliveryId(req.headers) ?? `body-${sha256Hex(req.rawBody)}`);
  if (!rawDelivery) return { status: "bad_request", reason: "missing delivery id" };
  // Namespaced so the two providers' delivery ids can never collide.
  const deliveryId = `${req.provider === "github" ? "gh" : "gl"}:${rawDelivery.slice(0, 100)}`;

  const inserted = await dbs.system
    .insert(webhookDeliveries)
    .values({ deliveryId, provider: req.provider, event: event.slice(0, 50) })
    .onConflictDoNothing()
    .returning({ id: webhookDeliveries.deliveryId });
  if (!inserted.length) return { status: "duplicate" };

  const ignore = async (reason: string, repositoryId?: string) => {
    await dbs.system.update(webhookDeliveries).set({ status: "ignored", repositoryId: repositoryId ?? null }).where(eq(webhookDeliveries.deliveryId, deliveryId));
    return { status: "ignored" as const, reason };
  };

  const norm: NormalizedEvent | null =
    req.provider === "github"
      ? event === "push" ? normalizePush(p) : event === "pull_request" ? normalizePullRequest(p) : null
      : event === "Push Hook" ? normalizeGitlabPush(p) : event === "Merge Request Hook" ? normalizeGitlabMergeRequest(p) : null;
  if (!norm) return ignore(`event '${event}' not processed`);
  if (!repo || repo.status === "disconnected") return ignore("repository not connected");

  if (norm.kind === "push" && (norm.deleted || !norm.headSha)) {
    const closed = norm.branch && norm.branch !== repo.defaultBranch ? await closeAdvisoryImpacts(dbs, repo, { branch: norm.branch }, `Branch ${norm.branch} was deleted`) : 0;
    return ignore(`branch deletion${closed ? `; closed ${closed} open review item(s) from it` : ""}`, repo.id);
  }
  if (norm.kind === "pull_request" && !["opened", "synchronize", "reopened", "closed"].includes(norm.action)) return ignore(`${req.provider === "github" ? "pull_request" : "merge_request"}.${norm.action} not processed`, repo.id);
  if (norm.kind === "pull_request" && norm.action === "closed" && !norm.merged) {
    const label = `${req.provider === "gitlab" ? "MR !" : "PR #"}${norm.number}`;
    const branch = norm.headRef && norm.headRef !== repo.defaultBranch ? norm.headRef : undefined;
    const closed = await closeAdvisoryImpacts(dbs, repo, { prNumber: norm.number, branch }, `${label} was closed without merging`);
    return ignore(`pull request closed without merge${closed ? `; closed ${closed} open review item(s) from it` : ""}`, repo.id);
  }

  const eventId = await withTenant(dbs.app, repo.organizationId, async (tx) => {
    const commitSha = norm.headSha;
    const prNumber = norm.kind === "pull_request" ? norm.number : null;
    const existing = await tx.query.changeEvents.findFirst({
      where: and(eq(changeEvents.repositoryId, repo.id), eq(changeEvents.eventType, norm.kind), commitSha ? eq(changeEvents.commitSha, commitSha) : sql`true`, prNumber ? eq(changeEvents.prNumber, prNumber) : sql`${changeEvents.prNumber} is null`),
    });
    if (existing) return null;
    const authoritative = norm.kind === "push" ? norm.branch === repo.defaultBranch : norm.merged;
    const prLabel = req.provider === "gitlab" ? "MR !" : "PR #";
    const [ev] = await tx
      .insert(changeEvents)
      .values({
        organizationId: repo.organizationId,
        projectId: repo.projectId,
        repositoryId: repo.id,
        eventType: norm.kind,
        deliveryId,
        commitSha,
        beforeSha: norm.kind === "push" ? norm.beforeSha : norm.baseSha,
        branch: norm.kind === "push" ? norm.branch : norm.baseRef,
        prNumber,
        title: (norm.kind === "push" ? norm.headMessage.split("\n")[0] : `${prLabel}${norm.number} ${norm.action === "closed" ? "merged" : norm.action}: ${norm.title}`)!.slice(0, 300),
        author: norm.kind === "push" ? norm.pusher : norm.author,
        url: norm.kind === "push" ? norm.compareUrl : norm.url,
        occurredAt: new Date((norm.kind === "push" ? norm.timestamp : norm.updatedAt) ?? Date.now()),
        analysis: {
          authoritative,
          provider: req.provider,
          // Merge requests may arrive without a base SHA (GitLab): diff against the target branch instead.
          base_ref: norm.kind === "pull_request" ? norm.baseRef : undefined,
          commits: norm.kind === "push" ? norm.commits.map((c) => ({ id: c.id, message: c.message.split("\n")[0]!.slice(0, 200), author: c.author, added: c.added, modified: c.modified, removed: c.removed })) : [],
          // `git revert` writes "This reverts commit <sha>." into the message body, which is not kept above.
          reverts: norm.kind === "push" ? revertedShas(norm.commits.map((c) => c.message)) : [],
        },
      })
      .returning({ id: changeEvents.id });
    await enqueue(tx, {
      organizationId: repo.organizationId,
      projectId: repo.projectId,
      aggregateType: "change_event",
      aggregateId: ev!.id,
      eventType: "repo.process_event",
      payload: { change_event_id: ev!.id },
      idempotencyKey: `gh:${ev!.id}`,
    });
    await tx.update(repositories).set({ lastEventAt: new Date() }).where(eq(repositories.id, repo.id));
    await audit(tx, null, { action: "repository.webhook_received", organizationId: repo.organizationId, projectId: repo.projectId, targetType: "change_event", targetId: ev!.id, metadata: { provider: req.provider, event, delivery_id: deliveryId } });
    return ev!.id;
  });
  await dbs.system.update(webhookDeliveries).set({ status: eventId ? "queued" : "ignored", repositoryId: repo.id }).where(eq(webhookDeliveries.deliveryId, deliveryId));
  return eventId ? { status: "queued", changeEventId: eventId } : { status: "ignored", reason: "change already recorded" };
}

/**
 * A pull request closed without merging, or a deleted branch, leaves its advisory review items
 * pointing at code that will never land. Close them so agents stop being warned about it.
 * Only advisory (non-default-branch) events are touched; record statuses never change here.
 */
async function closeAdvisoryImpacts(dbs: Databases, repo: { id: string; organizationId: string; projectId: string }, scope: { prNumber?: number; branch?: string }, reason: string): Promise<number> {
  if (scope.prNumber === undefined && !scope.branch) return 0;
  return withTenant(dbs.app, repo.organizationId, async (tx) => {
    const match = [
      scope.prNumber !== undefined ? sql`(${changeEvents.eventType} = 'pull_request' and ${changeEvents.prNumber} = ${scope.prNumber})` : null,
      scope.branch ? sql`(${changeEvents.eventType} = 'push' and ${changeEvents.branch} = ${scope.branch})` : null,
    ].filter((x): x is SQL => x !== null);
    const events = await tx
      .select({ id: changeEvents.id })
      .from(changeEvents)
      .where(and(eq(changeEvents.repositoryId, repo.id), sql`coalesce(${changeEvents.analysis}->>'authoritative', 'true') = 'false'`, or(...match)!));
    if (!events.length) return 0;
    const done = await tx
      .update(changeImpacts)
      .set({ impactStatus: "resolved", reviewedAt: new Date(), reviewNote: reason.slice(0, 500) })
      .where(and(inArray(changeImpacts.changeEventId, events.map((e) => e.id)), inArray(changeImpacts.impactStatus, ["possible_impact", "needs_review"])))
      .returning({ id: changeImpacts.id });
    if (done.length) await audit(tx, null, { action: "change_impact.auto_resolved", organizationId: repo.organizationId, projectId: repo.projectId, targetType: "repository", targetId: repo.id, metadata: { reason, count: done.length, pr_number: scope.prNumber ?? null, branch: scope.branch ?? null } });
    return done.length;
  });
}

// ── Asynchronous analysis (worker) ───────────────────────────────────

/** Commit SHAs named by `git revert` messages ("This reverts commit <sha>."). */
export function revertedShas(messages: string[]): string[] {
  const out = new Set<string>();
  for (const m of messages) for (const x of m.matchAll(/\bThis reverts commit ([0-9a-f]{7,40})\b/gi)) out.add(x[1]!.toLowerCase());
  return [...out].slice(0, 20);
}

/** Subjects of reverted commits, from `Revert "<subject>"` titles (a fallback when the body is unavailable). */
export function revertedSubjects(messages: string[]): string[] {
  const out = new Set<string>();
  for (const m of messages) {
    const x = /^Revert "(.+)"$/.exec(m.split("\n")[0]!.trim());
    if (x) out.add(x[1]!);
  }
  return [...out].slice(0, 20);
}

function dirOf(p: string) {
  const i = p.lastIndexOf("/");
  return i > 0 ? p.slice(0, i + 1) : "";
}

/** How strongly a knowledge record's file references match the changed files. */
export function fileLink(itemPaths: string[], changed: Map<string, FileCategory>): { exact: string[]; dir: string[] } {
  const exact: string[] = [];
  const dir: string[] = [];
  for (const p of itemPaths) {
    if (changed.has(p)) exact.push(p);
    else if (p.endsWith("/")) {
      for (const c of changed.keys()) if (c.startsWith(p)) dir.push(c);
    }
  }
  return { exact, dir: [...new Set(dir)] };
}

export function knowledgeText(k: KnowledgeRow) {
  return `${k.title}\n${k.summary}\n${JSON.stringify(k.content)}`;
}

export interface AnalysisResult {
  provider: string;
  files: number;
  categories: Partial<Record<FileCategory, number>>;
  change_types: string[];
  removed_identifiers: string[];
  added_identifiers: string[];
  removed_routes: string[];
  added_routes: string[];
  verified: number;
  stale: number;
  needs_review: number;
  /** Records a revert restored to the status they had before the reverted commit. */
  restored?: number;
  suggested_files: Array<{ path: string; reason: string }>;
  suggested_tests: string[];
  provider_error?: string;
}

async function payloadFiles(analysis: Record<string, any>): Promise<ChangedFile[]> {
  const files = new Map<string, ChangedFile>();
  for (const c of (analysis.commits ?? []) as Array<{ added: string[]; modified: string[]; removed: string[] }>) {
    for (const p of c.added ?? []) files.set(p, { path: p, status: "added", additions: 0, deletions: 0, binary: false });
    for (const p of c.modified ?? []) if (!files.has(p)) files.set(p, { path: p, status: "modified", additions: 0, deletions: 0, binary: false });
    for (const p of c.removed ?? []) files.set(p, { path: p, status: "removed", additions: 0, deletions: 0, binary: false });
  }
  return [...files.values()];
}

type ChangeEventRow = typeof changeEvents.$inferSelect;
type RepositoryRow = typeof repositories.$inferSelect;

/** The files a change event touched, with patches when a provider can supply them. Patches are never stored. */
export async function loadChangedFiles(ev: ChangeEventRow, repo: RepositoryRow, provider: ReturnType<ProviderResolver>) {
  const prior = (ev.analysis ?? {}) as Record<string, any>;
  let files: ChangedFile[] = [];
  let providerName = "payload_only";
  let providerError: string | undefined;
  if (provider && ev.commitSha) {
    try {
      const baseRef = typeof prior.base_ref === "string" && isSafeRef(prior.base_ref) ? prior.base_ref : null;
      files =
        ev.beforeSha && !ZERO_SHA.test(ev.beforeSha)
          ? await provider.compare(repo, ev.beforeSha, ev.commitSha)
          : ev.eventType === "pull_request" && baseRef
            ? await provider.compare(repo, baseRef, ev.commitSha)
            : await provider.commit(repo, ev.commitSha);
      providerName = provider.name;
    } catch (e) {
      providerError = (e as Error).message.slice(0, 300);
    }
  }
  if (!files.length) files = await payloadFiles(prior);
  return { files, providerName, providerError };
}

export async function processChangeEvent(dbs: Databases, providers: ProviderResolver, organizationId: string, changeEventId: string): Promise<AnalysisResult> {
  return withTenant(dbs.app, organizationId, async (tx) => {
    const ev = await tx.query.changeEvents.findFirst({ where: eq(changeEvents.id, changeEventId) });
    if (!ev) throw notFound("Change event");
    const repo = (await tx.query.repositories.findFirst({ where: eq(repositories.id, ev.repositoryId) }))!;
    const prior = (ev.analysis ?? {}) as Record<string, any>;
    const authoritative = prior.authoritative !== false;
    let providerError: string | undefined;
    let provider: ReturnType<ProviderResolver> = null;
    try {
      provider = providers(repo);
    } catch (e) {
      providerError = (e as Error).message.slice(0, 300);
    }

    // 1. Changed files (+ patches when a provider is available; patches are never stored)
    const loaded = await loadChangedFiles(ev, repo, provider);
    const files = loaded.files;
    const providerName = loaded.providerName;
    providerError = providerError ?? loaded.providerError;

    const categories = new Map<string, FileCategory>();
    for (const f of files) {
      categories.set(f.path, classifyFile(f.path));
      if (f.previousPath) categories.set(f.previousPath, classifyFile(f.previousPath));
    }
    const catCount: Partial<Record<FileCategory, number>> = {};
    for (const c of categories.values()) catCount[c] = (catCount[c] ?? 0) + 1;
    const signals = extractPatchSignals(files);
    const changeTypes = new Set<string>();
    if (signals.removedKeys.length || signals.addedKeys.length || signals.removedRequestFields.length || signals.addedRequestFields.length) changeTypes.add("field_change");
    if (signals.removedColumns.length || signals.addedColumns.length) changeTypes.add("schema_change");
    if (signals.removedRoutes.length || signals.addedRoutes.length) changeTypes.add("route_change");
    for (const c of categories.values()) if (SENSITIVE_CATEGORIES.has(c)) changeTypes.add(c);
    if (files.some((f) => f.status === "removed")) changeTypes.add("file_removed");
    if (files.some((f) => f.status === "renamed")) changeTypes.add("file_renamed");

    const result: AnalysisResult = {
      provider: providerName,
      files: files.length,
      categories: catCount,
      change_types: [...changeTypes],
      removed_identifiers: [...signals.removedKeys, ...signals.removedRequestFields, ...signals.removedColumns],
      added_identifiers: [...signals.addedKeys, ...signals.addedRequestFields, ...signals.addedColumns],
      removed_routes: signals.removedRoutes,
      added_routes: signals.addedRoutes,
      verified: 0,
      stale: 0,
      needs_review: 0,
      suggested_files: [],
      suggested_tests: [],
      provider_error: providerError,
    };

    const evidence = { commit_sha: ev.commitSha, pr_number: ev.prNumber, url: ev.url, branch: ev.branch };
    const shortSha = ev.commitSha?.slice(0, 7) ?? `PR #${ev.prNumber}`;
    const touched = new Set<string>();

    const addImpact = async (k: KnowledgeRow, kind: "stale" | "verification" | "dependent", status: string, reason: string, confidence: number, extra: Record<string, unknown>) => {
      await tx
        .insert(changeImpacts)
        .values({ organizationId, projectId: ev.projectId, changeEventId: ev.id, knowledgeId: k.id, impactStatus: status, kind, reason: reason.slice(0, 500), confidence, evidence: { ...evidence, ...extra } })
        .onConflictDoNothing();
      touched.add(k.id);
    };
    const addEvidence = async (k: KnowledgeRow, note: string, filePath?: string) => {
      await tx.insert(knowledgeSources).values({ organizationId, projectId: ev.projectId, knowledgeId: k.id, sourceType: "repository_evidence", externalRef: ev.url ?? `${repo.fullName}@${ev.commitSha}`, commitSha: ev.commitSha, prNumber: ev.prNumber, filePath: filePath ?? null, note: note.slice(0, 500) });
    };

    // 1b. A revert undoes what the reverted commit did to memory: records it marked stale (and that
    // nobody changed since) return to their earlier status, and its open impacts are resolved.
    if (authoritative && ev.eventType === "push") {
      const shas = Array.isArray(prior.reverts) ? (prior.reverts as unknown[]).map(String).filter((x) => /^[0-9a-f]{7,40}$/.test(x)) : [];
      const subjects = revertedSubjects(((prior.commits ?? []) as Array<{ message?: string }>).map((c) => c.message ?? ""));
      const conds = [
        ...shas.map((x) => (x.length === 40 ? eq(changeEvents.commitSha, x) : sql`${changeEvents.commitSha} like ${x + "%"}`)),
        ...(subjects.length ? [inArray(changeEvents.title, subjects)] : []),
      ];
      const originals = conds.length
        ? await tx
            .select()
            .from(changeEvents)
            .where(and(eq(changeEvents.repositoryId, repo.id), eq(changeEvents.eventType, "push"), ne(changeEvents.id, ev.id), lte(changeEvents.createdAt, ev.createdAt), or(...conds)))
            .orderBy(desc(changeEvents.createdAt))
            .limit(5)
        : [];
      for (const orig of originals) {
        const origShort = orig.commitSha?.slice(0, 7) ?? "";
        const open = await tx
          .select()
          .from(changeImpacts)
          .where(and(eq(changeImpacts.changeEventId, orig.id), inArray(changeImpacts.impactStatus, ["possible_impact", "needs_review", "confirmed_impact"])));
        for (const im of open) {
          const k = await tx.query.knowledgeItems.findFirst({ where: eq(knowledgeItems.id, im.knowledgeId) });
          if (!k) continue;
          if (im.kind === "stale" && k.status === "stale" && origShort && k.staleReason?.startsWith(origShort)) {
            const before = await tx.query.knowledgeVersions.findFirst({ where: and(eq(knowledgeVersions.knowledgeId, k.id), eq(knowledgeVersions.version, k.version - 1)) });
            const prev = String((before?.snapshot as Record<string, unknown> | undefined)?.status ?? "");
            if (prev === "verified" || prev === "reported" || prev === "disputed") {
              const reason = `${shortSha} reverted ${origShort}, which had marked this record stale`;
              await transitionInTx(tx, null, k, prev, reason, prev === "verified" ? { commitSha: ev.commitSha ?? undefined, verifiedBy: "system:revert" } : undefined);
              await addImpact(k, "verification", "resolved", reason, 0.8, { reverted_commit: orig.commitSha });
              result.restored = (result.restored ?? 0) + 1;
            }
          }
          await tx
            .update(changeImpacts)
            .set({ impactStatus: "resolved", reviewedAt: new Date(), reviewNote: `Reverted by ${shortSha}` })
            .where(eq(changeImpacts.id, im.id));
        }
      }
    }

    // 2. Knowledge linked to changed files
    const changedPaths = [...categories.keys()];
    const dirs = [...new Set(changedPaths.map(dirOf).filter(Boolean))];
    const linked = changedPaths.length
      ? await tx
          .select()
          .from(knowledgeItems)
          .where(
            and(
              eq(knowledgeItems.projectId, ev.projectId),
              notInArray(knowledgeItems.status, ["archived", "superseded"]),
              sql`(${knowledgeItems.filePaths} && ${pgArray(changedPaths)} or ${knowledgeItems.filePaths} && ${pgArray(dirs)} or exists (select 1 from unnest(${knowledgeItems.filePaths}) fp where right(fp, 1) = '/' and exists (select 1 from unnest(${pgArray(changedPaths)}) cp where cp like fp || '%')))`,
            ),
          )
      : [];

    const graceMs = 6 * 60 * 60 * 1000;
    // A renamed file is reported under its new path; records still cite the old one.
    const movedTo = new Map<string, string>();
    for (const f of files) if (f.status === "renamed" && f.previousPath) movedTo.set(f.previousPath, f.path);
    const deleted = new Set(files.filter((f) => f.status === "removed").map((f) => f.path));
    const removedFieldIds = [...signals.removedKeys, ...signals.removedRoutes, ...signals.removedColumns];
    const originLayers = (id: string) => new Set((signals.origins[id] ?? []).map((o) => layerOf(categories.get(o) ?? classifyFile(o))));
    /** Identifiers removed from one of the given files (a cited directory covers the files in it). */
    const removedFrom = (ids: string[], paths: string[]) =>
      ids.filter((id) => (signals.origins[id] ?? []).some((o) => paths.some((p) => p === o || (p.endsWith("/") && o.startsWith(p)) || movedTo.get(p) === o)));
    const addedIn = (paths: string[]) =>
      [...signals.addedKeys, ...signals.addedRequestFields, ...signals.addedRoutes].filter((id) => (signals.addedOrigins[id] ?? []).some((o) => paths.some((p) => p === o || movedTo.get(p) === o)));
    const affectedScopes = new Set(changedPaths.flatMap(scopeTokens));
    // Routes as the changed files define them after this change, to tell which endpoint lost a field.
    const routeCache = new Map<string, Promise<DetectedRoute[] | null>>();
    const routesAt = (path: string, ref: string | null | undefined) => {
      const key = `${ref}:${path}`;
      if (!routeCache.has(key)) {
        routeCache.set(
          key,
          provider && ref && isSafeRef(ref) && !ZERO_SHA.test(ref)
            ? provider.readFile(repo, path, ref, 400_000).then((t) => (t == null ? null : detectRoutes(path, t))).catch(() => null)
            : Promise.resolve(null),
        );
      }
      return routeCache.get(key)!;
    };
    const routesIn = (path: string) => (deleted.has(path) ? Promise.resolve(null) : routesAt(path, ev.commitSha));
    /** True when the contract's endpoint exists before and after the change with an identical handler. */
    const handlerUnchanged = async (k: KnowledgeRow, files: string[], after: DetectedRoute | undefined) => {
      const content = (k.content ?? {}) as Record<string, unknown>;
      if (!after?.handler || typeof content.path !== "string" || ev.eventType !== "push") return false;
      const before = findRoute((await routesAt(after.file, ev.beforeSha)) ?? [], typeof content.method === "string" ? content.method : undefined, content.path);
      return !!before?.handler && before.handler === after.handler && files.includes(after.file);
    };
    /**
     * For an API contract, drop removed identifiers its own endpoint still returns: renaming a field in
     * one handler must not mark every contract in the same file stale. Unknown (no file contents, or the
     * route is not found) keeps the identifier, so the check only ever removes false alarms.
     */
    const contractRoute = async (k: KnowledgeRow, files: string[]) => {
      const content = (k.content ?? {}) as Record<string, unknown>;
      if (k.type !== "api_contract" || typeof content.path !== "string") return undefined;
      const method = typeof content.method === "string" ? content.method : undefined;
      for (const f of files) {
        const route = findRoute((await routesIn(f)) ?? [], method, content.path);
        if (route) return route;
      }
      return undefined;
    };

    for (const k of linked) {
      const link = fileLink(k.filePaths, categories);
      const linkedFiles = [...link.exact, ...link.dir];
      if (!linkedFiles.length) continue;
      if (k.module) for (const t of scopeTokens(k.module)) affectedScopes.add(t);
      const sensitive = linkedFiles.some((p) => SENSITIVE_CATEGORIES.has(categories.get(p) ?? "other"));
      const text = knowledgeText(k);
      const content = (k.content ?? {}) as Record<string, unknown>;
      const mentionedRemoved = mentionedIdentifiers(text, removedFrom(removedFieldIds, linkedFiles));
      const route = k.type === "api_contract" ? await contractRoute(k, linkedFiles) : undefined;
      // The contract's own endpoint still returns it: the field went away elsewhere in the file.
      const fieldMentions = route ? mentionedRemoved.filter((id) => id.startsWith("/") || !route.responseFields.includes(id)) : mentionedRemoved;
      // A request input the handler stopped reading invalidates a contract that lists it as a
      // request field. Free text that mentions the same word may describe the response instead.
      const requestIds = removedFrom(signals.removedRequestFields, linkedFiles);
      const listedRequest = Array.isArray(content.request_fields) ? (content.request_fields as unknown[]).map(String) : [];
      const requestMentions = requestIds.filter((id) => listedRequest.includes(id));
      const looseRequest = mentionedIdentifiers(text, requestIds.filter((id) => !listedRequest.includes(id) && !fieldMentions.includes(id)));
      const invalidating = [...new Set([...fieldMentions, ...requestMentions])];
      const intent = INTENT_TYPES.has(k.type);
      const moved = k.filePaths.filter((p) => movedTo.has(p));
      const allDeleted = k.filePaths.length > 0 && k.filePaths.every((p) => deleted.has(p));
      const allCited = k.filePaths.length > 0 && k.filePaths.every((p) => categories.has(p) || (p.endsWith("/") && changedPaths.some((c) => c.startsWith(p))));
      const recordedBeforeChange = k.createdAt.getTime() <= ev.occurredAt.getTime() + graceMs;
      const listed = new Set([...listedRequest, ...(Array.isArray(content.response_fields) ? (content.response_fields as unknown[]).map(String) : [])]);
      // The commit changed the file but not this endpoint's handler: neither evidence nor a reason to review.
      const untouchedEndpoint = !invalidating.length && (await handlerUnchanged(k, linkedFiles, route));
      const unlistedAdded =
        k.type === "api_contract" && listed.size
          ? addedIn(linkedFiles).filter((id) => !id.startsWith("/") && !listed.has(id) && (!route || route.responseFields.includes(id)))
          : [];

      if (untouchedEndpoint) {
        // Decided: nothing to record, and the name-based pass below must not reconsider it.
        touched.add(k.id);
      } else if (invalidating.length && !intent) {
        // Field-level evidence: the record describes something the diff removed or renamed.
        const reason = `${shortSha} removed or renamed ${invalidating.map((m) => `\`${m}\``).join(", ")} in ${linkedFiles.slice(0, 3).join(", ")}`;
        await addImpact(k, "stale", "possible_impact", reason, 0.85, { files: linkedFiles, identifiers: invalidating });
        await addEvidence(k, `Possible invalidation: ${reason}`, linkedFiles[0]);
        if (authoritative && ["reported", "verified", "disputed"].includes(k.status)) {
          await transitionInTx(tx, null, k, "stale", reason);
          result.stale++;
        } else result.needs_review++;
      } else if (invalidating.length || looseRequest.length) {
        const ids = [...invalidating, ...looseRequest];
        const why = intent ? "check whether this still holds" : "the record may describe it in another sense";
        const reason = `${shortSha} removed or renamed ${ids.map((m) => `\`${m}\``).join(", ")} in ${linkedFiles.slice(0, 3).join(", ")}; ${why}`;
        await addImpact(k, "stale", "needs_review", reason, 0.6, { files: linkedFiles, identifiers: ids });
        result.needs_review++;
      } else if (moved.length) {
        // A moved file is not evidence that the code the record describes changed.
        const reason = `${shortSha} moved ${moved.slice(0, 3).map((p) => `${p} → ${movedTo.get(p)}`).join(", ")}; update the file references`;
        await addImpact(k, "stale", "needs_review", reason, 0.5, { files: moved, moved_to: moved.map((p) => movedTo.get(p)) });
        result.needs_review++;
      } else if (allDeleted && !intent && CODE_CLAIM_TYPES.has(k.type)) {
        const reason = `${shortSha} deleted every file this record describes: ${k.filePaths.slice(0, 3).join(", ")}`;
        await addImpact(k, "stale", "possible_impact", reason, 0.8, { files: k.filePaths });
        await addEvidence(k, `Possible invalidation: ${reason}`, k.filePaths[0]);
        if (authoritative && ["reported", "verified", "disputed"].includes(k.status)) {
          await transitionInTx(tx, null, k, "stale", reason);
          result.stale++;
        } else result.needs_review++;
      } else if (unlistedAdded.length) {
        const reason = `${shortSha} added ${unlistedAdded.slice(0, 5).map((m) => `\`${m}\``).join(", ")} in ${linkedFiles.slice(0, 3).join(", ")}, which this contract does not list`;
        await addImpact(k, "stale", "needs_review", reason, 0.55, { files: linkedFiles, identifiers: unlistedAdded });
        result.needs_review++;
      } else if (k.status === "reported" && k.sourceType === "agent_report" && !CODE_CLAIM_TYPES.has(k.type) && link.exact.length && authoritative) {
        // Decisions, tasks and questions are not proven by code; attach evidence only.
        await addEvidence(k, `Related code changed in ${shortSha}: ${link.exact.slice(0, 3).join(", ")}`, link.exact[0]);
      } else if (k.status === "reported" && k.sourceType === "agent_report" && allCited && recordedBeforeChange && authoritative) {
        // Intent ↔ evidence correlation: every file the agent cited changed in this commit.
        const reason = `Repository evidence: ${shortSha} changed all ${k.filePaths.length} file(s) cited by this report`;
        await addImpact(k, "verification", "resolved", reason, 0.75, { files: linkedFiles });
        await addEvidence(k, reason, linkedFiles[0]);
        await transitionInTx(tx, null, k, "verified", reason, { commitSha: ev.commitSha ?? undefined, verifiedBy: "system:repository_evidence" });
        result.verified++;
      } else if (k.status === "reported" && k.sourceType === "agent_report" && link.exact.length && authoritative) {
        const reason = `Partial evidence: ${shortSha} changed ${link.exact.length} of ${k.filePaths.length} cited file(s)`;
        await addImpact(k, "verification", "needs_review", reason, 0.5, { files: link.exact });
        await addEvidence(k, reason, link.exact[0]);
        result.needs_review++;
      } else if (sensitive || link.exact.length) {
        const reason = `${shortSha} changed ${sensitive ? "API/database " : ""}file(s) this record references: ${linkedFiles.slice(0, 3).join(", ")}`;
        await addImpact(k, "stale", "needs_review", reason, sensitive ? 0.55 : 0.35, { files: linkedFiles });
        result.needs_review++;
      }
    }

    // 3. Records that reference removed identifiers without file links (e.g. frontend modules).
    // A common name such as `status` exists in many modules, so a record qualifies only when
    // it belongs to a module the change touched and its layer can see the change (see layersConnect).
    // Routes are specific enough to match on their own.
    const meaningful = removedFieldIds.filter((id) => id.startsWith("/") || id.length >= 4);
    if (meaningful.length) {
      const tsq = buildOrTsQuery(meaningful.map((m) => m.replace(/[^A-Za-z0-9]+/g, " ")).join(" "));
      if (tsq) {
        const rows = await tx
          .select()
          .from(knowledgeItems)
          .where(
            and(
              eq(knowledgeItems.projectId, ev.projectId),
              notInArray(knowledgeItems.status, ["archived", "superseded"]),
              touched.size ? notInArray(knowledgeItems.id, [...touched]) : sql`true`,
              sql`${knowledgeItems.search} @@ to_tsquery('english', ${tsq})`,
            ),
          )
          .limit(40);
        for (const k of rows) {
          const layers = recordLayers(k.type, k.filePaths);
          const own = [...(k.module ? scopeTokens(k.module) : []), ...k.filePaths.flatMap(scopeTokens)];
          const inScope = !own.length || own.some((t) => affectedScopes.has(t));
          const mentions = mentionedIdentifiers(knowledgeText(k), meaningful).filter((id) => id.startsWith("/") || (inScope && layersConnect(originLayers(id), layers)));
          if (!mentions.length) continue;
          await addImpact(k, "dependent", "needs_review", `References ${mentions.map((m) => `\`${m}\``).join(", ")}, which ${shortSha} removed or renamed`, 0.45, { identifiers: mentions });
          result.needs_review++;
          if (result.needs_review > 25) break;
        }
      }
    }

    // 4. Explicit dependents of anything that just went stale
    const staleIds = (await tx.select({ knowledgeId: changeImpacts.knowledgeId }).from(changeImpacts).where(and(eq(changeImpacts.changeEventId, ev.id), eq(changeImpacts.impactStatus, "possible_impact")))).map((r) => r.knowledgeId);
    if (staleIds.length) {
      const deps = await tx
        .select({ k: knowledgeItems, toId: knowledgeRelations.toId })
        .from(knowledgeRelations)
        .innerJoin(knowledgeItems, eq(knowledgeItems.id, knowledgeRelations.fromId))
        .where(and(inArray(knowledgeRelations.toId, staleIds), inArray(knowledgeRelations.relationType, ["depends_on", "implements", "relates_to"]), notInArray(knowledgeItems.status, ["archived", "superseded"])));
      for (const d of deps) {
        if (touched.has(d.k.id)) continue;
        await addImpact(d.k, "dependent", "needs_review", `Linked to a record that ${shortSha} may have invalidated`, 0.5, { depends_on: d.toId });
        result.needs_review++;
      }
    }

    // 5. Likely affected code and tests (suggestions only; never modified automatically)
    if (provider && ev.commitSha && provider.grep) {
      const ids = signals.removedKeys.filter((k) => k.length >= 3).slice(0, 8);
      try {
        const hits = await provider.grep(repo, ev.commitSha, ids);
        const seen = new Set<string>();
        for (const h of hits) {
          if (categories.has(h.path) || seen.has(h.path)) continue;
          const cat = classifyFile(h.path);
          if (!["frontend", "test", "source", "api_route", "api_schema"].includes(cat)) continue;
          seen.add(h.path);
          result.suggested_files.push({ path: h.path, reason: `still references \`${h.identifier}\` (${cat})` });
          if (result.suggested_files.length >= 20) break;
        }
      } catch {
        /* suggestions are best effort */
      }
    }
    if (provider && ev.commitSha) {
      try {
        const all = await provider.listFiles(repo, ev.commitSha);
        const stems = [...categories.entries()].filter(([, c]) => c !== "test" && c !== "docs").map(([p]) => p.split("/").pop()!.split(".")[0]!.toLowerCase()).filter((s) => s.length >= 3);
        result.suggested_tests = all.filter((f) => classifyFile(f) === "test" && stems.some((s) => f.toLowerCase().includes(s))).slice(0, 15);
      } catch {
        /* best effort */
      }
    }

    await tx
      .update(changeEvents)
      .set({
        status: "analysed",
        error: providerError ?? null,
        changedFiles: files.slice(0, 300).map((f) => ({ path: f.path, status: f.status, previous_path: f.previousPath, additions: f.additions, deletions: f.deletions, binary: f.binary, category: categories.get(f.path) })),
        analysis: { ...prior, ...result },
      })
      .where(eq(changeEvents.id, ev.id));

    if (result.stale || result.needs_review) {
      await notifyProject(tx, organizationId, ev.projectId, {
        kind: result.stale ? "knowledge.stale" : "change.review",
        title: result.stale ? `${result.stale} knowledge record(s) may be stale after ${shortSha}` : `${result.needs_review} item(s) need review after ${shortSha}`,
        body: ev.title,
        link: `/projects/${ev.projectId}/changes/${ev.id}`,
      });
    }
    await audit(tx, null, { action: "github.change_analysed", organizationId, projectId: ev.projectId, targetType: "change_event", targetId: ev.id, metadata: { verified: result.verified, stale: result.stale, needs_review: result.needs_review, provider: providerName } });
    return result;
  });
}

// ── Human review of impacts ──────────────────────────────────────────

export async function reviewImpact(dbs: Databases, actor: Actor, projectId: string, impactId: string, input: z.infer<typeof reviewImpactSchema>) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "knowledge.update");
    if (!/^[0-9a-f-]{36}$/i.test(impactId)) throw notFound("Impact");
    const impact = await tx.query.changeImpacts.findFirst({ where: and(eq(changeImpacts.id, impactId), eq(changeImpacts.projectId, projectId)) });
    if (!impact) throw notFound("Impact");
    const k = (await tx.query.knowledgeItems.findFirst({ where: eq(knowledgeItems.id, impact.knowledgeId) }))!;
    const note = input.note ?? "";
    if (input.impact_status === "confirmed_impact" && ["reported", "verified", "disputed"].includes(k.status)) {
      await transitionInTx(tx, actor, k, "stale", `Impact confirmed: ${impact.reason}${note ? ` — ${note}` : ""}`);
    }
    if (input.impact_status === "no_impact" && k.status === "stale") {
      const otherOpen = await tx.query.changeImpacts.findFirst({
        where: and(eq(changeImpacts.knowledgeId, k.id), sql`${changeImpacts.id} <> ${impact.id}`, inArray(changeImpacts.impactStatus, ["possible_impact", "confirmed_impact"])),
      });
      if (!otherOpen) {
        // Restore the status the record had before it went stale.
        const versions = await tx.query.knowledgeVersions.findMany({ where: eq(knowledgeVersions.knowledgeId, k.id), orderBy: (v, { desc }) => desc(v.version), limit: 10 });
        const before = versions.map((v) => (v.snapshot as { status: string }).status).find((s) => s !== "stale") as KnowledgeStatus | undefined;
        await transitionInTx(tx, actor, k, before === "verified" ? "verified" : "reported", `Impact dismissed: ${note || "no impact"}`, { verifiedBy: before === "verified" ? `user:${actor.userId}` : undefined });
      }
    }
    const [u] = await tx
      .update(changeImpacts)
      .set({ impactStatus: input.impact_status, reviewedByUserId: actor.userId, reviewedAt: new Date(), reviewNote: note || null })
      .where(eq(changeImpacts.id, impact.id))
      .returning();
    await audit(tx, actor, { action: "change_impact.review", projectId, targetType: "change_impact", targetId: impact.id, metadata: { from: impact.impactStatus, to: input.impact_status } });
    return u;
  });
}

export async function listChangeEvents(dbs: Databases, actor: Actor, projectId: string, limit = 50) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "project.read");
    const events = await tx.query.changeEvents.findMany({ where: eq(changeEvents.projectId, projectId), orderBy: (c, { desc }) => desc(c.occurredAt), limit: Math.min(limit, 200) });
    const counts = events.length
      ? await tx
          .select({ id: changeImpacts.changeEventId, status: changeImpacts.impactStatus, n: sql<number>`count(*)::int` })
          .from(changeImpacts)
          .where(inArray(changeImpacts.changeEventId, events.map((e) => e.id)))
          .groupBy(changeImpacts.changeEventId, changeImpacts.impactStatus)
      : [];
    return events.map((e) => ({ ...e, impactCounts: Object.fromEntries(counts.filter((c) => c.id === e.id).map((c) => [c.status, c.n])) }));
  });
}

export async function getChangeEvent(dbs: Databases, actor: Actor, projectId: string, eventId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "project.read");
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) throw notFound("Change event");
    const ev = await tx.query.changeEvents.findFirst({ where: and(eq(changeEvents.id, eventId), eq(changeEvents.projectId, projectId)) });
    if (!ev) throw notFound("Change event");
    const impacts = await tx
      .select({ impact: changeImpacts, knowledge: { id: knowledgeItems.id, title: knowledgeItems.title, type: knowledgeItems.type, status: knowledgeItems.status } })
      .from(changeImpacts)
      .innerJoin(knowledgeItems, eq(knowledgeItems.id, changeImpacts.knowledgeId))
      .where(eq(changeImpacts.changeEventId, ev.id))
      .orderBy(desc(changeImpacts.confidence));
    return { event: ev, impacts };
  });
}

export async function listOpenImpacts(dbs: Databases, actor: Actor, projectId: string) {
  return withTenant(dbs.app, actor.organizationId, async (tx) => {
    await requireProject(dbs, tx, actor, projectId, "project.read");
    return tx
      .select({ impact: changeImpacts, knowledge: { id: knowledgeItems.id, title: knowledgeItems.title, type: knowledgeItems.type, status: knowledgeItems.status }, event: { id: changeEvents.id, title: changeEvents.title, commitSha: changeEvents.commitSha, prNumber: changeEvents.prNumber, occurredAt: changeEvents.occurredAt } })
      .from(changeImpacts)
      .innerJoin(knowledgeItems, eq(knowledgeItems.id, changeImpacts.knowledgeId))
      .innerJoin(changeEvents, eq(changeEvents.id, changeImpacts.changeEventId))
      .where(and(eq(changeImpacts.projectId, projectId), inArray(changeImpacts.impactStatus, ["possible_impact", "needs_review"])))
      .orderBy(desc(changeImpacts.createdAt))
      .limit(100);
  });
}

export { AppError };
