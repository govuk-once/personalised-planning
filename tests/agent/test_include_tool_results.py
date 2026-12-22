"""The include_tool_results flag, from the payload to the reply (task 4.10)."""

import asyncio
import sys

import pytest
from agent_env import skip_unless_agent_env

skip_unless_agent_env()

import planner_logic  # noqa: E402


class Logger:
    def log(self, *args, **kwargs):
        pass


class StubRunner:
    """Stands in for PlannerAgentRunner, recording what run() was given."""

    calls: list = []

    def __init__(self, logger=None, auth_token=None):
        pass

    async def run(self, prompt, date_today="", include_tool_results=False):
        StubRunner.calls.append({"prompt": prompt, "include_tool_results": include_tool_results})
        reply = {"plan": None, "agent_help": None}
        if include_tool_results:
            reply |= {"tool_results": [], "run_stats": {"cycles": 1}}
        return reply


@pytest.fixture(autouse=True)
def stub_runner(monkeypatch):
    StubRunner.calls = []
    monkeypatch.setattr(planner_logic, "PlannerAgentRunner", StubRunner)


def run_planner(**kwargs):
    return asyncio.run(
        planner_logic.run_planner(
            situation="learning to drive", user_context={"age": 17}, logger=Logger(), **kwargs
        )
    )


def test_flag_absent():
    reply = run_planner()
    assert set(reply) == {"plan", "agent_help", "timestamp"}


def test_flag_true():
    reply = run_planner(include_tool_results=True)
    assert set(reply) == {"plan", "agent_help", "timestamp", "tool_results", "run_stats"}
    assert StubRunner.calls[-1]["include_tool_results"] is True


def test_the_prompt_is_the_same_with_or_without_the_flag():
    run_planner()
    run_planner(include_tool_results=True)
    assert StubRunner.calls[0]["prompt"] == StubRunner.calls[1]["prompt"]


# ─── main.py: the AgentCore entrypoint ────────────────────────────────────────


@pytest.fixture
def entrypoint(monkeypatch):
    """main.main, imported with its AWS Secrets Manager call stubbed out, and run_planner
    replaced by a recorder."""
    import shared.secrets_manager

    monkeypatch.setattr(shared.secrets_manager, "load_secrets_into_env", lambda *a, **k: None)
    monkeypatch.delitem(sys.modules, "main", raising=False)
    import main

    seen = []

    async def fake_run_planner(**kwargs):
        seen.append(kwargs)
        return {"plan": None}

    monkeypatch.setattr(main, "run_planner", fake_run_planner)

    def call(payload):
        asyncio.run(main.main(payload, None))
        return seen[-1]

    return call


@pytest.mark.parametrize(
    ("payload", "expected"),
    [
        ({"situation": "s"}, False),
        ({"situation": "s", "include_tool_results": True}, True),
        ({"situation": "s", "include_tool_results": "yes"}, False),
        ({"situation": "s", "include_tool_results": 1}, False),
        ({"situation": "s", "user_context": {"include_tool_results": True}}, False),
    ],
)
def test_only_a_top_level_true_turns_it_on(entrypoint, payload, expected):
    kwargs = entrypoint(payload)
    assert kwargs["include_tool_results"] is expected
    assert kwargs["user_context"] == payload.get("user_context")


def test_a_user_context_key_is_just_a_fact():
    reply = asyncio.run(
        planner_logic.run_planner(
            situation="s", user_context={"include_tool_results": True}, logger=Logger()
        )
    )
    assert set(reply) == {"plan", "agent_help", "timestamp"}
    assert "include_tool_results: True" in StubRunner.calls[-1]["prompt"]
    assert StubRunner.calls[-1]["include_tool_results"] is False
