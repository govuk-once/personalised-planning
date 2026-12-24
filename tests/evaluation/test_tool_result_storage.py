"""Tool results asked for, stored one file per generation, and loaded (tasks 6.5 to 6.8)."""

import io
import json
import shutil

import pytest
from plan_files import (
    PLAN,
    RUNTIME_ARN,
    FakePlanner,
    generate,
    profiles_file,
    tool_results,
    use_fake_planner,
)

# ─── run_app.call_api (6.5) ───────────────────────────────────────────────────


class FakeClient:
    """A bedrock-agentcore client that records payloads and replies from a list."""

    def __init__(self, *outputs):
        self.outputs = list(outputs)
        self.payloads = []

    def invoke_agent_runtime(self, **kwargs):
        self.payloads.append(json.loads(kwargs["payload"]))
        output = self.outputs.pop(0)
        if isinstance(output, Exception):
            raise output
        return {"response": io.BytesIO(json.dumps({"output": output}).encode())}


def test_call_api_sends_the_flag_only_when_asked():
    from run_app import call_api

    client = FakeClient({"plan": PLAN}, {"plan": PLAN})
    call_api(client, RUNTIME_ARN, "s", {"age": 17})
    call_api(client, RUNTIME_ARN, "s", {"age": 17}, include_tool_results=True)
    assert client.payloads[0] == {"situation": "s", "user_context": {"age": 17}}
    assert client.payloads[1] == {
        "situation": "s",
        "user_context": {"age": 17},
        "include_tool_results": True,
    }


def test_run_app_on_its_own_does_not_ask_for_tool_results():
    import run_app

    client = FakeClient({"plan": PLAN})
    profile = {"id": "P001", "situation": "s"}
    failures = []
    [(_, _, response)] = list(run_app._from_agent(client, RUNTIME_ARN, [profile], failures))
    assert "include_tool_results" not in client.payloads[0]
    assert response == {"plan": PLAN}


# ─── metrics.agent_calls.generate_one (6.6) ──────────────────────────────────


@pytest.fixture
def no_sleep(monkeypatch):
    import metrics.agent_calls

    monkeypatch.setattr(metrics.agent_calls.time, "sleep", lambda s: None)


def test_generate_one_returns_the_tool_results(no_sleep):
    from metrics.agent_calls import generate_one

    client = FakeClient({"plan": PLAN, "tool_results": tool_results(), "run_stats": {"cycles": 3}})
    gen, error = generate_one(client, RUNTIME_ARN, "s", {}, 3)
    assert error is None
    assert client.payloads[0]["include_tool_results"] is True
    assert gen["tool_results"] == tool_results()
    assert gen["run_stats"] == {"cycles": 3}
    assert "no_tool_results" not in gen
    assert isinstance(gen["response_time_s"], float)


def test_an_old_runtime_reply_is_marked(no_sleep):
    from metrics.agent_calls import generate_one

    gen, _ = generate_one(FakeClient({"plan": PLAN}), RUNTIME_ARN, "s", {}, 3)
    assert gen["no_tool_results"] is True
    assert "tool_results" not in gen
    assert gen["plan"] == PLAN


def test_only_the_successful_attempt_is_timed(no_sleep, monkeypatch):
    import metrics.agent_calls
    from botocore.exceptions import ClientError

    throttled = ClientError({"Error": {"Code": "ThrottlingException"}}, "InvokeAgentRuntime")
    client = FakeClient(throttled, {"plan": PLAN, "tool_results": [], "run_stats": {}})
    # The failed attempt reads the clock once, as it starts; the good one starts at 200s, takes 2s.
    clock = iter([0.0, 200.0, 202.0])
    monkeypatch.setattr(metrics.agent_calls.time, "perf_counter", lambda: next(clock))

    gen, error = metrics.agent_calls.generate_one(client, RUNTIME_ARN, "s", {}, 3)
    assert error is None
    assert len(client.payloads) == 2
    assert gen["response_time_s"] == 2.0


# ─── harness generate (6.7) ──────────────────────────────────────────────────


def run_two_by_two(tmp_path, monkeypatch, planner):
    use_fake_planner(monkeypatch, planner)
    out = tmp_path / "run" / "plans.json"
    out.parent.mkdir()
    code = generate(profiles_file(tmp_path), "--agent-runtime-arn", RUNTIME_ARN, "-G", 2, "-o", out)
    return code, out, json.loads(out.read_text())


