/**
 * A TextCompleter that runs the local `claude` CLI (the user's own Claude Code sign-in), for
 * benchmarks. Each call is one non-interactive session with no tools, settings or MCP servers.
 * Costs real usage.
 */
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { TextCompleter } from "@devmemory/core";

export function claudeCliCompleter(model: string, timeoutS = 180): TextCompleter {
  return {
    name: `claude-${model}`,
    complete(prompt) {
      const cli = ["-p", prompt, "--model", model, "--output-format", "json", "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config", "--tools", ""];
      return new Promise((resolve, reject) => {
        const child = spawn("claude", cli, { cwd: tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        let err = "";
        child.stdout.on("data", (d) => (out += d));
        child.stderr.on("data", (d) => (err += d));
        const timer = setTimeout(() => child.kill("SIGTERM"), timeoutS * 1000);
        child.on("close", (code) => {
          clearTimeout(timer);
          try {
            const j = JSON.parse(out);
            if (code !== 0 || j.is_error) return reject(new Error(`claude exit ${code}: ${String(j.result ?? err).slice(0, 300)}`));
            resolve({ text: String(j.result ?? ""), costUsd: j.total_cost_usd ?? null, inputTokens: j.usage?.input_tokens ?? null, outputTokens: j.usage?.output_tokens ?? null });
          } catch {
            reject(new Error(`claude exit ${code}: ${(err || out).slice(0, 300)}`));
          }
        });
      });
    },
  };
}

