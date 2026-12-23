/**
 * Irys Long-Context API reviewer for the semantic benchmark.
 *
 * NOT IMPLEMENTED YET: the API's request/response format is not public. Once the
 * key and docs from the Hack2skill team dashboard are available, implement
 * `complete()` below (one HTTP call: prompt in, text out, plus cost/tokens if the
 * API reports them). Nothing else in the benchmark needs to change.
 *
 * Environment:
 *   IRYS_LC_API_KEY   – API key (never commit it; put it in .env)
 *   IRYS_LC_BASE_URL  – API base URL from the docs
 *   IRYS_LC_MODEL     – model name, if the API takes one
 *
 * Privacy: this sends code diffs (and with --with-files, whole files) to an
 * external service. Use it only on repositories whose owner has agreed to that.
 */
import type { TextCompleter } from "@devmemory/core";

export function irysCompleterFromEnv(env: NodeJS.ProcessEnv = process.env): TextCompleter {
  const key = env.IRYS_LC_API_KEY;
  const baseUrl = env.IRYS_LC_BASE_URL;
  if (!key || !baseUrl) throw new Error("Irys reviewer needs IRYS_LC_API_KEY and IRYS_LC_BASE_URL");
  return {
    name: `irys-${env.IRYS_LC_MODEL ?? "long-context"}`,
    async complete() {
      throw new Error("Irys Long-Context API call not implemented yet: waiting for the API docs (see tests/evaluation/irys-completer.ts)");
    },
  };
}
