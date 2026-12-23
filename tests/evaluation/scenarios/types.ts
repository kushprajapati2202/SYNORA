/**
 * A scenario for the agent benchmark: a repository with history, the team
 * knowledge recorded over MCP as that history happened, team notes in two
 * states, and tasks with hidden checks.
 */

export interface Workspace {
  dir: string;
  /** Every line the agent added: the diff against the base commit, new files included. */
  added: string;
  /** A file's content after the agent finished, or "" if it does not exist. */
  read(p: string): string;
}

export type Check = { name: string; fact: string; test: (ws: Workspace) => boolean };

export interface Task {
  id: string;
  prompt: string;
  /** What kind of knowledge the task depends on. */
  depends_on: string;
  checks: Check[];
}

/**
 * One step of the project's history, in order.
 * - commit: written to git; in condition C also delivered to DevMemory as a signed push webhook.
 * - record: an MCP tool call by a teammate's agent (project_id is added). Set `ref` to name the
 *   result; the string "$ref:<name>" anywhere in later args is replaced by that record's id.
 */
export type Step =
  | { commit: string; write?: Record<string, string>; remove?: string[]; move?: Array<[string, string]> }
  | { record: string; args: Record<string, unknown>; ref?: string };

export interface Scenario {
  id: string;
  project: { description: string; framework: string };
  /** Message of the first commit. */
  initialCommit: string;
  /** Display name of the teammate whose agent records knowledge in condition C. */
  teammate: string;
  /** Files in the first commit. */
  initial: Record<string, string>;
  steps: Step[];
  /** NOTES.md as a diligent teammate would keep it today (condition B-fresh). */
  notesFresh: string;
  /** NOTES.md as last edited before the later steps (condition B-stale). */
  notesStale: string;
  tasks: Task[];
}
