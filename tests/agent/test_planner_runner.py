"""Tool-result capture in the planner runner (tasks 4.8 and 4.9).

Strands' Agent, the Bedrock model and the MCP client are stubbed: no model or graph calls.
"""

import asyncio
from types import SimpleNamespace

import pytest
from agent_env import skip_unless_agent_env

skip_unless_agent_env()

import planner_agent  # noqa: E402
from strands.types.exceptions import StructuredOutputException  # noqa: E402
from structured_outputs import ResultPayload  # noqa: E402


class RecordingLogger:
    session_id = "test-session"

    def __init__(self):
        self.calls = []

    def log(self, level, message, **fields):
        self.calls.append((level, message, fields))


def tool_event(tool_use_id, name="plan_journey", tool_input=None):
    return SimpleNamespace(
        tool_use={"toolUseId": tool_use_id, "name": name, "input": tool_input or {}}
    )


# ─── hooks (4.8) ──────────────────────────────────────────────────────────────


def test_hooks_time_each_call_and_log_as_before(monkeypatch):
    clock = iter([10.0, 10.5, 11.0, 12.25, 12.25, 13.0])
    monkeypatch.setattr(planner_agent.time, "perf_counter", lambda: next(clock))
    logger = RecordingLogger()
    hooks = planner_agent.PlannerObservabilityHooks(logger)

    hooks._on_tool_start(tool_event("a", "list_life_events"))  # 10.0
    hooks._on_tool_end(tool_event("a", "list_life_events"))  # 10.5
    hooks._on_tool_start(tool_event("b", "plan_journey", {"life_event_ids": ["driving"]}))  # 11.0
    hooks._on_tool_end(tool_event("b"))  # 12.25
    hooks._on_tool_start(tool_event("c"))  # never ends: no duration

    assert hooks.durations_ms() == {"a": 500, "b": 1250}
    assert logger.calls[:4] == [
        (
            "INFO",
            "TOOL USE: list_life_events",
            {
                "tool_use_id": "a",
                "tool_name": "list_life_events",
                "input": "{}",
                "step": "tool_use",
            },
        ),
        (
            "INFO",
            "Tool result received",
            {"tool_use_id": "a", "elapsed_since_last_tool_result_s": None, "step": "tool_result"},
        ),
        (
            "INFO",
            "TOOL USE: plan_journey",
            {
                "tool_use_id": "b",
                "tool_name": "plan_journey",
                "input": "{'life_event_ids': ['driving']}",
                "step": "tool_use",
            },
        ),
        (
            "INFO",
            "Tool result received",
            {"tool_use_id": "b", "elapsed_since_last_tool_result_s": 1.75, "step": "tool_result"},
        ),
    ]


def test_the_structured_output_tool_name_comes_from_the_generated_spec():
    assert planner_agent.STRUCTURED_OUTPUT_TOOL == "ResultPayload"


# ─── runner paths (4.9) ───────────────────────────────────────────────────────

PLAN = {
    "title": "Learning to drive",
    "summary": "s",
    "reasoning": "r",
    "steps": [
        {
            "title": "Get a provisional licence",
            "summary": "s",
            "status": "Not started",
            "tasks": [
                {
                    "title": "Apply",
                    "summary": "s",
                    "callout": None,
                    "methods": ["Online"],
                    "dept": "DVLA",
                    "gov_service_name": "Apply for your first provisional driving licence",
                    "gov_service_url": "https://www.gov.uk/apply-first-provisional-driving-licence",
                    "cost": 34.0,
                    "what_to_expect": "w",
                    "requirements": [],
                }
            ],
        }
    ],
}

