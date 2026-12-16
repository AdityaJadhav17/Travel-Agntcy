"""Opt-in paired synthetic routing benchmark. No inventory requests."""
import argparse
import asyncio
import json
import logging
import os
from time import perf_counter


async def main():
    logging.disable(logging.CRITICAL)
    os.environ.update(TRACING_ENABLED="false", LANGSMITH_TRACING="false", LANGCHAIN_TRACING_V2="false",
                      LITELLM_LOCAL_MODEL_COST_MAP="True")
    from scripts.evaluate_live_routing import cases
    from agents.supervisors.travel.graph.graph import TravelGraph
    from langchain_core.callbacks.usage import get_usage_metadata_callback
    from langchain_core.messages import HumanMessage

    graph = TravelGraph()
    for index, (label, text, expected) in enumerate(cases()[:8]):
        for combined in ((False, True) if index % 2 == 0 else (True, False)):
            os.environ["TRAVEL_COMBINED_DECISION_ENABLED"] = str(combined).lower()
            state = {"messages": [HumanMessage(content=text)]}
            start = perf_counter()
            with get_usage_metadata_callback() as usage:
                decision = await graph._supervisor_node(state)
                params = decision.get("combined_search_params")
                if params is None and decision["next_node"] == "travel_search":
                    params = await graph._extract_travel_params(graph._extraction_context(state, text))
            fields = params.model_dump() if params else {}
            totals = list(usage.usage_metadata.values())
            print(json.dumps(dict(case=label, combined=combined, merged=bool(decision.get("combined_search_params")),
                                  passed=bool(params) and all(fields.get(k) == v for k, v in expected.items()),
                                  ms=round((perf_counter() - start) * 1000, 1),
                                  inputs=sum(u["input_tokens"] for u in totals),
                                  outputs=sum(u["output_tokens"] for u in totals))), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True)
    parser.parse_args()
    asyncio.run(main())
