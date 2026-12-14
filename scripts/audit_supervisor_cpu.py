"""Run via compose.ci.yaml exec in the isolated API container only."""

import asyncio
import cProfile
import json
import os
import pstats
import statistics
import time
import uuid
from datetime import date, timedelta

import httpx


async def main():
    if (
        os.environ.get("LLM_MODEL") != "ci-no-external-model"
        or os.environ.get("SERPAPI_BASE_URL") != "http://providers:9000/search"
    ):
        raise RuntimeError("Requires isolated fixture services")
    from tests.e2e.app import app
    from agents.supervisors.travel import main as supervisor

    start = date.today() + timedelta(days=80)
    prompt = f"Plan a trip from Dallas to New York {start} to {start + timedelta(days=5)} for 2 adults"
    db_times = []
    original = supervisor.to_thread

    async def timed_thread(fn, *args):
        t = time.perf_counter()
        result = await original(fn, *args)
        db_times.append((time.perf_counter() - t) * 1000)
        return result

    supervisor.to_thread = timed_thread
    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost:8000"
        ) as client,
    ):

        async def request():
            body = dict(
                prompt=prompt,
                conversation_id=str(uuid.uuid4()),
                request_id=str(uuid.uuid4()),
            )
            resp = await client.post("/agent/prompt/stream", json=body)
            resp.raise_for_status()
            answer = json.loads(resp.text.splitlines()[-1])
            assert answer["result"]["travel_result"]["kind"] == "full_trip"

        await request()
        db_times.clear()
        samples = []
        for _ in range(20):
            t = time.perf_counter()
            cpu = time.process_time()
            await request()
            samples.append(
                ((time.perf_counter() - t) * 1000, (time.process_time() - cpu) * 1000)
            )
        assert len(db_times) == 40
        print(
            "medians_ms",
            statistics.median(x for x, y in samples),
            statistics.median(y for x, y in samples),
            statistics.median(db_times[::2]),
            statistics.median(db_times[1::2]),
        )
        with cProfile.Profile(timer=time.process_time) as profile:
            for _ in range(5):
                await request()
        pstats.Stats(profile).strip_dirs().sort_stats("tottime").print_stats(20)
        pstats.Stats(profile).strip_dirs().sort_stats("cumulative").print_stats(
            "graph.py|conversations.py|tools.py|travel_logic.py|lodging.py|travel_results.py",
            20,
        )


if __name__ == "__main__":
    asyncio.run(main())
