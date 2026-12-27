import { and, eq, like, notInArray } from "drizzle-orm";
import { knowledgeItems, repositories, withTenant, type Databases, type Tx } from "@devmemory/db";
import type { CreateKnowledgeInput } from "@devmemory/shared";
import { configKeys, detectLanguages, detectRoutes, fastapiPrefixes, parseManifests, topLevelModules, classifyFile, withFastapiPrefixes, type DetectedRoute } from "./analysis.js";
import { audit } from "./audit.js";
import { sha256Hex } from "./crypto.js";
import type { ProviderResolver } from "./providers.js";
import { createKnowledgeInTx, enqueueIrysSync, transitionInTx, writeVersion } from "./knowledge.js";

/** A repository-scan reads at most this many route candidate files and keeps at most this many routes. */
const MAX_ROUTE_FILES = 200;
const MAX_ROUTES = 150;
const MANIFESTS = /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|go\.mod)$/;

/**
 * Create-or-update a repository-scan record keyed by a stable idempotency key.
 * Re-scans only bump the version when the derived content actually changed.
 */
async function upsertScanItem(dbs: Databases, tx: Tx, projectId: string, key: string, input: Omit<CreateKnowledgeInput, "idempotency_key" | "related_ids" | "pinned"> & { pinned?: boolean }, commitSha: string, fileHashes: Record<string, string>) {
  const existing = await tx.query.knowledgeItems.findFirst({ where: and(eq(knowledgeItems.projectId, projectId), eq(knowledgeItems.idempotencyKey, key)) });
  const contentHash = sha256Hex(JSON.stringify([input.title, input.summary, input.content, input.file_paths]));
  if (!existing) {
    const { item } = await createKnowledgeInTx(
      dbs,
      tx,
      null,
      projectId,
      { ...input, pinned: input.pinned ?? false, related_ids: [], idempotency_key: key, commit_sha: commitSha },
      { sourceType: "repository_scan", status: "verified", extraSources: input.file_paths.slice(0, 5).map((p) => ({ sourceType: "repository_scan", commitSha, filePath: p, contentHash: fileHashes[p] })) },
    );
    return { item, changed: true };
  }
  const prevHash = sha256Hex(JSON.stringify([existing.title, existing.summary, existing.content, existing.filePaths]));
  if (prevHash === contentHash) {
    await tx.update(knowledgeItems).set({ lastVerifiedCommit: commitSha, verifiedAt: new Date() }).where(eq(knowledgeItems.id, existing.id));
    return { item: existing, changed: false };
  }
  const [u] = await tx
    .update(knowledgeItems)
    .set({ title: input.title, summary: input.summary, content: input.content, filePaths: input.file_paths, module: input.module ?? null, tags: input.tags, status: "verified", staleReason: null, verifiedAt: new Date(), verifiedBy: "system:repository_scan", lastVerifiedCommit: commitSha, version: existing.version + 1, updatedAt: new Date() })
    .where(eq(knowledgeItems.id, existing.id))
    .returning();
  await writeVersion(tx, u!, null, `repository re-scan at ${commitSha.slice(0, 7)}`);
  await enqueueIrysSync(tx, u!);
  return { item: u!, changed: true };
}

