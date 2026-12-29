"""Mem0 (OSS 2.2.1) on the DevMemory benchmark inputs.

Stale test: per commit, a fresh store gets the 10 held-out records, then the commit (message + diff)
is added the way a team would pipe commits into it. We record which old memories Mem0 changed
(UPDATE/DELETE in its history) and, for each record the commit makes untrue, whether searching the
record's own title returns anything that mentions the change.
Search test: the 20 facts, then the 10 task sentences, top 5.
"""
import json, os, shutil, sys, time, tempfile, re
os.environ.setdefault("GOOGLE_GENAI_USE_VERTEXAI", "true")
os.environ.setdefault("GOOGLE_CLOUD_PROJECT", "gen-lang-client-0690389774")  # override with your own project
os.environ["GOOGLE_CLOUD_LOCATION"] = "us-central1"
os.environ["MEM0_TELEMETRY"] = "False"
from mem0 import Memory

D = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
MODEL = "gemini-3.5-flash"

def store(path=None):
    path = path or tempfile.mkdtemp(prefix="mem0-")
    cfg = {
        "llm": {"provider": "gemini", "config": {"model": MODEL, "temperature": 0, "vertexai": True,
                 "project": os.environ["GOOGLE_CLOUD_PROJECT"], "location": "global"}},
        "embedder": {"provider": "gemini", "config": {"model": "gemini-embedding-001", "embedding_dims": 768}},
        "vector_store": {"provider": "qdrant", "config": {"path": path + "/q", "collection_name": "m", "embedding_model_dims": 768, "on_disk": True}},
        "history_db_path": path + "/h.db",
    }
    return Memory.from_config(cfg), path

def ids_by_key(m, uid):
    out = {}
    for it in m.get_all(filters={"user_id": uid})["results"]:
        k = (it.get("metadata") or {}).get("key")
        out.setdefault(k, []).append(it)
    return out

res = {"tool": "Mem0 OSS", "version": "2.2.1", "model": MODEL, "stale": [], "search": None}
recs = {r["key"]: r for r in D["records"]}
base_dir = os.path.abspath("mem0-base")
if not os.path.exists(base_dir + "/done"):
    shutil.rmtree(base_dir, ignore_errors=True); os.makedirs(base_dir)
    m, _ = store(base_dir)
    for r in D["records"]:
        m.add(r["text"], user_id="team", metadata={"key": r["key"]}); print("base", r["key"], flush=True)
    del m
    import gc; gc.collect()
    open(base_dir + "/done", "w").close()
for c in D["commits"]:
    path = tempfile.mkdtemp(prefix="mem0-"); shutil.rmtree(path); shutil.copytree(base_dir, path)
    m, _ = store(path); uid = "team"
    allm = m.get_all(filters={"user_id": uid})["results"]
    before = {it["id"]: it["memory"] for it in allm}
    key_of = {it["id"]: (it.get("metadata") or {}).get("key") for it in allm}
    t0 = time.time()
    ev = m.add(f"Commit to the repository: {c['message']}\n\n{c['diff']}", user_id=uid, metadata={"key": "commit"})
    after = {it["id"]: it["memory"] for it in m.get_all(filters={"user_id": uid})["results"]}
    changed = sorted({key_of[i] for i in before if i not in after or after[i] != before[i]} - {None})
    events = [e.get("event") for e in ev.get("results", [])]
    new_mems = [after[i] for i in after if i not in before]
    seen = {}
    for k in c["invalidated"]:
        hits = m.search(recs[k]["name"].split(" (")[0], filters={"user_id": uid}, top_k=5)["results"]
        seen[k] = {"old_still_returned": any(key_of.get(h["id"]) == k for h in hits),
                   "change_returned": any(h["id"] not in before for h in hits)}
    res["stale"].append({"id": c["id"], "invalidated": c["invalidated"], "review": c["review"], "changed_records": changed,
                         "events": events, "new_memories": new_mems, "agent_view": seen, "commit_add_s": round(time.time() - t0, 1)})
    print(c["id"], "changed:", changed, "events:", events, "truth:", c["invalidated"], flush=True)
    json.dump(res, open(OUT, "w"), indent=2)
    del m; shutil.rmtree(path, ignore_errors=True)

# search benchmark
m, path = store(); uid = "shop"
lat = []
for f in D["facts"]:
    t0 = time.time(); m.add(f"{f['title']}. {f['text']}", user_id=uid, metadata={"key": f["key"]}); lat.append(time.time() - t0)
key_of = {it["id"]: (it.get("metadata") or {}).get("key") for it in m.get_all(filters={"user_id": uid})["results"]}
found = needed = got = 0; rows = []
for t in D["tasks"]:
    hits = m.search(t["task"], filters={"user_id": uid}, top_k=5)["results"]
    keys = [key_of.get(h["id"]) for h in hits]
    hit = [n for n in t["needs"] if n in keys]
    found += bool(hit); needed += len(t["needs"]); got += len(hit); rows.append({"task": t["id"], "top5": keys})
lat.sort()
res["search"] = {"found": found, "tasks": len(D["tasks"]), "recall": round(got / needed, 3), "rows": rows,
                 "write_s_p50": round(lat[len(lat) // 2], 2), "memories_stored": len(key_of)}
print("search", res["search"]["found"], res["search"]["recall"])
json.dump(res, open(OUT, "w"), indent=2)
