import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, LLMResult

from agents.supervisors.travel.graph import tools
from common.travel_usage import TravelUsage
from scripts.travel_costs import estimate


def test_usage_and_costs_exclude_data_and_require_prices(caplog):
    usage = TravelUsage("intent")
    message = AIMessage(content="private answer", usage_metadata={
        "input_tokens": 100, "input_token_details": {"cache_read": 20},
        "output_tokens": 10, "total_tokens": 110,
    })
    with caplog.at_level("INFO", logger="lungo.travel.timing"):
        usage.on_llm_end(LLMResult(generations=[[ChatGeneration(message=message)]]))
    logs = [r.message for r in caplog.records] + [
        'travel_timing {"stage":"return_lookup","category":"provider","outcome":"success"}',
        'travel_timing {"stage":"provider_cache_hit"}',
        'travel_timing {"stage":"return_lookup_headers","category":"provider_http"}',
    ]
    assert "private" not in str(logs)
    assert estimate(logs, {})["estimated_usd"] is None
    rates = dict(intent_uncached_input_per_million=2, intent_cached_input_per_million=1,
                 intent_output_per_million=5, provider_per_attempt=0.01)
    assert estimate(logs, rates)["estimated_usd"] == pytest.approx(0.01023)
    with caplog.at_level("INFO", logger="lungo.travel.timing"):
        usage.on_llm_end(LLMResult(generations=[]))
        usage.on_llm_error(ValueError("private prompt"))
    assert "private" not in caplog.text
    assert estimate(logs + [r.message for r in caplog.records], rates)["estimated_usd"] is None


@pytest.mark.parametrize("bad_id", [True, False])
def test_private_agent_request_checks_correlation(monkeypatch, bad_id):
    monkeypatch.setenv("TRAVEL_PARALLEL_AGENTS_ENABLED", "true")
    monkeypatch.setenv("IDENTITY_AUTH_ENABLED", "false")
    monkeypatch.setattr(tools, "DEFAULT_MESSAGE_TRANSPORT", "NATS")

    async def respond(self, url, **kwargs):
        request = kwargs["json"]
        assert url == tools.HOTEL_AGENT_CARD.url
        assert request["method"] == "message/send"
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "jsonrpc": "2.0", "id": "other" if bad_id else request["id"],
            "result": {"kind": "message", "messageId": "abc", "role": "agent",
                       "parts": [{"kind": "text", "text": "hotel results"}]},
        })

    monkeypatch.setattr(httpx.AsyncClient, "post", respond)
    call = tools._send_a2a_message(tools.HOTEL_AGENT_CARD, "hotel query")
    if bad_id:
        with pytest.raises(tools.A2AAgentError, match="identifier mismatch"):
            asyncio.run(call)
    else:
        assert asyncio.run(call) == "hotel results"


def test_identity_transport_remains_in_use(monkeypatch):
    monkeypatch.setenv("TRAVEL_PARALLEL_AGENTS_ENABLED", "true")
    monkeypatch.setenv("IDENTITY_AUTH_ENABLED", "true")
    client = AsyncMock()
    client.send_message.return_value = SimpleNamespace(root=SimpleNamespace(
        result=SimpleNamespace(parts=[SimpleNamespace(root=SimpleNamespace(text="original"))])))
    monkeypatch.setattr(tools, "_get_transport", lambda: object())
    monkeypatch.setattr(tools, "get_factory", lambda: SimpleNamespace(create_client=AsyncMock(return_value=client)))
    assert asyncio.run(tools._send_a2a_message(tools.ACTIVITY_AGENT_CARD, "activity query")) == "original"


def test_cost_report_rejects_invalid_rates_and_counts_incomplete_calls():
    lines = [
        'travel_timing {"stage":"hotel_search","category":"provider","outcome":"error"}',
        'travel_timing {"stage":"return_deadline","category":"travel"}',
        'travel_timing {invalid}',
        'unrelated text',
    ]
    report = estimate(lines, {"provider_per_attempt": 0.01})
    assert report["events"] == {"provider_attempts": 1, "provider_unsuccessful": 1, "return_deadline": 1}
    assert report["estimated_usd"] == 0.01
    with pytest.raises(ValueError):
        estimate(lines, {"provider_per_attempt": -1})


def test_dashboard_is_aggregate_only(tmp_path):
    from scripts.performance_dashboard import comparison, render

    log = ['travel_usage {"role":"intent","input_tokens":100,"output_tokens":10,"outcome":"success"}',
           'travel_request_timing {"request_id":"private","mode":"stream","outcome":"completed","duration_ms":42}']
    path = tmp_path / "load.jsonl"
    path.write_text('{"users":10,"dates":"same","completed":10,"done":[10,100,120]}')
    html = render(log, {}, "<script>", comparison(path, path))
    assert "Unavailable" in html and "private" not in html and "<script>" not in html
    assert "42.00" in html and "+0.0%" in html
    priced = render(log, {"intent_uncached_input_per_million": 1, "intent_output_per_million": 2}, "")
    assert "$0.000120" in priced


def test_local_deployment_checks_do_not_disclose_values():
    from scripts.check_local_deployment import issues

    services = {k: {} for k in ("flight-agent", "hotel-agent", "activity-agent", "nats")}
    env = {"TRAVEL_ACCESS_KEY": "x" * 32, "TRAVEL_SECURITY_ENABLED": "true"}
    services["travel-supervisor"] = {"environment": env}
    assert not list(issues(services))
    services["flight-agent"]["ports"] = [{"host_ip": "0.0.0.0"}]
    services["grafana"] = {"environment": {}}
    env.update(IDENTITY_AUTH_ENABLED="true", IDENTITY_SERVICE_API_KEY="xxx")
    warnings = list(issues(services))
    assert len(warnings) == 5
    assert "xxx" not in str(warnings)
