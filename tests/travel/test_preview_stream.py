"""Run the preview client against an in-memory HTTP transport."""

import asyncio
import json

import httpx
import pytest

from agents.supervisors.travel.graph import flight_preview as preview, tools


@pytest.fixture
def stream(monkeypatch):
    client = httpx.AsyncClient
    monkeypatch.setenv("TRAVEL_FLIGHT_PREVIEW_ENABLED", "true")
    monkeypatch.setenv("IDENTITY_AUTH_ENABLED", "false")

    def install(body, content_type="application/x-ndjson"):
        calls = []

        def respond(request):
            calls.append(json.loads(request.content))
            return httpx.Response(200, headers={"content-type": content_type}, content=body)

        monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(respond), **kw))
        return calls

    return install


def test_verified_stream_rejects_bad_options_and_emits_each_stage_once(stream):
    leg = dict(airline="Air", departure_time="08:00", arrival_time="10:00", stops=0)
    outbound = dict(type="outbound_preview", flights=[{**leg, "private": "token"}])
    verified = dict(type="verified_flight_preview", flight=dict(outbound=leg, returned=leg, total_usd=240))
    events = [[], dict(type="outbound_preview"), dict(type="verified_flight_preview"),
              outbound, outbound, verified, verified, dict(type="done", output='{"status":"success","flights":[]}')]
    calls = stream("\n" + "".join(json.dumps(e) + "\n" for e in events))
    received = []
    token = preview.progress_sink.set(received.append)
    try:
        result = asyncio.run(tools.get_flights_via_a2a(
            "DFW", "JFK", "2030-05-01", "2030-05-03", allow_preview=True, allow_verified_preview=True))
    finally:
        preview.progress_sink.reset(token)
    assert result == []
    assert len(calls) == 1 and calls[0]["verified_preview"] is True
    assert received == [dict(type="outbound_preview", flights=[leg]), verified]


@pytest.mark.parametrize(("body", "mime", "error"), [
    ("{}", "application/json", "invalid response"),
    ("x"*51 + "\n", "application/x-ndjson", "oversized"),
    ("x"*51, "application/x-ndjson", "oversized"),
    ('{"type":"error"}\n', "application/x-ndjson", "did not complete"),
    ("bad\n", "application/x-ndjson", "could not complete"),
    ("{}", "application/x-ndjson", "ended before"),
])
def test_invalid_preview_does_not_retry(monkeypatch, stream, body, mime, error):
    monkeypatch.setattr(preview, "_max_event_bytes", 50)
    calls = stream(body, mime)
    with pytest.raises(preview.FlightPreviewError, match=error):
        asyncio.run(preview.fetch_flight_preview("http://fixture/search", "flights"))
    assert len(calls) == 1


def test_preview_pool_reuses_client_and_closes_after_lifespan(stream):
    calls = stream('{"type":"done","output":"ok"}\n')

    async def scenario():
        async with preview.preview_lifespan():
            async with preview.agent_http_client() as client:
                assert not client.is_closed
            for _ in range(2):
                assert await preview.fetch_flight_preview("http://fixture/search", "flights") == "ok"
            assert not client.is_closed
        assert client.is_closed

    asyncio.run(scenario())
    assert len(calls) == 2
