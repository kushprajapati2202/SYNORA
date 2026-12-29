"""Graphiti (Zep's open-source temporal graph engine, 1.0.1) on the DevMemory benchmark inputs.

Stale test: the 10 held-out records are ingested once as episodes into graph "base". For each
commit the graph is copied, the commit (message + diff) is added as a new episode, and we read
which facts Graphiti invalidated (invalid_at / expired_at set) and which records they came from.
Search test: the 20 facts as episodes, then the 10 task sentences, top 5 facts.
"""
import asyncio, json, os, sys, time
from datetime import datetime, timezone
from falkordb import FalkorDB
from google import genai
from graphiti_core import Graphiti
from graphiti_core.driver.falkordb_driver import FalkorDriver
from graphiti_core.nodes import EpisodeType
from graphiti_core.llm_client import LLMRuntime, LLMTransport
from graphiti_core.llm_client.config import LLMConfig
from graphiti_core.llm_client.gemini_client import GeminiClient
from graphiti_core.embedder.gemini import GeminiEmbedder, GeminiEmbedderConfig
from graphiti_core.cross_encoder.gemini_reranker_client import GeminiRerankerClient

D = json.load(open(sys.argv[1])); OUT = sys.argv[2]
PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "gen-lang-client-0690389774"); MODEL = "gemini-3.5-flash"; PORT = 6380
llm_c = genai.Client(vertexai=True, project=PROJECT, location="global")
emb_c = genai.Client(vertexai=True, project=PROJECT, location="us-central1")
T_BASE = datetime(2026, 12, 1, tzinfo=timezone.utc); T_COMMIT = datetime(2026, 12, 20, tzinfo=timezone.utc)
db = FalkorDB(host="localhost", port=PORT)

def make():
    gem = GeminiClient(config=LLMConfig(model=MODEL, temperature=0), client=llm_c)
    tr = LLMTransport(gem, models=[MODEL])
    return Graphiti(FalkorDriver(host="localhost", port=PORT),
                    embedder=GeminiEmbedder(GeminiEmbedderConfig(embedding_model="gemini-embedding-001", embedding_dim=768), client=emb_c),
                    cross_encoder=GeminiRerankerClient(config=LLMConfig(model=MODEL), client=llm_c),
                    llm_runtime=LLMRuntime(model=tr.model(MODEL)))

def q(graph, cypher):
    return db.select_graph(graph).query(cypher).result_set

def edges(graph):
    eps = {u: n for u, n in q(graph, "MATCH (e:Episodic) RETURN e.uuid, e.name")}
    out = {}
    for u, fact, episodes, inv, exp in q(graph, "MATCH ()-[r:RELATES_TO]->() RETURN r.uuid, r.fact, r.episodes, r.invalid_at, r.expired_at"):
        out[u] = {"fact": fact, "records": sorted({eps.get(x, "?") for x in (episodes or [])}), "invalid": inv is not None or exp is not None}
    return out

async def main():
    g = make()
    res = {"tool": "Graphiti (Zep OSS engine)", "version": "1.0.1", "model": MODEL, "stale": [], "search": None}
    names = {r["key"]: r["name"].split(" (")[0] for r in D["records"]}
    if "base" not in db.list_graphs() or not q("base", "MATCH (e:Episodic) RETURN count(e)")[0][0] >= len(D["records"]):
        for r in D["records"]:
            t0 = time.time()
            await g.add_episode(name=r["key"], episode_body=r["text"], source=EpisodeType.text,
                                source_description="team project memory", reference_time=T_BASE, group_id="base")
            print("base", r["key"], round(time.time() - t0, 1), flush=True)
    base = edges("base"); print("base facts:", len(base), flush=True)
    for c in D["commits"]:
        gname = "s_" + c["id"]
        if gname in db.list_graphs(): db.select_graph(gname).delete()
        db.connection.execute_command("GRAPH.COPY", "base", gname)
        q(gname, f"MATCH (n) SET n.group_id = '{gname}'"); q(gname, f"MATCH ()-[r]->() SET r.group_id = '{gname}'")
        t0 = time.time()
        await g.add_episode(name="commit", episode_body=f"Commit to the repository: {c['message']}\n\n{c['diff']}",
                            source=EpisodeType.text, source_description="git commit", reference_time=T_COMMIT, group_id=gname)
        after = edges(gname)
        inval = [u for u in base if u in after and after[u]["invalid"] and not base[u]["invalid"]]
        changed = sorted({k for u in inval for k in after[u]["records"]} - {"commit", "?"})
        new = [e["fact"] for u, e in after.items() if u not in base]
        seen = {}
        for k in c["invalidated"]:
            sr = await g.search(names[k], group_ids=[gname], limit=5)
            got = [(after.get(e.uuid, {}).get("records", []), e.invalid_at is not None or e.expired_at is not None, e.uuid not in base) for e in sr.edges]
            seen[k] = {"old_still_returned": any(k in recs and not inv for recs, inv, _ in got),
                       "old_returned_marked_invalid": any(k in recs and inv for recs, inv, _ in got),
                       "change_returned": any(isnew for _, _, isnew in got)}
        res["stale"].append({"id": c["id"], "invalidated": c["invalidated"], "review": c["review"], "changed_records": changed,
                             "invalidated_facts": [after[u]["fact"] for u in inval], "new_facts": new, "agent_view": seen,
                             "commit_add_s": round(time.time() - t0, 1)})
        print(c["id"], "changed:", changed, "truth:", c["invalidated"], flush=True)
        json.dump(res, open(OUT, "w"), indent=2)
    # search benchmark
    lat = []
    if "shop" in db.list_graphs(): db.select_graph("shop").delete()
    for f in D["facts"]:
        t0 = time.time()
        await g.add_episode(name=f["key"], episode_body=f"{f['title']}. {f['text']}", source=EpisodeType.text,
                            source_description="team project memory", reference_time=T_BASE, group_id="shop")
        lat.append(time.time() - t0)
    emap = edges("shop"); found = needed = got = 0; rows = []
    for t in D["tasks"]:
        sr = await g.search(t["task"], group_ids=["shop"], limit=5)
        keys = []
        for e in sr.edges:
            for k in emap.get(e.uuid, {}).get("records", []):
                if k not in keys: keys.append(k)
        hit = [n for n in t["needs"] if n in keys]
        found += bool(hit); needed += len(t["needs"]); got += len(hit); rows.append({"task": t["id"], "top5_facts_from": keys})
    lat.sort()
    res["search"] = {"found": found, "tasks": len(D["tasks"]), "recall": round(got / needed, 3), "rows": rows,
                     "write_s_p50": round(lat[len(lat) // 2], 1), "facts_in_graph": len(emap)}
    print("search", found, res["search"]["recall"], flush=True)
    json.dump(res, open(OUT, "w"), indent=2)

asyncio.run(main())
