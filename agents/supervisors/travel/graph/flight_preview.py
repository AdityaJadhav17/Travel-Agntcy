"""Consume the private flight stream and publish transient outbound options."""

import asyncio
from dataclasses import dataclass, field
from hashlib import sha256
import json
import weakref
from contextlib import asynccontextmanager
import os

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from typing import Annotated

from agents.supervisors.travel.graph.progress import emit, progress_sink
from common.travel_timing import current_request_id, timed


class OutboundFlight(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")

    airline: str = Field(min_length=1, max_length=200)
    departure_time: str = Field(min_length=1, max_length=64)
    arrival_time: str = Field(min_length=1, max_length=64)
    stops: int = Field(ge=0, le=20)


class VerifiedFlightPreview(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")

    outbound: OutboundFlight
    returned: OutboundFlight
    total_usd: float = Field(gt=0, allow_inf_nan=False)


_options = TypeAdapter(Annotated[list[OutboundFlight], Field(min_length=1, max_length=3)])
_max_event_bytes = 1024 * 1024


def preview_enabled() -> bool:
    return (
        os.getenv("TRAVEL_FLIGHT_PREVIEW_ENABLED", "false").lower() == "true"
        and os.getenv("IDENTITY_AUTH_ENABLED", "false").lower() not in {"true", "enabled"}
        and progress_sink.get() is not None
    )


_preview_clients = weakref.WeakKeyDictionary()
_inflight = weakref.WeakKeyDictionary()


@dataclass
class _Search:
    sinks: dict = field(default_factory=dict)
    previews: list = field(default_factory=list)
    task: asyncio.Task = field(init=False)

    def publish(self, event):
        # The validated stream emits at most one outbound and one verified preview.
        self.previews.append(event)
        for sink in self.sinks.values():
            if sink is not None:
                sink(event)

    async def run(self, fetch):
        token = progress_sink.set(self.publish)
        try:
            return await fetch()
        finally:
            progress_sink.reset(token)


async def share_inventory(url, query, fetch, *, verified=False):
    """Join private, identical public inventory reads only while the transport is busy."""
    active = _inflight.get(asyncio.get_running_loop())
    if (active is None or int(os.getenv("TRAVEL_SEARCH_CACHE_SECONDS", "30")) <= 0
            or os.getenv("IDENTITY_AUTH_ENABLED", "false").strip().lower() != "false"):
        return await fetch()
    key = (url, verified, sha256(query.encode()).digest())
    search = active.get(key)
    if search is None or search.task.done():
        if len(active) >= 128:
            return await fetch()
        active[key] = search = _Search()
        search.task = asyncio.create_task(search.run(fetch))
    waiter = object()
    sink = progress_sink.get()
    search.sinks[waiter] = sink
    try:
        if sink is not None:
            for event in search.previews:
                sink(event)
        return await asyncio.shield(search.task)
    finally:
        del search.sinks[waiter]
        if not search.sinks:
            if active.get(key) is search:
                del active[key]
            if not search.task.done():
                search.task.cancel()
                await asyncio.gather(search.task, return_exceptions=True)



@asynccontextmanager
async def preview_lifespan():
    loop = asyncio.get_running_loop()
    async with httpx.AsyncClient(trust_env=False, timeout=20.0) as client:
        _preview_clients[loop] = client
        _inflight[loop] = {}
        try:
            yield
        finally:
            _preview_clients.pop(loop)
            _inflight.pop(loop)


@asynccontextmanager
async def agent_http_client():
    client = _preview_clients.get(asyncio.get_running_loop())
    if client is not None:
        yield client
    else:
        async with httpx.AsyncClient(trust_env=False, timeout=20.0) as standalone:
            yield standalone


class FlightPreviewError(RuntimeError):
    pass


async def fetch_flight_preview(url: str, query: str, *, verified_preview: bool = False) -> str:
    """Make one request. A failed stream must not launch a second search."""
    try:
        async with timed("flight_preview_round_trip", category="flight"):
            async with agent_http_client() as client:
                async with client.stream("POST", url, json={
                    "query": query, "timing_id": current_request_id(),
                    **({"verified_preview": True} if verified_preview else {}),
                }) as response:
                    response.raise_for_status()
                    if response.headers.get("content-type", "").split(";", 1)[0] != "application/x-ndjson":
                        raise FlightPreviewError("Flight preview service returned an invalid response.")
                    pending = bytearray()
                    published = False
                    verified_published = False
                    async for chunk in response.aiter_bytes(chunk_size=None):
                        pending.extend(chunk)
                        while (end := pending.find(b"\n")) != -1:
                            if end > _max_event_bytes:
                                raise FlightPreviewError("Flight preview service returned an oversized event.")
                            line = pending[:end]
                            del pending[:end + 1]
                            if not line.strip():
                                continue
                            event = json.loads(line)
                            if not isinstance(event, dict):
                                continue
                            if event.get("type") == "outbound_preview" and not published:
                                try:
                                    options = _options.validate_python(event.get("flights"))
                                except ValidationError:
                                    continue
                                emit("outbound_preview", flights=[option.model_dump() for option in options])
                                published = True
                            elif event.get("type") == "verified_flight_preview" and verified_preview and not verified_published:
                                try:
                                    flight = VerifiedFlightPreview.model_validate(event.get("flight"))
                                except ValidationError:
                                    continue
                                emit("verified_flight_preview", flight=flight.model_dump())
                                verified_published = True
                            elif event.get("type") == "done" and isinstance(event.get("output"), str):
                                return event["output"]
                            elif event.get("type") == "error":
                                raise FlightPreviewError("Flight search did not complete. Please retry.")
                        if len(pending) > _max_event_bytes:
                            raise FlightPreviewError("Flight preview service returned an oversized event.")
    except (httpx.HTTPError, ValueError):
        raise FlightPreviewError("Flight preview service could not complete the search. Please retry.") from None
    raise FlightPreviewError("Flight preview stream ended before the search completed. Please retry.")
