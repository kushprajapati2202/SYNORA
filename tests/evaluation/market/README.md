# DevMemory vs market memory tools

Runs Mem0 (OSS 2.2.1) and Graphiti (the open-source engine behind Zep, 1.0.1) on the same inputs DevMemory is
measured on, with Gemini 3.5 Flash on Vertex AI as every tool's LLM. Results and write-up:
`docs/market-comparison.md`.

```bash
# 1. shared inputs: 20 held-out commits with labels, 10 records, 20 facts, 10 tasks
GIT_CONFIG_GLOBAL=/dev/null npx tsx tests/evaluation/market/export.ts > /tmp/market-inputs.json

# 2. Python tools (gcloud application-default credentials; costs Vertex AI usage)
uv venv -p 3.12 .venv && uv pip install --python .venv/bin/python mem0ai google-genai "graphiti-core[google-genai]" falkordb
docker run -d --name market-falkordb -p 127.0.0.1:6380:6379 falkordb/falkordb:latest
.venv/bin/python tests/evaluation/market/run_mem0.py /tmp/market-inputs.json mem0.json
.venv/bin/python tests/evaluation/market/run_graphiti.py /tmp/market-inputs.json graphiti.json
python3 tests/evaluation/market/score.py mem0.json graphiti.json

# 3. DevMemory on the same commits (regex + Gemini review, 3 trials)
GOOGLE_CLOUD_PROJECT=<project> npm run bench:semantic -- --reviewer gemini --set heldout --trials 3
```

The project id in `run_mem0.py` / `run_graphiti.py` is read from `GOOGLE_CLOUD_PROJECT` when set.
