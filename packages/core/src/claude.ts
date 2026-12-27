/**
 * Claude or Gemini, for the two optional language-model features. Both are off by default.
 * Provider: DEVMEMORY_AI_PROVIDER (see aiProviderFromEnv); Gemini lives in gemini.ts.
 *
 * - Semantic review of code changes (semantic-stage.ts), run by the worker.
 *     DEVMEMORY_SEMANTIC_REVIEW     off (default) | advisory | assertive
 *     DEVMEMORY_SEMANTIC_MODEL      default claude-opus-5-5
 *     DEVMEMORY_SEMANTIC_EFFORT     low | medium (default) | high
 * - Re-ranking of context packages (rerank.ts), run by the API.
 *     DEVMEMORY_CONTEXT_RERANK      off (default) | on
 *     DEVMEMORY_RERANK_MODEL        default claude-opus-5-5
 *     DEVMEMORY_RERANK_EFFORT       low (default) | medium | high
 *     DEVMEMORY_RERANK_TIMEOUT_MS   default 8000; on timeout the package is returned unranked
 *
 * Credentials: ANTHROPIC_API_KEY, or any credential the Anthropic SDK resolves.
 *
 * Privacy: when on, code diffs and the text of knowledge records are sent to the Anthropic API.
 * Turn these on only for projects whose owner has agreed to that.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { ContextReranker } from "./rerank.js";
import { llmReranker } from "./rerank.js";
import { geminiCompleter } from "./gemini.js";
import type { CompletionResult, TextCompleter } from "./semantic-review.js";
import type { SemanticMode, SemanticStageOptions } from "./semantic-stage.js";

/** USD per million tokens (input, output). Used only to report cost; unknown models report null. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** The reviewer must answer with one verdict per record; the schema makes that output well-formed. */
const VERDICT_SCHEMA = {
  type: "object",
  properties: {
    judgements: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          verdict: { type: "string", enum: ["invalidated", "review", "unaffected"] },
          confidence: { type: "number" },
          reason: { type: "string" },
        },
        required: ["id", "verdict", "confidence", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["judgements"],
  additionalProperties: false,
};

type Effort = "low" | "medium" | "high";

export function claudeCompleter(opts: { model?: string; effort?: Effort; client?: Anthropic; schema?: Record<string, unknown> } = {}): TextCompleter {
  const model = opts.model ?? "claude-opus-5-5";
  const effort = opts.effort ?? "medium";
  const schema = opts.schema ?? VERDICT_SCHEMA;
  const client = opts.client ?? new Anthropic({ maxRetries: 3 });
  return {
    name: model,
    async complete(prompt: string): Promise<CompletionResult> {
      const response = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        // On a policy decline the API re-runs the request on a fallback model chosen by refusal category.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort, format: { type: "json_schema", schema } },
        messages: [{ role: "user", content: prompt }],
      });
      if (response.stop_reason === "refusal") throw new Error(`reviewer declined: ${response.stop_details?.type === "refusal" ? (response.stop_details.category ?? "unspecified") : "unspecified"}`);
      if (response.stop_reason === "max_tokens") throw new Error("reviewer output was cut off at max_tokens");
      const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const price = PRICES[response.model] ?? PRICES[model];
      const input = response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
      return {
        text,
        inputTokens: input,
        outputTokens: response.usage.output_tokens,
        costUsd: price ? Math.round(((input * price[0] + response.usage.output_tokens * price[1]) / 1e6) * 1e5) / 1e5 : null,
      };
    },
  };
}

export type AiProvider = "anthropic" | "vertex";

/** DEVMEMORY_AI_PROVIDER = anthropic (default) | vertex (Gemini on Vertex AI, billed to GOOGLE_CLOUD_PROJECT). */
export function aiProviderFromEnv(env: NodeJS.ProcessEnv = process.env): AiProvider {
  const raw = (env.DEVMEMORY_AI_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "vertex" || raw === "vertex-ai" || raw === "gemini") return "vertex";
  if (raw === "anthropic" || raw === "claude" || raw === "") return "anthropic";
  throw new Error(`DEVMEMORY_AI_PROVIDER must be anthropic or vertex (got ${raw})`);
}

function completerFor(env: NodeJS.ProcessEnv, model: string | undefined, effort: Effort, schema: Record<string, unknown>): TextCompleter {
  const provider = aiProviderFromEnv(env);
  // A Claude model name left over from .env.example means "use the provider's default".
  const geminiModel = model?.startsWith("claude") ? undefined : model;
  if (provider === "vertex") {
    const project = env.DEVMEMORY_VERTEX_PROJECT || env.GOOGLE_CLOUD_PROJECT;
    if (!project) throw new Error("DEVMEMORY_AI_PROVIDER=vertex needs GOOGLE_CLOUD_PROJECT");
    return geminiCompleter({ model: geminiModel, effort, schema, vertex: { project, location: env.DEVMEMORY_VERTEX_LOCATION || undefined } });
  }
  return claudeCompleter({ model: model?.startsWith("gemini") ? undefined : model, effort, schema });
}

/** The reviewer the environment asks for, or undefined when semantic review is off. */
export function semanticReviewerFromEnv(env: NodeJS.ProcessEnv = process.env): { completer: TextCompleter; options: SemanticStageOptions } | undefined {
  const mode = (env.DEVMEMORY_SEMANTIC_REVIEW ?? "off").toLowerCase();
  if (mode === "off" || mode === "" || mode === "false") return undefined;
  if (mode !== "advisory" && mode !== "assertive") throw new Error(`DEVMEMORY_SEMANTIC_REVIEW must be off, advisory or assertive (got ${mode})`);
  const effort = (env.DEVMEMORY_SEMANTIC_EFFORT ?? "medium") as Effort;
  if (!["low", "medium", "high"].includes(effort)) throw new Error(`DEVMEMORY_SEMANTIC_EFFORT must be low, medium or high (got ${effort})`);
  return {
    completer: completerFor(env, env.DEVMEMORY_SEMANTIC_MODEL || undefined, effort, VERDICT_SCHEMA),
    options: { mode: mode as SemanticMode },
  };
}

/** The context re-ranker the environment asks for, or undefined when re-ranking is off. */
export function contextRerankerFromEnv(env: NodeJS.ProcessEnv = process.env): ContextReranker | undefined {
  const on = (env.DEVMEMORY_CONTEXT_RERANK ?? "off").toLowerCase();
  if (on === "off" || on === "" || on === "false") return undefined;
  if (on !== "on" && on !== "true") throw new Error(`DEVMEMORY_CONTEXT_RERANK must be off or on (got ${on})`);
  const effort = (env.DEVMEMORY_RERANK_EFFORT ?? "low") as Effort;
  if (!["low", "medium", "high"].includes(effort)) throw new Error(`DEVMEMORY_RERANK_EFFORT must be low, medium or high (got ${effort})`);
  const timeoutMs = Number(env.DEVMEMORY_RERANK_TIMEOUT_MS ?? 8000);
  return llmReranker(completerFor(env, env.DEVMEMORY_RERANK_MODEL || undefined, effort, RELEVANCE_SCHEMA), { timeoutMs });
}

const RELEVANCE_SCHEMA = {
  type: "object",
  properties: {
    ratings: {
      type: "array",
      items: {
        type: "object",
        properties: { id: { type: "string" }, relevance: { type: "number" } },
        required: ["id", "relevance"],
        additionalProperties: false,
      },
    },
  },
  required: ["ratings"],
  additionalProperties: false,
};