def test_two_profiles_at_g2_give_four_files_and_the_entry_fields(tmp_path, monkeypatch):
    code, out, doc = run_two_by_two(tmp_path, monkeypatch, FakePlanner())
    assert code == 0
    folder = out.parent / "plans.tool-results"
    assert len(list(folder.glob("*.json"))) == 4

    for gens in doc["plans"].values():
        for gen in gens:
            assert set(gen) == {
                "plan",
                "situation",
                "context",
                "session_id",
                "response_time_s",
                "run_stats",
                "tool_results_file",
                "tool_call_count",
                "tool_result_chars",
            }
            assert gen["tool_results_file"] == f"plans.tool-results/{gen['session_id']}.json"
            assert gen["tool_call_count"] == 2
            assert gen["tool_result_chars"] == 100 + 101
            assert gen["run_stats"] == {"cycles": 3}
            stored = json.loads((out.parent / gen["tool_results_file"]).read_text())
            assert stored == {
                "session_id": gen["session_id"],
                "tool_results": tool_results(),
                "run_stats": {"cycles": 3},
            }
    assert doc["config"]["generations_without_tool_results"] == 0


def test_paths_resolve_after_copying_the_folder(tmp_path, monkeypatch):
    from metrics.tool_results import load_tool_results

    _, out, _ = run_two_by_two(tmp_path, monkeypatch, FakePlanner())
    copy = tmp_path / "elsewhere"
    shutil.copytree(out.parent, copy)
    shutil.rmtree(out.parent)

    doc = json.loads((copy / "plans.json").read_text())
    for gens in doc["plans"].values():
        for gen in gens:
            assert load_tool_results(copy / "plans.json", gen)["tool_results"] == tool_results()


def test_an_old_runtime_is_warned_about_once_and_counted(tmp_path, monkeypatch, capsys):
    code, out, doc = run_two_by_two(tmp_path, monkeypatch, FakePlanner(with_tool_results=False))
    assert code == 0
    err = capsys.readouterr().err
    assert err.count("returned no tool results") == 1
    assert "plannerExpBaseline-abc" in err
    assert "123456789012" not in err.split("returned no tool results")[0].splitlines()[-1]
    assert doc["config"]["generations_without_tool_results"] == 4
    for gens in doc["plans"].values():
        for gen in gens:
            assert gen["no_tool_results"] is True
            assert gen["tool_results_file"] is None
    assert not (out.parent / "plans.tool-results").exists()


def test_every_saved_entry_has_its_file_when_a_run_stops(tmp_path, monkeypatch):
    planner = FakePlanner()

    def stop_on_second_profile(client, arn, situation, context, max_attempts):
        if situation.startswith("P002"):
            raise KeyboardInterrupt
        return planner(client, arn, situation, context, max_attempts)

    use_fake_planner(monkeypatch, stop_on_second_profile)
    out = tmp_path / "plans.json"
    with pytest.raises(KeyboardInterrupt):
        generate(profiles_file(tmp_path), "--agent-runtime-arn", RUNTIME_ARN, "-G", 2, "-o", out)

    doc = json.loads(out.read_text())
    assert list(doc["plans"]) == ["P001"]
    for gen in doc["plans"]["P001"]:
        assert (tmp_path / gen["tool_results_file"]).is_file()


# ─── metrics.tool_results.load_tool_results (6.8) ────────────────────────────


def test_load_returns_results_and_stats(tmp_path, monkeypatch):
    from metrics.tool_results import load_tool_results

    _, out, doc = run_two_by_two(tmp_path, monkeypatch, FakePlanner())
    loaded = load_tool_results(out, doc["plans"]["P001"][1])
    assert loaded == {"tool_results": tool_results(), "run_stats": {"cycles": 3}}


def test_load_returns_none_when_none_were_recorded():
    from metrics.tool_results import load_tool_results

    assert load_tool_results("plans.json", {"plan": PLAN}) is None
    assert load_tool_results("plans.json", {"plan": PLAN, "tool_results_file": None}) is None


def test_load_names_a_missing_path(tmp_path):
    from metrics.tool_results import ToolResultsError, load_tool_results

    gen = {"tool_results_file": "plans.tool-results/eval-gone.json"}
    with pytest.raises(ToolResultsError, match="eval-gone.json"):
        load_tool_results(tmp_path / "plans.json", gen)


def test_load_names_an_unreadable_path(tmp_path):
    from metrics.tool_results import ToolResultsError, load_tool_results

    (tmp_path / "plans.tool-results").mkdir()
    (tmp_path / "plans.tool-results" / "bad.json").write_text("{not json")
    with pytest.raises(ToolResultsError, match="bad.json"):
        load_tool_results(
            tmp_path / "plans.json", {"tool_results_file": "plans.tool-results/bad.json"}
        )
