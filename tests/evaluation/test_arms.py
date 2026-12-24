"""Plans labelled by arm, and resume refusing a different arm (task 6.2)."""

import json

import pytest
from plan_files import (
    ARMS,
    RUNTIME_ARN,
    FakePlanner,
    arms_file,
    generate,
    profiles_file,
    use_fake_planner,
)


@pytest.fixture
def planner(monkeypatch):
    return use_fake_planner(monkeypatch, FakePlanner())


def test_labelled_plans_record_the_arm_and_use_its_runtime(tmp_path, planner):
    out = tmp_path / "plans.json"
    generate(
        profiles_file(tmp_path),
        "--arm",
        "r-web",
        "--arms-file",
        arms_file(tmp_path),
        "-G",
        1,
        "-o",
        out,
    )

    config = json.loads(out.read_text())["config"]
    assert config["arm"] == {
        "label": "r-web",
        "variant": ["web-only"],
        "blocked": False,
        "prompt_path": "prompts/baseline-web.md",
        "image_digest": "sha256:aaa",
        "model_id": "eu.anthropic.claude-sonnet-5",
        "graph_version": "sha256:7b948c10",
        "web_cache_run_id": "run-1",
    }
    assert config["agent_runtime_arn"] == ARMS["r-web"]["runtime_arn"]
    assert set(planner.calls) == {ARMS["r-web"]["runtime_arn"]}


def test_a_graph_arm_records_no_web_cache_run_id(tmp_path, planner):
    out = tmp_path / "plans.json"
    generate(
        profiles_file(tmp_path),
        "--arm",
        "r-sg",
        "--arms-file",
        arms_file(tmp_path),
        "-G",
        1,
        "-o",
        out,
    )
    assert json.loads(out.read_text())["config"]["arm"]["web_cache_run_id"] is None


def test_unlabelled_plans_are_written_as_before(tmp_path, planner):
    out = tmp_path / "plans.json"
    generate(profiles_file(tmp_path), "--agent-runtime-arn", RUNTIME_ARN, "-G", 1, "-o", out)
    config = json.loads(out.read_text())["config"]
    assert "arm" not in config
    assert config["agent_runtime_arn"] == RUNTIME_ARN


def test_resume_with_a_different_arm_names_both(tmp_path, planner, capsys):
    profiles, arms, out = profiles_file(tmp_path), arms_file(tmp_path), tmp_path / "plans.json"
    generate(profiles, "--arm", "r-sg", "--arms-file", arms, "-G", 1, "-o", out)
    with pytest.raises(SystemExit) as exit_:
        generate(profiles, "--arm", "r-web", "--arms-file", arms, "-G", 1, "-o", out, "--resume")
    assert "r-sg" in str(exit_.value) and "r-web" in str(exit_.value)


def test_resume_without_an_arm_on_a_labelled_file_is_refused(tmp_path, planner):
    profiles, arms, out = profiles_file(tmp_path), arms_file(tmp_path), tmp_path / "plans.json"
    generate(profiles, "--arm", "r-sg", "--arms-file", arms, "-G", 1, "-o", out)
    with pytest.raises(SystemExit, match="r-sg, not no arm"):
        generate(profiles, "--agent-runtime-arn", RUNTIME_ARN, "-G", 1, "-o", out, "--resume")


def test_resume_after_an_arm_is_redeployed_names_the_changed_setting(tmp_path, planner):
    profiles, out = profiles_file(tmp_path), tmp_path / "plans.json"
    generate(profiles, "--arm", "r-sg", "--arms-file", arms_file(tmp_path), "-G", 1, "-o", out)
    changed = {**ARMS, "r-sg": {**ARMS["r-sg"], "image_digest": "sha256:bbb"}}
    with pytest.raises(SystemExit, match="different settings for r-sg: image_digest"):
        generate(
            profiles,
            "--arm",
            "r-sg",
            "--arms-file",
            arms_file(tmp_path, changed),
            "-G",
            1,
            "-o",
            out,
            "--resume",
        )


def test_resume_with_the_same_arm_carries_on(tmp_path, planner):
    profiles, arms, out = profiles_file(tmp_path), arms_file(tmp_path), tmp_path / "plans.json"
    generate(profiles, "--arm", "r-sg", "--arms-file", arms, "-G", 1, "-o", out)
    generate(profiles, "--arm", "r-sg", "--arms-file", arms, "-G", 2, "-o", tmp_path / "other.json")
    assert (
        generate(profiles, "--arm", "r-sg", "--arms-file", arms, "-G", 1, "-o", out, "--resume")
        == 0
    )


def test_unknown_arm_lists_the_known_ones(tmp_path, planner):
    with pytest.raises(SystemExit, match="no arm 'r-chat'.*r-sg, r-web"):
        generate(
            profiles_file(tmp_path),
            "--arm",
            "r-chat",
            "--arms-file",
            arms_file(tmp_path),
            "-o",
            tmp_path / "p.json",
        )


def test_an_arm_missing_settings_is_refused(tmp_path, planner):
    arms = {"r-sg": {k: v for k, v in ARMS["r-sg"].items() if k != "graph_version"}}
    with pytest.raises(SystemExit, match="has no graph_version"):
        generate(
            profiles_file(tmp_path),
            "--arm",
            "r-sg",
            "--arms-file",
            arms_file(tmp_path, arms),
            "-o",
            tmp_path / "p.json",
        )


def test_no_arms_file(tmp_path, planner):
    with pytest.raises(SystemExit, match="no arms file"):
        generate(
            profiles_file(tmp_path),
            "--arm",
            "r-sg",
            "--arms-file",
            tmp_path / "nope.json",
            "-o",
            tmp_path / "p.json",
        )


def test_a_conflicting_runtime_arn_is_refused(tmp_path, planner):
    with pytest.raises(SystemExit, match="differs from the runtime for arm r-sg"):
        generate(
            profiles_file(tmp_path),
            "--arm",
            "r-sg",
            "--arms-file",
            arms_file(tmp_path),
            "--agent-runtime-arn",
            ARMS["r-web"]["runtime_arn"],
            "-o",
            tmp_path / "p.json",
        )


def test_the_environment_runtime_does_not_conflict_with_an_arm(tmp_path, planner, monkeypatch):
    monkeypatch.setenv("AGENT_RUNTIME_ARN", ARMS["r-web"]["runtime_arn"])
    out = tmp_path / "plans.json"
    generate(
        profiles_file(tmp_path),
        "--arm",
        "r-sg",
        "--arms-file",
        arms_file(tmp_path),
        "-G",
        1,
        "-o",
        out,
    )
    assert json.loads(out.read_text())["config"]["agent_runtime_arn"] == RUNTIME_ARN


def test_only_one_resume_from(tmp_path):
    import inspect

    import metrics.harness

    assert inspect.getsource(metrics.harness).count("def _resume_from(") == 1


def test_arms_file_default_is_under_data_experiments():
    from metrics.harness import _ARMS_FILE

    assert _ARMS_FILE == "data/experiments/arms.json"
