"""V10, point 21 — sonde des flux SIRI du point d'accès national : pour chaque lien, la liste des arrêts
(StopPointsDiscovery) avec plusieurs RequestorRef, puis un StopMonitoring sur un arrêt. Écrit data/siri_probe.json.

    python tools/probe_siri.py data/datasets_light.json
"""
import asyncio
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import realtime as rt  # noqa: E402

REQ = ["open-data", "opendata", "QuaiDheure", "anonymous"]


async def probe(url: str, kind: str) -> dict:
    out = {"url": url, "kind": kind, "tries": []}
    for req in (REQ if kind == "soap" else [""]):
        cfg = {"url": url, "kind": kind, "requestor": req, "rate": 10, "auth": None, "key": None}
        try:
            body = await rt._siri_call(cfg, "StopPointsDiscovery")
            pts = rt.parse_siri_stop_points(body)
            t = {"requestor": req, "points": len(pts), "head": body[:200].decode("utf-8", "replace")}
            if pts:
                try:
                    sm = await rt._siri_call(cfg, "StopMonitoring", pts[len(pts) // 2]["ref"])
                    t["visits"] = len(rt.parse_siri_visits(sm))
                except Exception as e:  # noqa: BLE001
                    t["visits_error"] = f"{type(e).__name__}: {e}"[:200]
            out["tries"].append(t)
            if pts:
                break
        except Exception as e:  # noqa: BLE001
            out["tries"].append({"requestor": req, "error": f"{type(e).__name__}: {e}"[:200]})
    return out


async def main():
    ds = json.load(open(sys.argv[1]))
    todo = []
    for d in ds:
        for r in d["resources"]:
            f = (r.get("format") or "").lower()
            if "siri" in f and r.get("url"):
                u = r["url"]
                if "lite" in f:  # « …/siri/2.0/stop-monitoring » → « …/siri/2.0 »
                    u = u.rsplit("/", 1)[0] if any(u.rstrip("/").endswith(x) for x in ("stop-monitoring", "estimated-timetable", "general-message", "stoppoints-discovery", "lines-discovery", "vehicle-monitoring.json", "estimated-timetables.json", "situation-exchange.json")) else u
                todo.append((d["title"], u, "lite" if "lite" in f else "soap"))
    rt.TIMEOUT = 12.0
    res = await asyncio.gather(*[probe(u, k) for _, u, k in todo])
    out = [{"title": t, **r} for (t, _, _), r in zip(todo, res)]
    json.dump(out, open(os.path.join(HERE, "..", "data", "siri_probe.json"), "w"), ensure_ascii=False, indent=1)
    for o in out:
        best = max((x.get("points", 0) for x in o["tries"]), default=0)
        print(f"{'✓' if best else '✗'} {o['title'][:50]:50} {best:5} {o['url'][:80]}")


asyncio.run(main())
