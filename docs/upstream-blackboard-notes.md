# Notes for upstream: `@iqidis/blackboard-mcp`

These are findings from integrating `@iqidis/blackboard-mcp@0.2.4` (MIT, from `dl1683/irys-stateful-swarms`) as DevMemory's Irys layer. Each item could become an issue or PR upstream.

## 1. Idempotent writes

`bb_add_entry` has no client-supplied key. When a caller retries after a timeout, it cannot tell whether the first write landed, so retries can create duplicate entries.

**Workaround in DevMemory:** every entry embeds a marker, `⟦dm:<id>:v<n>⟧`. Before each write, the adapter calls `bb_search` for that marker and skips the write if it finds one.

**Cost of the workaround:** every write becomes two calls, `bb_search` and then `bb_add_entries`. In DevMemory's benchmark against the real server, a record took about 0.4–0.5 s from the MCP write until the worker had synced it to the Blackboard.

**Proposal:** add an optional `idempotency_key` argument. If an entry with the same key exists, return that entry instead of adding another.

## 2. More than one writer process

The server caches the state from `state.json` in memory. If two processes use the same data directory, each one overwrites the other's changes.

**Workaround in DevMemory:** one worker becomes the only writer by holding a PostgreSQL advisory lock.

**Proposal:** either lock the file and re-read it before writing, or document clearly that only one process may write.

## 3. Smaller items

- **Machine-readable output:** this needs `BLACKBOARD_MCP_OUTPUT=json`. Structured tool results (`structuredContent`) would remove the need to parse text.
- **Data directory:** the location is taken from `CLAUDE_PROJECT_DIR`. A dedicated `BLACKBOARD_DATA_DIR` would be clearer for non-Claude hosts.
- **Authentication:** there is none, which is fine for stdio. Any HTTP transport would need it.
