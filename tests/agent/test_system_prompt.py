"""The planner's system prompt comes from SYSTEM_PROMPT_PATH (task 4.2)."""

import pytest
from agent_env import APP_DIR, skip_unless_agent_env

skip_unless_agent_env()

import planner_agent  # noqa: E402


def test_default_is_system_prompt_md_in_the_working_directory(monkeypatch):
    monkeypatch.delenv("SYSTEM_PROMPT_PATH", raising=False)
    monkeypatch.chdir(APP_DIR)
    assert planner_agent.DEFAULT_SYSTEM_PROMPT_PATH == "./system_prompt.md"
    assert planner_agent.load_system_prompt() == (APP_DIR / "system_prompt.md").read_text()


def test_override_from_the_environment(monkeypatch, tmp_path):
    prompt = tmp_path / "baseline-web.md"
    prompt.write_text("You are the web baseline.")
    monkeypatch.setenv("SYSTEM_PROMPT_PATH", str(prompt))
    assert planner_agent.load_system_prompt() == "You are the web baseline."


def test_a_missing_file_stops_startup_naming_the_path(monkeypatch, tmp_path):
    missing = tmp_path / "nope.md"
    monkeypatch.setenv("SYSTEM_PROMPT_PATH", str(missing))
    with pytest.raises(RuntimeError, match="nope.md"):
        planner_agent.load_system_prompt()


def test_an_empty_file_stops_startup(tmp_path):
    empty = tmp_path / "empty.md"
    empty.write_text("  \n")
    with pytest.raises(RuntimeError, match="empty"):
        planner_agent.load_system_prompt(str(empty))


def test_local_graph_server_gets_the_arm_settings(monkeypatch):
    monkeypatch.setenv("GRAPH_VARIANT", "web-only")
    monkeypatch.setenv("GRAPH_BLOCK_STEP_BY_STEP", "true")
    monkeypatch.setenv("SOME_SECRET", "x")
    env = planner_agent._local_graph_server_env()
    assert env["GRAPH_VARIANT"] == "web-only"
    assert env["GRAPH_BLOCK_STEP_BY_STEP"] == "true"
    assert "SOME_SECRET" not in env
    assert "PATH" in env
