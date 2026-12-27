import { describe, expect, it } from "vitest";
import { aiProviderFromEnv, contextRerankerFromEnv, geminiCompleter, semanticReviewerFromEnv, toGeminiSchema } from "../src/index.js";

function fakeFetch(reply: unknown, status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const vertex = { project: "p1", token: async () => "tok" };

describe("AI provider selection", () => {
  it("defaults to anthropic and accepts vertex", () => {
    expect(aiProviderFromEnv({})).toBe("anthropic");
    expect(aiProviderFromEnv({ DEVMEMORY_AI_PROVIDER: "vertex" })).toBe("vertex");
    expect(aiProviderFromEnv({ DEVMEMORY_AI_PROVIDER: "Gemini" })).toBe("vertex");
    expect(() => aiProviderFromEnv({ DEVMEMORY_AI_PROVIDER: "x" })).toThrow();
  });

  it("builds Gemini reviewers and re-rankers from the environment, ignoring a leftover Claude model name", () => {
    const env = { DEVMEMORY_AI_PROVIDER: "vertex", GOOGLE_CLOUD_PROJECT: "p1", DEVMEMORY_SEMANTIC_REVIEW: "advisory", DEVMEMORY_SEMANTIC_MODEL: "claude-opus-5-5", DEVMEMORY_CONTEXT_RERANK: "on" };
    expect(semanticReviewerFromEnv(env)?.completer.name).toBe("gemini-3.5-flash");
    expect(contextRerankerFromEnv(env)?.name).toBe("gemini-3.5-flash");
    expect(() => semanticReviewerFromEnv({ DEVMEMORY_AI_PROVIDER: "vertex", DEVMEMORY_SEMANTIC_REVIEW: "advisory" })).toThrow(/GOOGLE_CLOUD_PROJECT/);
  });
});

describe("geminiCompleter (Vertex AI)", () => {
  it("converts JSON Schema to Gemini's subset", () => {
    expect(toGeminiSchema({ type: "object", additionalProperties: false, properties: { a: { type: "array", items: { type: "string", enum: ["x"] } } }, required: ["a"] }))
      .toEqual({ type: "OBJECT", properties: { a: { type: "ARRAY", items: { type: "STRING", enum: ["x"] } } }, required: ["a"] });
  });

  it("calls Vertex with a bearer token and a thinking level, and returns text and tokens", async () => {
    const { impl, calls } = fakeFetch({
      candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: '{"ratings":[]}' }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 100 },
    });
    const out = await geminiCompleter({ vertex, fetchImpl: impl, effort: "low", schema: { type: "object" } }).complete("hello");
    expect(out.text).toBe('{"ratings":[]}');
    expect(out.inputTokens).toBe(1000);
    expect(out.outputTokens).toBe(200);
    expect(calls[0].url).toBe("https://aiplatform.googleapis.com/v1/projects/p1/locations/global/publishers/google/models/gemini-3.5-flash:generateContent");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.contents[0].parts[0].text).toBe("hello");
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(body.generationConfig.responseSchema).toEqual({ type: "OBJECT" });
  });

  it("uses a regional endpoint and a token budget for Gemini 2.x, and reports cost when the price is known", async () => {
    const { impl, calls } = fakeFetch({ candidates: [{ content: { parts: [{ text: "{}" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200 } });
    const out = await geminiCompleter({ model: "gemini-2.5-flash", vertex: { ...vertex, location: "asia-south1" }, fetchImpl: impl, effort: "low" }).complete("x");
    expect(calls[0].url).toContain("https://asia-south1-aiplatform.googleapis.com/v1/projects/p1/locations/asia-south1/");
    expect(JSON.parse(String(calls[0].init.body)).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(out.costUsd).toBeCloseTo((1000 * 0.3 + 200 * 2.5) / 1e6, 6);
  });

  it("throws on blocked prompts, safety stops and API errors", async () => {
    await expect(geminiCompleter({ vertex, fetchImpl: fakeFetch({ promptFeedback: { blockReason: "SAFETY" } }).impl }).complete("x")).rejects.toThrow(/declined/);
    await expect(geminiCompleter({ vertex, fetchImpl: fakeFetch({ candidates: [{ finishReason: "SAFETY" }] }).impl }).complete("x")).rejects.toThrow(/declined/);
    await expect(geminiCompleter({ vertex, fetchImpl: fakeFetch({ error: "denied" }, 403).impl }).complete("x")).rejects.toThrow(/403/);
  });
});
