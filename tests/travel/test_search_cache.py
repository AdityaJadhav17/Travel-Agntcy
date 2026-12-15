"""Provider inventory reuse never changes the ownership of a conversation or refresh."""
import asyncio

import pytest

from agents.travel import search_cache, serpapi_tools
from agents.travel.provider_http import provider_http_lifespan

PARAMS = {"engine": "google_flights", "api_key": "test-key", "adults": 2}


@pytest.fixture
def cache(monkeypatch):
    monkeypatch.setenv("TRAVEL_SEARCH_CACHE_SECONDS", "30")
    return search_cache.SearchCache()


def test_cache_lifetime_is_bounded(monkeypatch):
    monkeypatch.setenv("TRAVEL_SEARCH_CACHE_SECONDS", "61")
    with pytest.raises(ValueError):
        search_cache.SearchCache()


def test_keys_expiration_and_refresh(cache, monkeypatch):
    async def scenario():
        now = 1
        monkeypatch.setattr(search_cache, "monotonic", lambda: now)
        calls = []

        async def request(params):
            calls.append(params)
            return {"best_flights": [{"price": len(calls)}], "search_metadata": {"url": "private"}}

        async def get(**extras):
            return await cache.fetch("url", {**PARAMS, **extras}, request)

        first = await get()
        first["best_flights"].clear()
        assert await get() == {"best_flights": [{"price": 1}]}
        assert (await get(no_cache="true"))["best_flights"][0]["price"] == 2
        assert (await get())["best_flights"][0]["price"] == 1
        await get(adults=3)
        await get(api_key="second")
        await get(departure_token="other")
        assert len(calls) == 5
        assert "private" not in repr(cache.entries) and "test-key" not in repr(cache.entries)
        now += 30
        assert (await get())["best_flights"][0]["price"] == 6
        assert len(cache.entries) == 1
        cache.max_entries = 1
        await get(adults=4)
        assert len(cache.entries) == 1
        cache.max_item = 1
        await get(adults=5)
        assert len(cache.entries) == 1
        cache.ttl = 0
        await get(adults=4)
        assert len(calls) == 9

    asyncio.run(scenario())


def test_coalesced_searches_cancel_independently(cache):
    async def scenario():
        started = asyncio.Event()
        release = asyncio.Event()
        calls = 0

        async def request(_):
            nonlocal calls
            calls += 1
            started.set()
            await release.wait()
            return {"best_flights": [{"price": 42}]}

        tasks = [asyncio.create_task(cache.fetch("url", PARAMS, request)) for _ in range(3)]
        await started.wait()
        tasks[0].cancel()
        with pytest.raises(asyncio.CancelledError):
            await tasks[0]
        release.set()
        left, right = await asyncio.gather(*tasks[1:])
        left["best_flights"].clear()
        assert right["best_flights"] == [{"price": 42}]
        assert calls == 1 and not cache.pending

    asyncio.run(scenario())


def test_failure_empty_or_abandoned_search_is_never_reused(cache):
    async def scenario():
        started = asyncio.Event()
        stopped = asyncio.Event()

        async def slow(_):
            started.set()
            try:
                await asyncio.Future()
            finally:
                stopped.set()

        task = asyncio.create_task(cache.fetch("url", PARAMS, slow))
        await started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert stopped.is_set()

        async def fail(_):
            raise TimeoutError

        with pytest.raises(TimeoutError):
            await cache.fetch("url", PARAMS, fail)
        for response in ({"best_flights": []}, {"error": "unavailable"}, {}):
            assert await cache.fetch("url", PARAMS, lambda _: asyncio.sleep(0, result=response)) == response
        assert not cache.entries and not cache.pending

    asyncio.run(scenario())


def test_lifespan_cache_and_saved_fare_bypass(cache, monkeypatch):
    async def scenario():
        calls = []

        async def provider(params):
            calls.append(params)
            return {"best_flights": [{"price": 20}]}

        monkeypatch.setattr(serpapi_tools, "_request_search", provider)
        for _ in range(2):
            async with provider_http_lifespan():
                await serpapi_tools._request_provider(PARAMS)
                await serpapi_tools._request_provider(PARAMS)
                await serpapi_tools._request_provider({**PARAMS, "no_cache": "true"})
        assert len(calls) == 4

    asyncio.run(scenario())
