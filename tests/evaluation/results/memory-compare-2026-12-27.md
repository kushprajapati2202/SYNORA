# Agent memory stores compared (2026-12-27)

Same 20 facts and 10 developer tasks for every store; each store runs as its real MCP server.
"Found" = tasks where at least one needed fact is in the top 5; recall = needed facts found in the top 5.

| Store | Write ms p50 / p95 | Found by task sentence | Found by one keyword | Retried write | Two writers at once (3 trials, facts left of 20) | Survives restart |
|---|---|---|---|---|---|---|
| **irys-blackboard** | 1 / 3 | 0/10 · 0% | 10/10 · 87% | duplicate (20→21) | 10/20, 13/20, 13/20 | yes |
| **mcp-memory** | 3 / 14 | 0/10 · 0% | 10/10 · 87% | no duplicate | 20/20, 20/20, 20/20 | yes |
| **basic-memory** | 512 / 1068 | 10/10 · 100% | 10/10 · 93% | no duplicate | 20/20, 20/20, 20/20 | yes |
| **devmemory** | 29 / 72 | 10/10 · 93% | 10/10 · 87% | no duplicate | 20/20, 20/20, 20/20 | yes |

Two-writer errors: none.

Versions: irys-blackboard: @iqidis/blackboard-mcp 0.2.4; mcp-memory: @modelcontextprotocol/server-memory@2.2.4; basic-memory: basic-memory 1.1.0; devmemory: this repository.

DevMemory only (the others have no link to git or to users): {"stale_warning_after_rename":true,"other_project_denied":true}