MESSAGES = [
    {
        "role": "assistant",
        "content": [
            {
                "toolUse": {
                    "toolUseId": "t1",
                    "name": "plan_journey",
                    "input": {"life_event_ids": ["driving"]},
                }
            },
        ],
    },
    {
        "role": "user",
        "content": [
            {
                "toolResult": {
                    "toolUseId": "t1",
                    "status": "success",
                    "content": [{"text": "RESULT-MARKER-7f3a"}],
                }
            },
        ],
    },
    {
        "role": "assistant",
        "content": [
            {"toolUse": {"toolUseId": "t2", "name": "ResultPayload", "input": {}}},
        ],
    },
    {
        "role": "user",
        "content": [
            {"toolResult": {"toolUseId": "t2", "status": "success", "content": [{"text": "ok"}]}},
        ],
    },
]


class FakeMetrics:
    accumulated_usage = {"inputTokens": 100, "outputTokens": 20, "totalTokens": 120}

    def get_summary(self):
        return {"total_cycles": 3, "total_duration": 4.5, "tool_usage": {}}


def fake_agent_class(outcome):
    """An Agent whose invoke_async runs one tool call through the hooks, then returns
    `outcome` as the structured output, or raises it."""

    class FakeAgent:
        def __init__(self, hooks, **kwargs):
            self.hooks = hooks
            self.messages = []
            self.event_loop_metrics = FakeMetrics()

        async def invoke_async(self, prompt, structured_output_model):
            assert structured_output_model is ResultPayload
            [hooks] = self.hooks
            hooks._on_tool_start(tool_event("t1"))
            hooks._on_tool_end(tool_event("t1"))
            self.messages = MESSAGES
            if isinstance(outcome, Exception):
                raise outcome
            return SimpleNamespace(structured_output=outcome, metrics=self.event_loop_metrics)

    return FakeAgent


OUTCOMES = {
    "success": ResultPayload.model_validate({"plan": PLAN}),
    "structured_output_failure": StructuredOutputException("could not validate"),
    "no_structured_output": None,
}


def run(monkeypatch, outcome, **kwargs):
    monkeypatch.setattr(planner_agent, "Agent", fake_agent_class(outcome))
    monkeypatch.setattr(planner_agent, "BedrockModel", lambda **kw: object())
    monkeypatch.setattr(planner_agent, "_build_mcp_client_service_graph", lambda: object())
    logger = RecordingLogger()
    runner = planner_agent.PlannerAgentRunner(logger=logger)
    return asyncio.run(runner.run("Situation: learning to drive", **kwargs)), logger


@pytest.mark.parametrize("path", OUTCOMES)
def test_without_the_flag_the_reply_is_unchanged(monkeypatch, path):
    reply, _ = run(monkeypatch, OUTCOMES[path])
    assert set(reply) == {"plan", "agent_help"}


@pytest.mark.parametrize("path", OUTCOMES)
def test_with_the_flag_every_path_returns_tool_results_and_run_stats(monkeypatch, path):
    reply, _ = run(monkeypatch, OUTCOMES[path], include_tool_results=True)
    assert set(reply) == {"plan", "agent_help", "tool_results", "run_stats"}

    [entry] = reply["tool_results"]
    assert entry["tool_name"] == "plan_journey"
    assert entry["result"] == "RESULT-MARKER-7f3a"
    assert isinstance(entry["duration_ms"], int)
    assert reply["run_stats"]["input_tokens"] == 100
    assert reply["run_stats"]["cycles"] == 3
    assert reply["run_stats"]["tool_calls_by_name"] == {"plan_journey": 1}
    assert reply["run_stats"]["model_id"] == planner_agent.MODEL_ID


def test_success_still_returns_the_plan(monkeypatch):
    reply, _ = run(monkeypatch, OUTCOMES["success"], include_tool_results=True)
    assert reply["plan"]["steps"][0]["tasks"][0]["completed"] is False


def test_full_results_are_not_logged(monkeypatch):
    _, logger = run(monkeypatch, OUTCOMES["success"], include_tool_results=True)
    assert "RESULT-MARKER-7f3a" not in repr(logger.calls)


def test_a_crash_still_raises(monkeypatch):
    with pytest.raises(RuntimeError, match="boom"):
        run(monkeypatch, RuntimeError("boom"), include_tool_results=True)
