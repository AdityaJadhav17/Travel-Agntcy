# Copyright AGNTCY Contributors (https://github.com/agntcy)
# SPDX-License-Identifier: Apache-2.0

"""
Travel Supervisor Main Entry Point

FastAPI server for the Travel Planning Agent.
This server exposes REST endpoints for:
- Processing travel planning requests
- Streaming travel search results
- Health checks and configuration

The travel agent helps users find the cheapest flight + hotel combinations
by searching SerpAPI and applying timing constraints.
"""

from contextlib import asynccontextmanager
import logging
import json
import asyncio
import hashlib
import hmac
from pathlib import Path
from uuid import UUID
from asyncio import to_thread
from time import perf_counter

from common.travel_timing import record_stage, timed

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator
import uvicorn
from agntcy_app_sdk.factory import AgntcyFactory
from ioa_observe.sdk.tracing import session_start

from agents.supervisors.travel.graph.graph import TravelGraph
from agents.supervisors.travel.fare_recheck import router as fare_recheck_router
from agents.supervisors.travel.graph.progress import progress_sink
from agents.supervisors.travel.graph import shared
from agents.supervisors.travel.conversations import ConversationStore, ConversationConflict, ConversationTurns
from config.config import DEFAULT_MESSAGE_TRANSPORT, TRACING_ENABLED, TRAVEL_ALLOWED_ORIGINS
from config.logging_config import setup_logging
from common.version import get_version_info
from agents.supervisors.travel.timing import TravelTimingMiddleware
from agents.travel.provider_http import provider_http_lifespan
from agents.supervisors.travel.graph.flight_preview import preview_lifespan
from agents.supervisors.travel.security import (
    SecuritySettings,
    TravelSecurityMiddleware,
    clear_auth_cookie,
    is_authenticated,
    issue_cookie,
    set_auth_cookie,
)

# Initialize logging
setup_logging()
logger = logging.getLogger("lungo.travel.supervisor.main")

# Load environment variables
load_dotenv()

# Initialize the shared agntcy factory with tracing enabled
# This enables observability for all agent operations
shared.set_factory(AgntcyFactory("lungo.travel_supervisor", enable_tracing=TRACING_ENABLED))

@asynccontextmanager
async def lifespan(app):
    # Uvicorn drains requests before exiting this lifespan.
    async with provider_http_lifespan(), preview_lifespan():
        yield


# Create FastAPI application
app = FastAPI(
    lifespan=lifespan,
    title="Travel Planning Agent",
    description="AI agent that finds the cheapest flight + hotel combinations for trips",
    version="1.0.0",
)

app.include_router(fare_recheck_router)

# Authenticated browser calls use the owner cookie; CLI requests use Authorization.
app.add_middleware(
    TravelSecurityMiddleware,
    allowed_origins=TRAVEL_ALLOWED_ORIGINS,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(TRAVEL_ALLOWED_ORIGINS),
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    allow_credentials=True,
    expose_headers=["X-Travel-Timing-Id"],
)
app.add_middleware(TravelTimingMiddleware)

# Initialize the travel graph (LangGraph workflow)
travel_graph = TravelGraph()
conversation_store = ConversationStore()
conversation_turns = ConversationTurns()


