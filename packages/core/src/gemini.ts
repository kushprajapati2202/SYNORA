/**
 * Gemini on Vertex AI as the language model behind the two optional features: semantic
 * review and context re-ranking (DEVMEMORY_AI_PROVIDER=vertex, see claude.ts). Billed to the
 * Google Cloud project; no API key. Auth is the Cloud Run service account (metadata server)
 * or, on a developer machine, GOOGLE_ACCESS_TOKEN or `gcloud auth print-access-token`. The
 * service account needs roles/aiplatform.user.
 *     GOOGLE_CLOUD_PROJECT        the project (or DEVMEMORY_VERTEX_PROJECT)
 *     DEVMEMORY_VERTEX_LOCATION   default global
 *
 *   DEVMEMORY_SEMANTIC_MODEL / DEVMEMORY_RERANK_MODEL   default gemini-3.5-flash
 *
 * Privacy: when on, code diffs and the text of knowledge records are sent to Google.
 */
import { execFile } from "node:child_process";
import type { CompletionResult, TextCompleter } from "./semantic-review.js";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";

export interface VertexTarget {
  project: string;
  location?: string;
  /** Returns an OAuth access token; defaults to the metadata server, then gcloud. */
  token?: () => Promise<string>;
}

let cachedToken: { value: string; expires: number } | undefined;

/** Access token for Vertex AI: env override, Cloud Run metadata server, then the gcloud CLI. */
export async function googleAccessToken(): Promise<string> {
  if (process.env.GOOGLE_ACCESS_TOKEN) return process.env.GOOGLE_ACCESS_TOKEN;
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  // Cloud Run and Compute Engine; the IP also works from a container whose DNS cannot resolve the name.
  for (const host of ["metadata.google.internal", "169.254.169.254"]) {
    try {
      const res = await fetch(`http://${host}/computeMetadata/v1/instance/service-accounts/default/token`, {
        headers: { "Metadata-Flavor": "Google" },
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const t = (await res.json()) as { access_token: string; expires_in: number };
        cachedToken = { value: t.access_token, expires: Date.now() + t.expires_in * 1000 };
        return t.access_token;
      }
    } catch {
      // Not on Google Cloud: try the next host, then gcloud.
    }
  }
  const value = await new Promise<string>((resolve, reject) =>
    execFile("gcloud", ["auth", "print-access-token"], { timeout: 15_000 }, (err, out) => (err ? reject(new Error(`no Google credentials for Vertex AI: ${err.message}`)) : resolve(out.trim()))),
  );
  cachedToken = { value, expires: Date.now() + 45 * 60_000 };
  return value;
}

/** USD per million tokens (input, output incl. thinking). Used only to report cost. */
const PRICES: Record<string, [number, number]> = {
  "gemini-2.5-flash": [0.3, 2.5],
  "gemini-2.5-flash-lite": [0.1, 0.4],
  "gemini-2.5-pro": [1.25, 10],
};

type Effort = "low" | "medium" | "high";
const THINKING_BUDGET: Record<Effort, number> = { low: 0, medium: 1024, high: 8192 };

/**
 * Gemini's responseSchema takes an OpenAPI subset: no additionalProperties, upper-case types.
 * The parsers downstream validate the output anyway; the schema only steers the shape.
 */
export function toGeminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === "additionalProperties") continue;
    if (key === "type" && typeof value === "string") out.type = value.toUpperCase();
    else if (key === "properties" && value && typeof value === "object") {
      out.properties = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, toGeminiSchema(v)]));
    } else out[key] = toGeminiSchema(value);
  }
  return out;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  modelVersion?: string;
}

export function geminiCompleter(opts: {
  model?: string;
  effort?: Effort;
  vertex: VertexTarget;
  schema?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}): TextCompleter {
  const model = opts.model ?? DEFAULT_GEMINI_MODEL;
  const vertex = opts.vertex;
  const doFetch = opts.fetchImpl ?? fetch;
  const location = vertex.location || "global";
  const base = opts.baseUrl ?? (location === "global" ? "https://aiplatform.googleapis.com/v1" : `https://${location}-aiplatform.googleapis.com/v1`);
  const url = `${base}/projects/${encodeURIComponent(vertex.project)}/locations/${location}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
  const effort = opts.effort ?? "medium";
  // Gemini 3 and later take a thinking level; 2.x takes a token budget (Pro cannot go to 0).
  const thinkingConfig = /^gemini-[3-9]/.test(model)
    ? { thinkingLevel: effort }
    : { thinkingBudget: model.includes("pro") ? Math.max(128, THINKING_BUDGET[effort]) : THINKING_BUDGET[effort] };
  return {
    name: model,
    async complete(prompt: string): Promise<CompletionResult> {
      const body = {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        labels: { app: "devmemory" },
        generationConfig: {
          maxOutputTokens: 16000,
          responseMimeType: "application/json",
          ...(opts.schema ? { responseSchema: toGeminiSchema(opts.schema) } : {}),
          thinkingConfig,
        },
      };
      let res: Response | undefined;
      for (let attempt = 0; attempt < 4; attempt++) {
        res = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${await (vertex.token ?? googleAccessToken)()}` },
          body: JSON.stringify(body),
        });
        if (res.status !== 429 && res.status < 500) break;
        if (attempt < 3) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      }
      if (!res!.ok) throw new Error(`Gemini API ${res!.status}: ${(await res!.text()).slice(0, 300)}`);
      const data = (await res!.json()) as GeminiResponse;
      if (data.promptFeedback?.blockReason) throw new Error(`reviewer declined: ${data.promptFeedback.blockReason}`);
      const cand = data.candidates?.[0];
      if (!cand) throw new Error("Gemini returned no candidates");
      if (cand.finishReason === "MAX_TOKENS") throw new Error("reviewer output was cut off at max tokens");
      if (cand.finishReason && cand.finishReason !== "STOP") throw new Error(`reviewer declined: ${cand.finishReason}`);
      const text = (cand.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
      const input = data.usageMetadata?.promptTokenCount ?? 0;
      const output = (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0);
      const price = PRICES[model];
      return {
        text,
        inputTokens: input,
        outputTokens: output,
        costUsd: price ? Math.round(((input * price[0] + output * price[1]) / 1e6) * 1e5) / 1e5 : null,
      };
    },
  };
}
