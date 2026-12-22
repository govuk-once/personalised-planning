"""Fixtures for the plan-generation tests: profiles, arms, and a stand-in planner."""

import json
import uuid
from pathlib import Path

PLAN_GENERATION_DIR = Path(__file__).resolve().parents[2] / "scripts/evaluation/plan-generation"

RUNTIME_ARN = "arn:aws:bedrock-agentcore:eu-west-2:123456789012:runtime/plannerExpBaseline-abc"
WEB_ARN = "arn:aws:bedrock-agentcore:eu-west-2:123456789012:runtime/plannerExpWeb-def"

ARMS = {
    "r-sg": {
        "runtime_arn": RUNTIME_ARN,
        "variant": ["baseline"],
        "blocked": False,
        "prompt_path": "./system_prompt.md",
        "image_digest": "sha256:aaa",
        "model_id": "eu.anthropic.claude-sonnet-5",
        "graph_version": "sha256:7b948c10",
    },
    "r-web": {
        "runtime_arn": WEB_ARN,
        "variant": ["web-only"],
        "blocked": False,
        "prompt_path": "prompts/baseline-web.md",
        "image_digest": "sha256:aaa",
        "model_id": "eu.anthropic.claude-sonnet-5",
        "graph_version": "sha256:7b948c10",
        "web_cache_run_id": "run-1",
    },
}

PLAN = {
    "title": "Learning to drive",
    "summary": "s",
    "steps": [
        {
            "title": "Get a provisional licence",
            "tasks": [
                {
                    "title": "Apply for your first provisional driving licence",
                    "gov_service_url": "https://www.gov.uk/apply-first-provisional-driving-licence",
                }
            ],
        }
    ],
}


def write_json(path: Path, data) -> Path:
    path.write_text(json.dumps(data, indent=2))
    return path


def profiles_file(tmp_path: Path, ids=("P001", "P002")) -> Path:
    profiles = [{"id": pid, "situation": f"{pid} wants to learn to drive"} for pid in ids]
    return write_json(tmp_path / "profiles.json", {"profiles": profiles})


def arms_file(tmp_path: Path, arms=None) -> Path:
    return write_json(tmp_path / "arms.json", arms or ARMS)


def tool_results(n=2):
    return [
        {
            "index": i,
            "tool_use_id": f"t{i}",
            "tool_name": "plan_journey",
            "input": {"life_event_ids": ["driving"]},
            "status": "success",
            "result": "x" * (100 + i),
            "result_chars": 100 + i,
            "duration_ms": 10,
        }
        for i in range(n)
    ]


class FakePlanner:
    """Stands in for `metrics.agent_calls.generate_one`, recording each call."""

    def __init__(self, with_tool_results=True):
        self.with_tool_results = with_tool_results
        self.calls = []

    def __call__(self, client, runtime_arn, situation, context, max_attempts):
        self.calls.append(runtime_arn)
        gen = {
            "plan": PLAN,
            "situation": situation,
            "context": context,
            "session_id": f"eval-{uuid.uuid4()}",
            "response_time_s": 12.5,
        }
        if self.with_tool_results:
            results = tool_results()
            return {**gen, "tool_results": results, "run_stats": {"cycles": 3}}, None
        return {**gen, "no_tool_results": True}, None


def use_fake_planner(monkeypatch, planner: FakePlanner) -> FakePlanner:
    """Route `harness generate` to the fake planner, with no AWS client."""
    import metrics.agent_calls
    import run_app

    monkeypatch.setattr(metrics.agent_calls, "generate_one", planner)
    monkeypatch.setattr(run_app, "make_agent_client", lambda arn, timeout=None: object())
    monkeypatch.delenv("AGENT_RUNTIME_ARN", raising=False)
    return planner


def generate(*argv) -> int:
    from metrics.harness import main

    return main(["generate", *map(str, argv)])
