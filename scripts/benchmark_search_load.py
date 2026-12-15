"""Fixture-only independent chat bursts, run inside the CI API container."""
import asyncio
import json
import math
import os
import statistics
import time
import uuid
from collections import Counter
from datetime import date, timedelta

import httpx


async def main():
    if os.getenv("SERPAPI_BASE_URL") != "http://providers:9000/search" or os.getenv("LLM_MODEL") != "ci-no-external-model":
        raise RuntimeError("Only use the isolated compose.ci.yaml stack")
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", trust_env=False, timeout=90,
                                 limits=httpx.Limits(max_connections=110, max_keepalive_connections=100)) as client:
        assert "extraction_calls" in (await client.get("/__eval/metrics")).json()

        async def calls():
            return sum((await client.get("http://providers:9000/__eval/metrics")).json()["provider_calls"].values())

        async def turn(offset):
            start = date.today() + timedelta(days=offset)
            prompt = f"Plan a trip from Dallas to New York {start} to {start + timedelta(days=5)} for 2 adults"
            payload = dict(prompt=prompt, conversation_id=str(uuid.uuid4()), request_id=str(uuid.uuid4()))
            t = time.perf_counter()
            row = {}
            try:
                async with client.stream("POST", "/agent/prompt/stream", json=payload) as response:
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        event = json.loads(line)
                        ms = (time.perf_counter() - t) * 1000
                        kind = event["type"]
                        if kind == "outbound_preview":
                            row.setdefault("preview", ms)
                        if kind in ("verified_flight_preview", "result"):
                            row.setdefault("first", ms)
                        if kind == "done":
                            result = event["result"].get("travel_result") or {}
                            if result.get("kind") == "full_trip" and result.get("flights") and result.get("hotels"):
                                row["done"] = ms
                            else:
                                row["error"] = "incomplete"
                            return row
                        if kind == "error":
                            row["error"] = event.get("component", "unknown")
            except (httpx.HTTPError, ValueError) as exc:
                row["error"] = type(exc).__name__
            row.setdefault("error", "missing_done")
            return row

        for offset, n in ((110, 10), (130, 50), (190, 100)):
            for same in (True, False):
                before = await calls()
                t = time.perf_counter()
                rows = await asyncio.gather(*(turn(offset - 1 if same else offset + i) for i in range(n)))
                elapsed = time.perf_counter() - t
                errors = Counter(r["error"] for r in rows if "error" in r)
                report = dict(users=n, dates="same" if same else "distinct", calls=await calls() - before,
                              errors=errors, completed=sum("done" in r for r in rows), seconds=round(elapsed, 3))
                for field in ("preview", "first", "done"):
                    values = sorted(r[field] for r in rows if field in r)
                    if values:
                        report[field] = [len(values), round(statistics.median(values), 2),
                                         round(values[math.ceil(len(values)*.95)-1], 2)]
                print(json.dumps(report), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
