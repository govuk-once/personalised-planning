"""Get one plan from the hosted planner agent, retrying transient failures."""

import json
import sys
import time
import uuid

from botocore.exceptions import (
    ClientError,
    ConnectionError as BotoConnectionError,
    EndpointConnectionError,
    HTTPClientError,
)

# Error codes InvokeAgentRuntime can return that are worth retrying.
_TRANSIENT_CODES = frozenset(
    {
        "ThrottlingException",
        "InternalServerException",
        "RetryableConflictException",
        "RuntimeClientError",
    }
)


def is_transient(exc: RuntimeError) -> bool:
    """Whether a failed agent call is worth retrying.

    Retries throttling, server errors, timeouts, connection errors and replies
    that were not valid. Anything else (access denied, bad request, missing or
    expired credentials, unknown errors) is treated as permanent so it fails at
    once instead of looping.

    Args:
        exc: The RuntimeError raised by ``run_app.call_api``; the underlying
            error is on ``__cause__``.

    Returns:
        True if another attempt might succeed.
    """
    cause = exc.__cause__
    if isinstance(cause, ClientError):
        return cause.response.get("Error", {}).get("Code") in _TRANSIENT_CODES
    if isinstance(
        cause, BotoConnectionError | EndpointConnectionError | HTTPClientError | OSError
    ):
        return True
    # No cause: the agent replied but with no usable output. A bad JSON body is
    # the same kind of failure.
    return cause is None or isinstance(cause, json.JSONDecodeError)


def generate_one(
    client, runtime_arn: str, situation: str, context: dict, max_attempts: int
) -> tuple[dict | None, str | None]:
    """Get one plan from the hosted agent, retrying transient failures.

    Waits 5s, 10s, 20s... (capped at 60s) between attempts. Retrying is safe: the
    planner has no side effects and every call uses a fresh session.

    Args:
        client: Client from ``run_app.make_agent_client``.
        runtime_arn: ARN of the deployed planner runtime.
        situation: The profile's situation sentence from ``profile_situation``.
        context: The user_context dict from ``profile_context``.
        max_attempts: Total tries, including the first.

    Returns:
        ``(generation, None)`` on success, or ``(None, last_error)``. A
        generation holds the ``plan`` with the ``situation`` and ``context``
        the planner was given, its ``session_id``, and ``response_time_s``: how
        long the successful call took (no retries or waits). It also has the
        planner's ``tool_results`` and ``run_stats``, or ``no_tool_results:
        True`` if the runtime didn't return them (one deployed before they
        existed). The harness moves the tool results into their own file.
    """
    from run_app import call_api

    error = "no attempts made"
    for attempt in range(1, max_attempts + 1):
        session_id = f"eval-{uuid.uuid4()}"
        started = time.perf_counter()
        try:
            reply = call_api(
                client,
                runtime_arn,
                situation,
                context,
                session_id,
                include_tool_results=True,
            )
            elapsed = round(time.perf_counter() - started, 3)
            plan = reply.get("plan")
        except RuntimeError as exc:
            error = str(exc)
            if not is_transient(exc):
                return None, error
        else:
            if plan:
                generation = {"plan": plan, "situation": situation, "context": context}
                generation |= {"session_id": session_id, "response_time_s": elapsed}
                if isinstance(reply.get("tool_results"), list):
                    generation["tool_results"] = reply["tool_results"]
                    generation["run_stats"] = reply.get("run_stats")
                else:
                    generation["no_tool_results"] = True
                return generation, None
            error = "no plan in response"

        if attempt < max_attempts:
            wait = min(60, 5 * 2 ** (attempt - 1))
            print(
                f"  attempt {attempt}/{max_attempts} failed ({error}); "
                f"retrying in {wait}s",
                file=sys.stderr,
            )
            time.sleep(wait)
    return None, error
