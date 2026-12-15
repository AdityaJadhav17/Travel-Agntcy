"""Run inside the isolated compose.ci.yaml API service. No live API targets."""

import asyncio
import argparse
import json
import time
import uuid
from datetime import date, timedelta

import httpx


def new_id():
    return str(uuid.uuid4())


async def main(secondary):
    start = date.today() + timedelta(days=80)
    dates = f"{start} to {start + timedelta(days=5)}"
    full = f"Plan a trip from Dallas to New York {dates} for 2 adults"
    flights = f"Flights only from Dallas to Chicago {dates} for 2 adults"
    nearby = f"Flights only from Dallas to San Luis Obispo {dates} for 2 adults"
    async with httpx.AsyncClient(
        base_url="http://127.0.0.1:8000", timeout=60, trust_env=False
    ) as client:
        metrics = (await client.get("/__eval/metrics")).json()
        if "extraction_calls" not in metrics:
            raise RuntimeError("Requires tests.e2e.app")

        async def turn(name, prompt, chat=None, rid=None):
            payload = dict(
                prompt=prompt,
                conversation_id=chat or new_id(),
                request_id=rid or new_id(),
            )
            begin = time.perf_counter()

            def elapsed():
                return round((time.perf_counter() - begin) * 1000, 3)

            row = {"case": name}
            async with client.stream(
                "POST", "/agent/prompt/stream", json=payload
            ) as response:
                response.raise_for_status()
                row["id"] = response.headers["x-travel-timing-id"]
                async for line in response.aiter_lines():
                    event = json.loads(line)
                    row.setdefault("first", elapsed())
                    if event["type"] == "outbound_preview":
                        row.setdefault("preview", elapsed())
                    if event["type"] in ("result", "verified_flight_preview"):
                        row.setdefault("card", elapsed())
                    if event["type"] == "error":
                        row["error"] = True
                    if event["type"] == "done":
                        row["ms"] = elapsed()
                        result = event["result"].get("travel_result") or {}
                        row["kind"] = result.get("kind", "text")
                        if result:
                            row.setdefault("card", row["ms"])
            if "ms" not in row:
                raise RuntimeError(row)
            print(json.dumps(row), flush=True)

        if secondary:
            for _ in range(20):
                begin = time.perf_counter()
                response = await client.post(
                    "/agent/prompt",
                    json=dict(
                        prompt=full, conversation_id=new_id(), request_id=new_id()
                    ),
                )
                response.raise_for_status()
                result = response.json()["travel_result"]
                assert result["kind"] == "full_trip"
                print(
                    json.dumps(
                        {
                            "case": "nonstream",
                            "ms": (time.perf_counter() - begin) * 1000,
                        }
                    ),
                    flush=True,
                )
                flight = result["flights"][0]
                payload = dict(
                    origin="DFW",
                    destination="JFK",
                    departure_date=str(start),
                    return_date=str(start + timedelta(days=5)),
                    adults=2,
                    outbound=flight,
                    returned=flight["return_flight"],
                )
                begin = time.perf_counter()
                response = await client.post("/flights/recheck", json=payload)
                response.raise_for_status()
                assert response.json()["flights"]
                print(
                    json.dumps(
                        {"case": "recheck", "ms": (time.perf_counter() - begin) * 1000}
                    ),
                    flush=True,
                )
            return

        chat, rid = new_id(), new_id()
        await turn("cold", full, chat, rid)
        for _ in range(20):
            await turn("replay", full, chat, rid)
        for _ in range(20):
            await turn("flight", flights)
            await turn("hotel", f"Hotels only in Boston {dates} for 2 adults")
            await turn("full", full)
            await turn("budget", full + " budget USD 950")
        for _ in range(10):
            convo = new_id()
            await turn("seed", nearby, convo)
            await turn("airports", "Compare nearby arrival airports", convo)
            await turn("dates", "Compare cheaper dates", convo)
        for workers in (4, 8):
            for _ in range(5):
                await asyncio.gather(
                    *(turn(f"full-{workers}", full) for _ in range(workers))
                )
        convo = new_id()
        for _ in range(5):
            await asyncio.gather(*(turn("shared-4", full, convo) for _ in range(4)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--secondary", action="store_true")
    asyncio.run(main(parser.parse_args().secondary))