export async function scanRepository(dbs: Databases, providers: ProviderResolver, organizationId: string, repositoryId: string, ref?: string) {
  const repo = await withTenant(dbs.app, organizationId, (tx) => tx.query.repositories.findFirst({ where: eq(repositories.id, repositoryId) }));
  if (!repo) throw new Error("repository not found");
  let provider: ReturnType<ProviderResolver> = null;
  let reason = `No ${repo.provider === "gitlab" ? "GitLab" : "GitHub"} credentials for this repository; scan skipped (webhook metadata is still captured)`;
  try {
    provider = providers(repo);
  } catch (e) {
    reason = `Repository provider unavailable: ${(e as Error).message}`.slice(0, 300);
  }
  if (!provider) {
    await withTenant(dbs.app, organizationId, (tx) => tx.update(repositories).set({ lastError: reason }).where(eq(repositories.id, repo.id)));
    return { skipped: true as const };
  }
  const commitSha = await provider.resolveRef(repo, ref ?? repo.defaultBranch);
  const head = commitSha;
  const files = await provider.listFiles(repo, head);

  const manifests: Record<string, string> = {};
  for (const f of files.filter((p) => MANIFESTS.test(p) && p.split("/").length <= 3).slice(0, 15)) {
    const text = await provider.readFile(repo, f, head, 200_000);
    if (text) manifests[f] = text;
  }
  const manifest = parseManifests(manifests);
  const languages = detectLanguages(files);
  const modules = topLevelModules(files);
  const envExample = files.find((f) => /(^|\/)\.env\.example$/.test(f));
  const keys = envExample ? configKeys((await provider.readFile(repo, envExample, head, 50_000)) ?? "") : [];
  const ci = files.filter((f) => classifyFile(f) === "ci").slice(0, 10);
  const tests = files.filter((f) => classifyFile(f) === "test");
  const openapi = files.filter((f) => /openapi|swagger/i.test(f)).slice(0, 5);
  const readme = files.find((f) => /^readme\.md$/i.test(f));
  const readmeText = readme ? ((await provider.readFile(repo, readme, head, 100_000)) ?? "") : "";
  const readmeSummary = readmeText.replace(/[#>*`_]/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 4).join(" ").slice(0, 400);

  // Route files first (routes/, api/, controllers/), then other source files.
  const candidates = files
    .filter((f) => ["api_route", "source"].includes(classifyFile(f)) && /\.(ts|js|mjs|py)$/.test(f) && !/(^|\/)(node_modules|dist|build)\//.test(f))
    .sort((a, b) => Number(classifyFile(b) === "api_route") - Number(classifyFile(a) === "api_route"));
  const routeFiles = candidates.slice(0, MAX_ROUTE_FILES);
  let detected: DetectedRoute[] = [];
  const hashes: Record<string, string> = {};
  const texts: Record<string, string> = {};
  for (const f of routeFiles) {
    const text = await provider.readFile(repo, f, head, 150_000);
    if (!text) continue;
    const found = detectRoutes(f, text);
    if (found.length) hashes[f] = sha256Hex(text);
    if (f.endsWith(".py") && (found.length || text.includes("include_router"))) texts[f] = text;
    detected.push(...found);
    if (detected.length >= MAX_ROUTES) break;
  }
  detected = withFastapiPrefixes(detected, fastapiPrefixes(texts));
  const seenRoute = new Set<string>();
  const routes = detected.filter((r) => (seenRoute.has(r.method + r.path) ? false : (seenRoute.add(r.method + r.path), true))).slice(0, MAX_ROUTES);
  // Only a scan that read every candidate file may retire route records it no longer finds.
  const complete = candidates.length <= MAX_ROUTE_FILES && detected.length < MAX_ROUTES;

  const counters = { created_or_updated: 0, unchanged: 0, archived: 0 };
  await withTenant(dbs.app, organizationId, async (tx) => {
    const tally = (r: { changed: boolean }) => (r.changed ? counters.created_or_updated++ : counters.unchanged++);
    tally(
      await upsertScanItem(dbs, tx, repo.projectId, `scan:${repo.id}:architecture`, {
        type: "architecture",
        title: `Repository architecture: ${repo.fullName}`,
        summary: [`${languages.slice(0, 3).map((l) => l.language).join(", ") || "Unknown language"} repository`, manifest.frameworks.length ? `using ${manifest.frameworks.slice(0, 8).join(", ")}` : "", readmeSummary ? `— ${readmeSummary}` : ""].filter(Boolean).join(" "),
        content: { languages, frameworks: manifest.frameworks, package_manager: manifest.packageManager, top_level_modules: modules, entry_points: files.filter((f) => /(^|\/)(index|main|server|app)\.(ts|js|py|go)$/.test(f)).slice(0, 10), ci_workflows: ci, openapi_files: openapi, config_keys: keys, test_file_count: tests.length },
        file_paths: Object.keys(manifests).slice(0, 10),
        tags: ["repository-scan"],
        pinned: true,
      }, commitSha, hashes),
    );
    if (Object.keys(manifest.scripts).length) {
      tally(
        await upsertScanItem(dbs, tx, repo.projectId, `scan:${repo.id}:commands`, {
          type: "convention",
          title: "Build, run and test commands",
          summary: ["test", "build", "dev", "start", "lint"].filter((s) => manifest.scripts[s]).map((s) => `${s}: \`${manifest.scripts[s]}\``).join("; "),
          content: { scripts: manifest.scripts },
          file_paths: ["package.json"],
          tags: ["repository-scan", "commands"],
        }, commitSha, hashes),
      );
    }
    for (const m of modules.slice(0, 10)) {
      tally(
        await upsertScanItem(dbs, tx, repo.projectId, `scan:${repo.id}:module:${m.dir}`, {
          type: "module",
          title: `Module: ${m.dir}`,
          summary: `${m.files} file(s) under ${m.dir}/`,
          content: { directory: m.dir, file_count: m.files },
          file_paths: [`${m.dir}/`],
          module: m.dir.split("/").pop(),
          tags: ["repository-scan"],
        }, commitSha, hashes),
      );
    }
    for (const r of routes) {
      tally(
        await upsertScanItem(dbs, tx, repo.projectId, `scan:${repo.id}:route:${r.method}:${r.path}`, {
          type: "api_contract",
          title: `${r.method} ${r.path}`,
          summary: `Detected in ${r.file}${r.responseFields.length ? `; response fields: ${r.responseFields.join(", ")}` : ""}`,
          content: { method: r.method, path: r.path, handler_file: r.file, response_fields: r.responseFields, detection: "static pattern match" },
          file_paths: [r.file],
          module: r.file.split("/").slice(-2, -1)[0],
          tags: ["repository-scan", "api"],
        }, commitSha, hashes),
      );
    }
    if (complete) {
      // Routes this scan no longer finds (removed, or re-detected under a mount prefix) are archived, so
      // agents do not get endpoints that do not exist. Records a person or agent wrote are never touched.
      const keep = routes.map((r) => `scan:${repo.id}:route:${r.method}:${r.path}`);
      const gone = await tx
        .select()
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.projectId, repo.projectId), eq(knowledgeItems.sourceType, "repository_scan"), like(knowledgeItems.idempotencyKey, `scan:${repo.id}:route:%`), notInArray(knowledgeItems.status, ["archived", "superseded"]), keep.length ? notInArray(knowledgeItems.idempotencyKey, keep) : undefined));
      for (const k of gone) {
        await transitionInTx(tx, null, k, "archived", `Repository scan at ${commitSha.slice(0, 7)} no longer finds ${k.title}`);
        counters.archived++;
      }
    }
    await tx.update(repositories).set({ scannedCommitSha: commitSha, lastError: null }).where(eq(repositories.id, repo.id));
    await audit(tx, null, { action: "repository.scanned", organizationId, projectId: repo.projectId, targetType: "repository", targetId: repo.id, metadata: { files: files.length, routes: routes.length, ...counters } });
  });
  return { skipped: false as const, files: files.length, routes: routes.length, ...counters };
}
