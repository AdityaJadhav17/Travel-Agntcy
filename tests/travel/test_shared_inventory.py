import asyncio

import pytest

from agents.supervisors.travel.graph import flight_preview as preview
from agents.supervisors.travel.graph.progress import emit, progress_sink
from scripts.evaluate_live_routing import cases


def test_representative_cases():
    suite = cases()
    assert len(suite) == len({row[0] for row in suite}) == len({row[1] for row in suite}) == 100
    assert sum(row[2] is None for row in suite) == 20


def test_concurrent_inventory(monkeypatch):
    monkeypatch.setenv("IDENTITY_AUTH_ENABLED", "false")
    monkeypatch.setenv("TRAVEL_SEARCH_CACHE_SECONDS", "30")

    async def run():
        started, release = asyncio.Event(), asyncio.Event()
        calls, first, second = [], [], []

        async def fetch():
            calls.append(1)
            emit("outbound_preview")
            started.set()
            await release.wait()
            emit("verified_flight_preview")
            return "inventory"

        async def request(sink, **kwargs):
            token = progress_sink.set(sink)
            try:
                return await preview.share_inventory("url", "same", fetch, **kwargs)
            finally:
                progress_sink.reset(token)

        async with preview.preview_lifespan():
            a = asyncio.create_task(request(first.append))
            await started.wait()
            b = asyncio.create_task(request(second.append))
            c = asyncio.create_task(request(None))
            other = asyncio.create_task(request(None, verified=True))
            await asyncio.sleep(0)
            a.cancel()
            with pytest.raises(asyncio.CancelledError):
                await a
            release.set()
            assert await asyncio.gather(b, c, other) == ["inventory"] * 3
            assert len(calls) == 2
            assert first == [{"type": "outbound_preview"}]
            assert second == first + [{"type": "verified_flight_preview"}]
            await request(None)
            assert len(calls) == 3

            release.clear()
            started.clear()
            last = asyncio.create_task(request(None))
            await started.wait()
            last.cancel()
            with pytest.raises(asyncio.CancelledError):
                await last
            active = preview._inflight[asyncio.get_running_loop()]
            assert not active
            release.set()
            active.update(dict.fromkeys(range(128)))
            assert await request(None) == "inventory"

    asyncio.run(run())


def test_completed_task_replaced_before_first_caller_resumes(monkeypatch):
    monkeypatch.setenv("IDENTITY_AUTH_ENABLED", "false")
    monkeypatch.setenv("TRAVEL_SEARCH_CACHE_SECONDS", "30")

    async def run():
        next_call = []

        async def fetch():
            if not next_call:
                next_call.append(asyncio.create_task(preview.share_inventory("a", "b", fetch)))
                return "first"
            return "second"

        async with preview.preview_lifespan():
            assert await preview.share_inventory("a", "b", fetch) == "first"
            assert await next_call[0] == "second"

    asyncio.run(run())


def test_saved_fare_bypasses_join(monkeypatch):
    from agents.supervisors.travel.graph import tools
    from agents.travel.flight_timing import FlightSearchTiming

    async def fetch(url, query):
        return "fresh"

    monkeypatch.setattr(tools, "preview_enabled", lambda: True)
    monkeypatch.setattr(tools, "fetch_flight_preview", fetch)
    monkeypatch.setattr(tools, "share_inventory", lambda *a, **kw: pytest.fail("joined refresh"))
    assert asyncio.run(tools._search_flights_internal(
        "SEA", "SFO", "2030-01-01", "2030-01-02", allow_preview=True,
        flight_timing=FlightSearchTiming(refresh_saved_fare=True),
    )) == "fresh"
