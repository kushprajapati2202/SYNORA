/**
 * Shared contracts between API, MCP server, worker and web dashboard.
 * Frontend and backend must not invent knowledge schemas independently (PRD §22).
 */
import { z } from "zod";

// ── Enumerations ─────────────────────────────────────────────────────

export const KNOWLEDGE_TYPES = [
  "architecture",
  "decision",
  "api_contract",
  "database_model",
  "module",
  "dependency",
  "implementation",
  "bug",
  "task",
  "question",
  "test_evidence",
  "change",
  "convention",
  "risk",
  "observation",
] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];

export const KNOWLEDGE_STATUSES = ["reported", "verified", "disputed", "stale", "superseded", "archived"] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number];

export const SOURCE_TYPES = ["agent_report", "repository_scan", "repository_evidence", "human", "system"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const RELATION_TYPES = ["depends_on", "supports", "contradicts", "supersedes", "implements", "relates_to"] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

export const IMPACT_STATUSES = ["possible_impact", "needs_review", "confirmed_impact", "no_impact", "resolved"] as const;
export type ImpactStatus = (typeof IMPACT_STATUSES)[number];

export const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PROJECT_ROLES = ["lead", "developer", "viewer"] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const TOOL_TYPES = ["claude_code", "codex", "antigravity", "other"] as const;
export type ToolType = (typeof TOOL_TYPES)[number];

export const PERMISSIONS = [
  "project.read",
  "project.update",
  "knowledge.read",
  "knowledge.create",
  "knowledge.update",
  "knowledge.verify",
  "knowledge.delete",
  "repository.manage",
  "agent.manage",
  "member.manage",
  "audit.read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** The only scopes an agent installation may ever hold. */
export const AGENT_SCOPES = ["project.read", "knowledge.read", "knowledge.create", "knowledge.update"] as const satisfies readonly Permission[];
export type AgentScope = (typeof AGENT_SCOPES)[number];

/**
 * Lifecycle transitions (FR-13). A newer record never silently erases history:
 * every transition writes a knowledge_versions row.
 */
export const STATUS_TRANSITIONS: Record<KnowledgeStatus, readonly KnowledgeStatus[]> = {
  reported: ["verified", "disputed", "stale", "superseded", "archived"],
  verified: ["disputed", "stale", "superseded", "archived"],
  disputed: ["verified", "stale", "superseded", "archived", "reported"],
  stale: ["verified", "disputed", "superseded", "archived", "reported"],
  superseded: ["archived"],
  archived: ["reported"],
};

export function canTransition(from: KnowledgeStatus, to: KnowledgeStatus): boolean {
  return STATUS_TRANSITIONS[from].includes(to);
}

// ── Limits ───────────────────────────────────────────────────────────

export const LIMITS = {
  titleMax: 200,
  summaryMax: 2_000,
  contentJsonMax: 20_000,
  filePathsMax: 50,
  tagsMax: 20,
  contextDefaultChars: 12_000,
  contextMaxChars: 40_000,
  searchMaxResults: 50,
} as const;

// ── Reusable validators ──────────────────────────────────────────────

const filePath = z
  .string()
  .min(1)
  .max(400)
  .refine((p) => !p.includes("..") && !p.startsWith("/"), "file paths must be repository-relative")
  .transform((p) => p.replace(/^\.\//, ""));

const boundedJson = z
  .record(z.string(), z.unknown())
  .refine((v) => JSON.stringify(v).length <= LIMITS.contentJsonMax, `content must be under ${LIMITS.contentJsonMax} characters`);

export const uuidSchema = z.string().uuid();

export const knowledgeCommon = {
  title: z.string().trim().min(3).max(LIMITS.titleMax),
  summary: z.string().trim().max(LIMITS.summaryMax).default(""),
  module: z.string().trim().max(120).optional(),
  file_paths: z.array(filePath).max(LIMITS.filePathsMax).default([]),
  tags: z.array(z.string().trim().min(1).max(40)).max(LIMITS.tagsMax).default([]),
  confidence: z.number().min(0).max(1).optional(),
  related_ids: z.array(uuidSchema).max(20).default([]),
  commit_sha: z.string().regex(/^[0-9a-f]{7,40}$/i).optional(),
  idempotency_key: z.string().min(8).max(120).optional(),
};

// ── REST payloads ────────────────────────────────────────────────────

export const createKnowledgeSchema = z.object({
  type: z.enum(KNOWLEDGE_TYPES),
  ...knowledgeCommon,
  content: boundedJson.default({}),
  pinned: z.boolean().default(false),
});
export type CreateKnowledgeInput = z.infer<typeof createKnowledgeSchema>;

export const updateKnowledgeSchema = z.object({
  title: knowledgeCommon.title.optional(),
  summary: z.string().trim().max(LIMITS.summaryMax).optional(),
  content: boundedJson.optional(),
  module: z.string().trim().max(120).nullable().optional(),
  file_paths: z.array(filePath).max(LIMITS.filePathsMax).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(LIMITS.tagsMax).optional(),
  pinned: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500),
});

export const transitionKnowledgeSchema = z.object({
  status: z.enum(KNOWLEDGE_STATUSES),
  reason: z.string().trim().min(3).max(500),
  superseded_by_id: uuidSchema.optional(),
});

export const searchKnowledgeSchema = z.object({
  q: z.string().trim().max(300).optional(),
  type: z.enum(KNOWLEDGE_TYPES).optional(),
  status: z.enum(KNOWLEDGE_STATUSES).optional(),
  source_type: z.enum(SOURCE_TYPES).optional(),
  module: z.string().max(120).optional(),
  since: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(LIMITS.searchMaxResults).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
export type SearchKnowledgeInput = z.infer<typeof searchKnowledgeSchema>;

export const contextRequestSchema = z.object({
  task_description: z.string().trim().min(3).max(2_000),
  purpose: z.enum(["implement", "review", "debug", "onboard", "plan", "test"]).optional(),
  file_paths: z.array(filePath).max(LIMITS.filePathsMax).default([]),
  module: z.string().max(120).optional(),
  max_chars: z.number().int().min(1_000).max(LIMITS.contextMaxChars).default(LIMITS.contextDefaultChars),
});
export type ContextRequest = z.infer<typeof contextRequestSchema>;

export const reviewImpactSchema = z.object({
  impact_status: z.enum(["confirmed_impact", "no_impact", "resolved", "needs_review"]),
  note: z.string().trim().max(500).optional(),
});

// ── Context package returned to agents (FR-07) ───────────────────────

export interface ContextFact {
  id: string;
  type: KnowledgeType;
  title: string;
  summary: string;
  content?: Record<string, unknown>;
  status: KnowledgeStatus;
  source_type: SourceType;
  confidence: number;
  module: string | null;
  file_paths: string[];
  last_verified_commit: string | null;
  verified_at: string | null;
  updated_at: string;
  version: number;
  score: number;
}

export interface ContextPackage {
  project: { id: string; name: string; description: string; framework: string | null };
  task: string;
  generated_at: string;
  overview: ContextFact[];
  architecture: ContextFact[];
  decisions: ContextFact[];
  contracts: ContextFact[];
  modules: ContextFact[];
  open_tasks: ContextFact[];
  known_issues: ContextFact[];
  recent_changes: Array<{
    id: string;
    event_type: string;
    title: string;
    commit_sha: string | null;
    pr_number: number | null;
    occurred_at: string;
    files: string[];
  }>;
  warnings: Array<{ knowledge_id?: string; change_event_id?: string; status: string; message: string }>;
  truncated: boolean;
  notice: string;
  /** Present when a language model re-ranked the package: what it removed as unrelated to the task. */
  ai_filter?: {
    model: string;
    status: "applied" | "skipped" | "failed" | "timeout";
    ms: number;
    removed: Array<{ id: string; type: string; title: string; section: string; relevance: number }>;
  };
}
