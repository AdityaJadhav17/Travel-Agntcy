"""Count model usage without recording prompts, responses or provider identifiers."""
import json
import logging

from langchain_core.callbacks import BaseCallbackHandler

from common.travel_timing import current_request_id

logger = logging.getLogger("lungo.travel.timing")


class TravelUsage(BaseCallbackHandler):
    run_inline = True

    def __init__(self, role):
        self.role = role or "default"

    def _record(self, outcome, usage=None):
        fields = {"role": self.role, "outcome": outcome, "request_id": current_request_id()}
        if usage:
            fields.update(input_tokens=usage["input_tokens"], output_tokens=usage["output_tokens"],
                          cached_tokens=(usage.get("input_token_details") or {}).get("cache_read", 0))
        logger.info("travel_usage %s", json.dumps(fields))

    def on_llm_end(self, response, **kwargs):
        generation = next((item for group in response.generations for item in group), None)
        usage = getattr(getattr(generation, "message", None), "usage_metadata", None)
        self._record("success" if usage else "unmetered", usage)

    def on_llm_error(self, error, **kwargs):
        self._record("error")