class PromptRequest(BaseModel):
    """Request model for travel planning prompts."""
    prompt: str = Field(max_length=12000)
    conversation_id: UUID | None = None
    request_id: UUID | None = None

    @field_validator("prompt")
    @classmethod
    def validate_prompt(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Prompt must be a non-empty string")
        return value.strip()


class LoginRequest(BaseModel):
    access_key: str = Field(min_length=1, max_length=4096)

    model_config = {"extra": "forbid"}


@app.post("/auth/login")
async def login(request: LoginRequest):
    settings = SecuritySettings()
    if not settings.enabled:
        return JSONResponse({"authenticated": True}, headers={"Cache-Control": "no-store"})
    if not settings.access_key:
        return JSONResponse({"detail": "Authentication is not configured"}, status_code=503,
                            headers={"Cache-Control": "no-store"})
    supplied = hashlib.sha256(request.access_key.encode("utf-8")).digest()
    expected = hashlib.sha256(settings.access_key.encode("utf-8")).digest()
    if not hmac.compare_digest(supplied, expected):
        return JSONResponse({"detail": "Authentication failed"}, status_code=401,
                            headers={"Cache-Control": "no-store"})
    response = JSONResponse({"authenticated": True}, headers={"Cache-Control": "no-store"})
    set_auth_cookie(response, issue_cookie(settings.access_key), settings)
    return response


@app.get("/auth/status")
async def auth_status(request: Request):
    settings = SecuritySettings()
    if not settings.enabled:
        return JSONResponse({"authenticated": True}, headers={"Cache-Control": "no-store"})
    authenticated, _ = is_authenticated(request.scope, settings)
    return JSONResponse({"authenticated": authenticated}, headers={"Cache-Control": "no-store"})


@app.post("/auth/logout")
async def logout():
    settings = SecuritySettings()
    response = JSONResponse({"authenticated": False}, headers={"Cache-Control": "no-store"})
    clear_auth_cookie(response, settings)
    return response


@app.get("/.well-known/agent.json")
async def get_capabilities():
    """
    Returns the capabilities of the travel agent (A2A protocol).
    
    This endpoint provides metadata about the agent following the
    Agent-to-Agent (A2A) protocol specification.
    
    Returns:
        dict: Agent capabilities and metadata
    """
    return {
        "capabilities": {"streaming": True},
        "defaultInputModes": ["text"],
        "defaultOutputModes": ["text"],
        "description": "An AI agent that finds the cheapest flight + hotel combinations for trips using SerpAPI.",
        "name": "Travel Planning Agent",
        "preferredTransport": "JSONRPC",
        "protocolVersion": "0.3.0",
        "skills": [
            {
                "description": "Search for the cheapest flight and hotel combination for a trip.",
                "examples": [
                    "Find me the cheapest flight and hotel from LAX to Tokyo, Jan 15-22, 2026",
                    "I need a trip from NYC to Paris, Feb 1-10, 2026",
                    "What's the best deal for a trip from San Francisco to London next month?",
                ],
                "id": "find_travel_plan",
                "name": "Find Travel Plan",
                "tags": ["travel", "flights", "hotels", "planning"],
            }
        ],
        "supportsAuthenticatedExtendedCard": False,
        "url": "",
        "version": "1.0.0",
    }


async def _conversation_response(request: PromptRequest, session_id: str):
    if not request.conversation_id:
        result = await travel_graph.serve(request.prompt)
        return {"response": result, "session_id": session_id}
    if not request.request_id:
        raise HTTPException(422, "request_id is required for a conversation turn")
    conversation_id = str(request.conversation_id)
    request_id = str(request.request_id)
    waiting = perf_counter()
    async with conversation_turns.acquire(conversation_id):
        record_stage("conversation_queue", waiting)
        async with timed("conversation_load", category="storage"):
            saved = await to_thread(conversation_store.load, conversation_id)
        cached = saved["requests"].get(request_id)
        if cached:
            if cached["prompt"] != request.prompt:
                raise HTTPException(409, "This request ID was already used for another message")
            return cached["result"]
        turn = await travel_graph.serve_conversation(
            request.prompt, saved["messages"], saved["trip"],
            saved["recommendation"], saved["partial_search"],
        )
        result = {**turn, "conversation_id": conversation_id, "session_id": session_id}
        async with timed("conversation_save", category="storage"):
            await to_thread(conversation_store.save, conversation_id, saved, request_id, request.prompt, result)
        return result


@app.post("/agent/prompt")
async def handle_prompt(request: PromptRequest):
    """
    Process a travel planning request (non-streaming).
    
    This endpoint accepts a natural language travel request and returns
    the optimal flight + hotel combination after searching SerpAPI.
    
    Args:
        request: PromptRequest containing the user's travel request
    
    Returns:
        dict: Response containing the travel plan and session ID
    
    Raises:
        HTTPException: 400 for invalid input, 500 for server errors
    
    Example request:
        POST /agent/prompt
        {"prompt": "Find me flights from LAX to Tokyo, Jan 15-22, 2026"}
    """
    try:
        with session_start() as session_id:
            return await _conversation_response(request, session_id["executionID"])
    except HTTPException:
        raise
    except ConversationConflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except ValueError as ve:
        logger.error(f"Invalid input: {type(ve).__name__}")
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        logger.error(f"Error processing travel request: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="Travel request failed. Please try again.")


@app.delete("/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: UUID):
    """Delete local conversation memory; account ownership is a future deployment requirement."""
    await to_thread(conversation_store.delete, str(conversation_id))


@app.post("/agent/prompt/stream")
async def handle_stream_prompt(prompt_request: PromptRequest, request: Request):
    """Stream public typed progress, then the same saved result as /agent/prompt."""
    if prompt_request.conversation_id and not prompt_request.request_id:
        raise HTTPException(422, "request_id is required for a conversation turn")

    started = perf_counter()

    async def stream_generator():
        first_result = True
        with session_start() as session:
            queue: asyncio.Queue = asyncio.Queue()
            token = progress_sink.set(queue.put_nowait)
            try:
                task = asyncio.create_task(_conversation_response(prompt_request, session["executionID"]))
                # Wake an idle reader immediately after the last progress event.
                # The timeout below is only for detecting disconnected clients.
                task.add_done_callback(lambda _: queue.put_nowait(None))
            finally:
                progress_sink.reset(token)
            try:
                yield json.dumps({"type": "status", "component": "request", "message": "Starting search"}) + "\n"
                while True:
                    if await request.is_disconnected():
                        task.cancel()
                        return
                    try:
                        event = await asyncio.wait_for(queue.get(), timeout=0.2)
                    except asyncio.TimeoutError:
                        continue
                    if event is None:
                        break
                    if first_result and event.get("type") in {"result", "verified_flight_preview"}:
                        record_stage("first_result", started)
                        first_result = False
                    yield json.dumps(event) + "\n"
                try:
                    result = task.result()
                except HTTPException as exc:
                    yield json.dumps({"type": "error", "component": "request", "message": str(exc.detail),
                                      "status": exc.status_code}) + "\n"
                    return
                except ConversationConflict as exc:
                    yield json.dumps({"type": "error", "component": "request", "message": str(exc), "status": 409}) + "\n"
                    return
                except Exception:
                    logger.error("Travel stream failed")
                    yield json.dumps({"type": "error", "component": "request",
                                      "message": "Travel search failed. Please try again."}) + "\n"
                    return
                answer = result["response"]
                for start in range(0, len(answer), 240):
                    yield json.dumps({"type": "text", "text": answer[start:start + 240]}) + "\n"
                if first_result and result.get("travel_result"):
                    record_stage("first_result", started)
                yield json.dumps({"type": "done", "result": result}) + "\n"
            finally:
                if not task.done():
                    task.cancel()
                    try:
                        await task
                    except asyncio.CancelledError:
                        pass

    return StreamingResponse(stream_generator(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/health")
async def health_check():
    """
    Basic health check endpoint.
    
    Returns:
        dict: Status indicator
    """
    return {"status": "ok"}


@app.get("/transport/config")
async def get_config():
    """
    Returns the current transport configuration.
    
    Returns:
        dict: Transport settings (NATS or SLIM)
    """
    return {
        "transport": DEFAULT_MESSAGE_TRANSPORT.upper()
    }


@app.get("/about")
async def version_info():
    """
    Return build info sourced from about.properties.
    
    Returns:
        dict: Version and build information
    """
    props_path = Path(__file__).resolve().parents[3] / "about.properties"
    return get_version_info(props_path)


@app.get("/suggested-prompts")
async def get_prompts(pattern: str = "default"):
    """
    Fetch suggested prompts for the travel agent.
    
    These prompts help users understand what the agent can do
    and provide example queries they can try.
    
    Args:
        pattern: Prompt category (default or streaming)
    
    Returns:
        dict: Lists of suggested prompts by category
    
    Raises:
        HTTPException: 500 if prompts file cannot be read
    """
    try:
        prompts_path = Path(__file__).resolve().parent / "suggested_prompts.json"
        raw = prompts_path.read_text(encoding="utf-8")
        data = json.loads(raw)

        if pattern == "streaming":
            streaming_prompts = data.get("streaming_prompts", [])
            return {"streaming": streaming_prompts}

        # Return travel-related prompts
        travel_prompts = data.get("travel", [])
        return {"travel": travel_prompts}

    except Exception as e:
        logger.error(f"Error reading prompts: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail="An unexpected error occurred while reading prompts."
        )


# Run the FastAPI server using uvicorn
if __name__ == "__main__":
    uvicorn.run(
        "agents.supervisors.travel.main:app",
        host="127.0.0.1",
        port=8000,
        reload=True
    )
