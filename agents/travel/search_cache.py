"""Short-lived, per-service memoization of public travel inventory."""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
from collections import OrderedDict
from copy import deepcopy
from dataclasses import dataclass
from time import monotonic, perf_counter

from common.travel_timing import record_stage

_FIELDS = {
    "google_flights": ("best_flights", "other_flights"),
    "google_hotels": ("properties",),
    "google_local": ("local_results",),
    "google_maps_directions": ("directions",),
}


@dataclass
class _Pending:
    task: asyncio.Task
    users: int = 0


class SearchCache:
    """Owned by one event loop. Never cache prompts, agent replies or failures."""

    max_entries = 128
    max_bytes = 16 * 1024 * 1024
    max_item = 1024 * 1024

    def __init__(self):
        self.ttl = int(os.getenv("TRAVEL_SEARCH_CACHE_SECONDS", "30"))
        if not 0 <= self.ttl <= 60:
            raise ValueError("TRAVEL_SEARCH_CACHE_SECONDS must be between 0 and 60")
        self.entries = OrderedDict()
        self.size = 0
        self.pending: dict[bytes, _Pending] = {}

    async def fetch(self, url, params, request):
        fields = _FIELDS.get(params.get("engine"))
        if not self.ttl or not fields or params.get("no_cache"):
            return await request(params)
        started = perf_counter()
        # Digest the complete query, including party, filters, tokens and credential scope.
        key = hashlib.sha256(json.dumps([url, params], sort_keys=True).encode()).digest()
        now = monotonic()
        # Insertion order is also expiration order. Hits never extend a quote's life.
        while self.entries and next(iter(self.entries.values()))[0] <= now:
            self._evict()
        cached = self.entries.get(key)
        if cached:
            record_stage("provider_cache_hit", started)
            return json.loads(cached[1])

        pending = self.pending.get(key)
        if pending is None:
            pending = _Pending(asyncio.create_task(request(params)))
            self.pending[key] = pending
        else:
            record_stage("provider_cache_join", started)
        pending.users += 1
        try:
            data = await asyncio.shield(pending.task)
            if key not in self.entries and "error" not in data:
                # Drop provider metadata, authenticated URLs and unrelated response fields.
                inventory = {f: data[f] for f in fields if isinstance(data.get(f), list)}
                if any(inventory.values()):
                    encoded = json.dumps(inventory, ensure_ascii=False).encode()
                    if len(encoded) <= self.max_item:
                        while len(self.entries) >= self.max_entries or self.size + len(encoded) > self.max_bytes:
                            self._evict()
                        self.entries[key] = (monotonic() + self.ttl, encoded)
                        self.size += len(encoded)
            return deepcopy(data) if pending.users > 1 else data
        finally:
            pending.users -= 1
            if not pending.users:
                self.pending.pop(key)
                if not pending.task.done():
                    pending.task.cancel()
                    await asyncio.gather(pending.task, return_exceptions=True)

    def _evict(self):
        _, (_, encoded) = self.entries.popitem(last=False)
        self.size -= len(encoded)
