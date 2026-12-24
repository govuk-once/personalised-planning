"""How long `harness generate` waits for each plan (--timeout)."""

import json

import pytest
import run_app
from plan_files import RUNTIME_ARN, FakePlanner, generate, profiles_file, use_fake_planner


@pytest.fixture
def timeouts(monkeypatch):
    """Use the fake planner, and record the timeout each client is made with."""
    use_fake_planner(monkeypatch, FakePlanner())
    seen = []

    def client(arn, timeout=None):
        seen.append(timeout)
        return object()

    monkeypatch.setattr(run_app, "make_agent_client", client)
    return seen


def run(tmp_path, *flags, out="plans.json"):
    path = tmp_path / out
    generate(
        profiles_file(tmp_path), "--agent-runtime-arn", RUNTIME_ARN, "-G", 1, "-o", path, *flags
    )
    return path


def test_waits_15_minutes_by_default_and_records_it(tmp_path, timeouts):
    path = run(tmp_path)
    assert timeouts == [900]
    assert json.loads(path.read_text())["config"]["timeout_s"] == 900


def test_a_given_timeout_is_used_and_recorded(tmp_path, timeouts):
    path = run(tmp_path, "--timeout", 300)
    assert timeouts == [300]
    assert json.loads(path.read_text())["config"]["timeout_s"] == 300


def test_a_timeout_below_one_second_is_refused(tmp_path, timeouts):
    with pytest.raises(SystemExit, match="--timeout must be at least 1"):
        run(tmp_path, "--timeout", 0)


def test_resume_with_a_different_timeout_warns(tmp_path, timeouts, capsys):
    run(tmp_path, "--timeout", 300)
    run(tmp_path, "--resume")
    assert "started with --timeout 300, not 900" in capsys.readouterr().err


def test_resume_of_a_file_from_before_the_flag_assumes_300(tmp_path, timeouts, capsys):
    path = run(tmp_path)
    doc = json.loads(path.read_text())
    del doc["config"]["timeout_s"]
    path.write_text(json.dumps(doc))
    run(tmp_path, "--resume", "--timeout", 300)
    assert "--timeout" not in capsys.readouterr().err
