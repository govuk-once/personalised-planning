from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException
from planner_agent import PlannerAgentRunner
from shared.log_utils import StructuredLogger


def _date_today(user_context: dict[str, Any] | None) -> str:
    """Without `today` the agent dates relative times from its training cutoff."""
    today = (user_context or {}).get("today")
    if today:
        return f"Today's date is {today}. Resolve every relative date against it."
    return ""


async def run_planner(
    situation: str,
    auth_token: str | None = None,
    user_context: dict[str, Any] | None = None,
    logger: StructuredLogger | None = None,
    include_tool_results: bool = False,
) -> dict[str, Any]:
    """
    Core planning logic shared between local FastAPI and AgentCore entrypoints.

    With include_tool_results (only the evaluation harness sets it), the response also has
    `tool_results` and `run_stats`.
    """
    try:
        logger.log("INFO", "Planner agent invoked")

        if not situation:
            raise HTTPException(
                status_code=400,
                detail="'situation' is required in the input payload.",
            )

        if auth_token:
            logger.log("INFO", "Authorization token received", step="auth")
        else:
            logger.log("INFO", "No Authorization token provided", step="auth")

        logger.log(
            "INFO",
            "Processing request",
            situation=situation,
            step="process_request",
        )

        agent = PlannerAgentRunner(logger=logger, auth_token=auth_token)

        date_today = _date_today(user_context)

        # Build the prompt — include user context facts if provided, as these
        # allow check_eligibility to return more precise verdicts
        prompt = _build_prompt(situation, user_context)
        logger.log(
            "INFO",
            "Prompt sent to Agent",
            prompt=prompt,
            context=date_today,
            step="process_request",
        )

        outputs = await agent.run(
            prompt, date_today=date_today, include_tool_results=include_tool_results
        )

        response = {
            "plan": outputs["plan"],
            "agent_help": outputs["agent_help"],
            "timestamp": datetime.now(UTC).isoformat(),
        }
        if include_tool_results:
            response["tool_results"] = outputs["tool_results"]
            response["run_stats"] = outputs["run_stats"]
        return response

    except Exception as e:
        logger.log("ERROR", "Planner processing failed", error=str(e))
        raise HTTPException(status_code=500, detail=f"Planner processing failed: {str(e)}") from e


def _build_prompt(situation: str, user_context: dict[str, Any] | None) -> str:
    """
    Build the agent prompt from the user's situation description and any
    structured facts that can sharpen eligibility checks.

    ``today`` is excluded — it is surfaced via :func:`_context_note` as a
    system-level directive rather than a generic fact line.
    """
    prompt = f"Situation: {situation}"

    if user_context:
        facts = []
        # Surface any structured facts the caller has provided so check_eligibility
        # can run meaningful rules without needing to ask the user again
        for key, value in user_context.items():
            if key == "today":
                continue
            if value is not None:
                facts.append(f"{key}: {value}")
        if facts:
            prompt += "\n\nKnown facts about this person:\n" + "\n".join(facts)

    return prompt
