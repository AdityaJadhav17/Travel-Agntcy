"""Opt-in, billable synthetic probe. Only aggregate timings and counts leave the process."""
import argparse
import asyncio
import json
import logging
import os
import time
from datetime import date, timedelta


async def probe(models):
    os.environ.update(TRACING_ENABLED="false", LANGSMITH_TRACING="false", LANGCHAIN_TRACING_V2="false",
                      LITELLM_LOCAL_MODEL_COST_MAP="True", TRAVEL_COMBINED_DECISION_ENABLED="false")
    logging.disable(logging.CRITICAL)
    from agents.travel import serpapi_tools as serp
    from agents.travel.provider_http import provider_http_lifespan
    from agents.travel.party import TravelParty

    day = date.today() + timedelta(days=80)
    start, end = str(day), str(day + timedelta(days=5))
    party = TravelParty(adults=2)

    async def sample(name, call):
        started = time.perf_counter()
        report = {"stage": name}
        try:
            value = await asyncio.wait_for(call(), timeout=40)
            if isinstance(value, list):
                report["results"] = len(value)
            if isinstance(value, bool):
                report["matches"] = value
        except Exception as exc:
            report["error"] = type(exc).__name__
            status = getattr(exc, "status_code", None)
            if isinstance(status, int):
                report["http"] = status
            for code in (401, 403, 429, 500, 503):
                if f"HTTP {code}" in str(exc):
                    report["http"] = code
        report["ms"] = round((time.perf_counter() - started)*1000, 2)
        print(json.dumps(report), flush=True)
        return report

    if models:
        from agents.supervisors.travel.graph.graph import TravelGraph
        from langchain_core.messages import HumanMessage
        from common.llm import model_for_role

        graph = TravelGraph()
        prompt = f"Plan a trip from DFW to JFK in New York {start} to {end} for 2 adults"
        state = {"messages": [HumanMessage(content=prompt)]}
        context = graph._extraction_context(state, prompt)

        def matches(params):
            return params is not None and (params.origin, params.destination, params.start_date, params.end_date,
                                           params.adults) == ("DFW", "JFK", start, end, 2)

        async def extract():
            return matches(await graph._extract_travel_params(context))

        async def combined():
            result = await graph._classify_and_extract(context)
            return result.intent == "travel_search" and matches(result.params)

        async def intent():
            from common.llm import get_llm
            graph.supervisor_llm = get_llm(role="intent")
            replies = []
            model = graph.supervisor_llm
            from langchain_core.runnables import RunnableLambda

            async def observe(message):
                response = await model.ainvoke(message)
                replies.append(response.text.strip().lower())
                return response

            graph.supervisor_llm = RunnableLambda(observe)
            await graph._supervisor_node(state)
            if not replies:
                raise RuntimeError("Intent fell back")
            return replies == ["travel_search"]

        report = await sample("extraction", extract)
        if "error" not in report:
            await sample("intent", intent)
            if model_for_role("intent") == model_for_role("extraction"):
                await sample("combined", combined)

    async with provider_http_lifespan():
        async def flights():
            t = time.perf_counter()
            def mark(stage):
                print(json.dumps(dict(stage=stage, ms=round((time.perf_counter()-t)*1000, 2))), flush=True)
            return await serp.search_flights("DFW", "JFK", start, end, party=party,
                                             on_outbound_preview=lambda _: mark("outbound"),
                                             on_verified_preview=lambda _: mark("verified"))

        async def hotels():
            return await serp.search_hotels("New York", start, end, party=party)

        for name, call in [("flights", flights), ("hotels", hotels),
                           ("activities", lambda: serp.search_activities("New York"))]:
            report = await sample(name, call)
            if report.get("http") in (401, 403, 429):
                break
            if report.get("results") and os.getenv("TRAVEL_SEARCH_CACHE_SECONDS") == "30":
                await sample(name + "_repeat", call)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True, help="Use configured API quota")
    parser.add_argument("--providers-only", action="store_true")
    args = parser.parse_args()
    asyncio.run(probe(not args.providers_only))
