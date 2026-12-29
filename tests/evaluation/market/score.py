import json, sys
recs = [f"H{i}" for i in range(1, 11)]
def score(path):
    r = json.load(open(path)); rows = []
    for s in r["stale"]:
        for k in recs:
            truth = "invalidated" if k in s["invalidated"] else "review" if k in s["review"] else "unaffected"
            rows.append((truth, k in s["changed_records"]))
    c = lambda f: sum(1 for x in rows if f(x))
    inval = c(lambda x: x[0] == "invalidated"); aff = c(lambda x: x[0] != "unaffected"); un = c(lambda x: x[0] == "unaffected"); fl = c(lambda x: x[1])
    av = [v for s in r["stale"] for v in s["agent_view"].values()]
    out = {
        "tool": r["tool"], "scenarios": len(r["stale"]),
        "caught_invalidated": f'{c(lambda x: x[0]=="invalidated" and x[1])}/{inval}',
        "caught_affected": f'{c(lambda x: x[0]!="unaffected" and x[1])}/{aff}',
        "false_alarms": f'{c(lambda x: x[0]=="unaffected" and x[1])}/{un}',
        "flag_precision": round(c(lambda x: x[0] != "unaffected" and x[1]) / fl, 3) if fl else None,
        "agent_gets_old_fact_unmarked": f'{sum(v["old_still_returned"] for v in av)}/{len(av)}',
        "agent_sees_change": f'{sum(v["change_returned"] for v in av)}/{len(av)}',
        "commit_ingest_s_median": sorted(s["commit_add_s"] for s in r["stale"])[len(r["stale"]) // 2],
        "search": r.get("search") and {k: r["search"][k] for k in ("found", "tasks", "recall", "write_s_p50")},
    }
    if "old_returned_marked_invalid" in av[0]: out["agent_gets_old_fact_marked_invalid"] = f'{sum(v["old_returned_marked_invalid"] for v in av)}/{len(av)}'
    if "events" in r["stale"][0]: out["events"] = sorted({e for s in r["stale"] for e in s["events"]})
    return out
for p in sys.argv[1:]: print(json.dumps(score(p), indent=1))
