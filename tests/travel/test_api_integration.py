"""FastAPI routes with the real middleware, isolated storage and no live providers."""

import json
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from agents.supervisors.travel import main


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setenv("TRAVEL_SECURITY_ENABLED", "true")
    monkeypatch.setenv("TRAVEL_SECURITY_DB", str(tmp_path / "quota.db"))
    monkeypatch.setenv("TRAVEL_SEARCH_ENABLED", "true")
    monkeypatch.setenv("TRAVEL_COOKIE_SECURE", "false")
    monkeypatch.setenv("TRAVEL_ACCESS_KEY", "fixture")
    monkeypatch.setattr(main.app, "middleware_stack", None)
    with TestClient(main.app, headers={"Origin": next(iter(main.TRAVEL_ALLOWED_ORIGINS))}) as client:
        yield client


def test_session_cookie_roundtrip(api, monkeypatch):
    assert not api.get("/auth/status").json()["authenticated"]
    assert api.post("/auth/login", json={"access_key": "wrong"}).status_code == 401
    assert api.post("/auth/login", json={"access_key": "fixture"}).json()["authenticated"]
    assert api.get("/auth/status").json()["authenticated"]
    assert not api.post("/auth/logout").json()["authenticated"]
    assert not api.get("/auth/status").json()["authenticated"]
    monkeypatch.delenv("TRAVEL_ACCESS_KEY")
    assert api.post("/auth/login", json={"access_key": "fixture"}).status_code == 503


def test_public_metadata_and_development_session(api, monkeypatch):
    monkeypatch.setenv("TRAVEL_SECURITY_ENABLED", "false")
    assert api.post("/auth/login", json={"access_key": "fixture"}).json()["authenticated"]
    assert api.get("/auth/status").json()["authenticated"]
    assert api.get("/.well-known/agent.json").json()["capabilities"]["streaming"]
    assert api.get("/transport/config").json()["transport"] == main.DEFAULT_MESSAGE_TRANSPORT.upper()
    assert api.get("/about").status_code == 200
    assert "travel" in api.get("/suggested-prompts").json()
    assert "streaming" in api.get("/suggested-prompts?pattern=streaming").json()
    monkeypatch.setattr(main, "__file__", "missing/agent/main.py")
    assert api.get("/suggested-prompts").status_code == 500


def test_prompt_error_contracts(api, monkeypatch):
    api.headers["Authorization"] = "Bearer fixture"
    payload = {"prompt": "Flights"}
    respond = AsyncMock(side_effect=[ValueError("bad"), HTTPException(422, "invalid"),
                                     main.ConversationConflict("busy"), RuntimeError("private")])
    monkeypatch.setattr(main, "_conversation_response", respond)
    assert api.post("/agent/prompt", json=payload).status_code == 400
    for status in [422, 409, None]:
        response = api.post("/agent/prompt/stream", json=payload)
        event = json.loads(response.text.splitlines()[-1])
        assert event["type"] == "error" and event.get("status") == status
        assert "private" not in response.text


def test_local_entrypoint_targets_the_supervisor(monkeypatch, tmp_path):
    import runpy
    from unittest.mock import Mock

    serve = Mock()
    monkeypatch.setattr(main.uvicorn, "run", serve)
    monkeypatch.setattr(main.shared, "set_factory", Mock())
    monkeypatch.setattr("agntcy_app_sdk.factory.AgntcyFactory", Mock())
    monkeypatch.setattr("config.logging_config.setup_logging", Mock())
    monkeypatch.setenv("TRAVEL_CONVERSATION_DB", str(tmp_path / "sessions.db"))
    runpy.run_path(main.__file__, run_name="__main__")
    serve.assert_called_once_with("agents.supervisors.travel.main:app", host="127.0.0.1", port=8000, reload=True)
