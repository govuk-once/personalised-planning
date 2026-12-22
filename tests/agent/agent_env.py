"""Helpers for the planner tests: where the planner lives, and when to skip."""

from pathlib import Path

AGENT_DIR = Path(__file__).resolve().parents[2] / "agent"
APP_DIR = AGENT_DIR / "app"

AGENT_ENV_REASON = "needs the agent's environment: cd agent && uv run pytest ../tests/agent"

# What the planner imports that only the agent's environment is sure to have.
AGENT_PACKAGES = ("strands", "fastapi", "bedrock_agentcore", "mcp", "botocore", "dotenv")


def skip_unless_agent_env() -> None:
    """Skip the calling test module unless the planner's dependencies are all importable."""
    import pytest

    for package in AGENT_PACKAGES:
        pytest.importorskip(package, reason=AGENT_ENV_REASON)
