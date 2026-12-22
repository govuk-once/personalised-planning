"""The arm and the tool-result fields reach, or leave alone, every consumer (6.3, 6.9)."""

import json

import pytest
from plan_files import (
    ARMS,
    FakePlanner,
    arms_file,
    generate,
    profiles_file,
    use_fake_planner,
    write_json,
)

NEW_FIELDS = ("run_stats", "tool_results_file", "tool_call_count", "tool_result_chars")
GUIDE = "/learn-to-drive"
TRUTH = {
    "spines": {
        GUIDE: [
            {
                "step": 1,
                "title": "Get a provisional licence",
                "links": ["https://www.gov.uk/apply-first-provisional-driving-licence"],
            },
            {
                "step": 2,
                "title": "Book your theory test",
                "links": ["https://www.gov.uk/book-theory-test"],
            },
        ]
    },
    "truths": [
        {
            "profile_id": pid,
            "step_by_step": GUIDE,
            "verdicts": [{"step": 1, "verdict": "required"}, {"step": 2, "verdict": "required"}],
        }
        for pid in ("P001", "P002")
    ],
}


class FakeJudge:
    def __init__(self, **kwargs):
        pass

    def load_model(self):
        pass


def fake_consistency(gens, judge, situation, context, repeat):
    return {
        "structure_consistency": 1.0 / len(gens),
        "pairs": [{"status": "judged"}],
        "fact_consistency": 1.0,
        "fact_checks": [],
        "status": "judged",
    }


def fake_relevance(gen, judge, template):
    tasks = [t for step in gen["plan"]["steps"] for t in step["tasks"]]
    return {
        "tasks": [{"title": t["title"], "verdict": "relevant", "rationale": "r"} for t in tasks],
        "status": "judged",
    }


@pytest.fixture
def stub_judge(monkeypatch):
    import metrics.bedrock_judge
    import metrics.consistency
    import metrics.relevance

    monkeypatch.setattr(metrics.bedrock_judge, "BedrockJudge", FakeJudge)
    monkeypatch.setattr(metrics.consistency, "score_consistency", fake_consistency)
    monkeypatch.setattr(metrics.relevance, "score_relevance", fake_relevance)
    monkeypatch.setattr(metrics.relevance, "load_relevance_prompt", lambda: "prompt")
    monkeypatch.setenv("EVAL_ANTHROPIC_MODEL", "judge-model")


@pytest.fixture
def labelled_plans(tmp_path, monkeypatch):
    """Two profiles at G=2, generated for the r-web arm, with tool results."""
    use_fake_planner(monkeypatch, FakePlanner())
    out = tmp_path / "plans.json"
    code = generate(
        profiles_file(tmp_path),
        "--arm",
        "r-web",
        "--arms-file",
        arms_file(tmp_path),
        "-G",
        2,
        "-o",
        out,
    )
    assert code == 0
    return out


def harness_score(plans, out):
    from metrics.harness import main

    assert main(["score", str(plans), "--results-out", str(out)]) == 0
    return json.loads(out.read_text())


def run_app_score(tmp_path, plans, out):
    import run_app

    truth = write_json(tmp_path / "truth.json", TRUTH)
    code = run_app.main(
        [
            str(tmp_path / "profiles.json"),
            str(truth),
            "--from-plans",
            str(plans),
            "--results-out",
            str(out),
        ]
    )
    assert code == 0
    return json.loads(out.read_text())


def without_new_fields(plans, tmp_path):
    doc = json.loads(plans.read_text())
    for gens in doc["plans"].values():
        for gen in gens:
            for field in NEW_FIELDS:
                gen.pop(field)
    doc["config"].pop("generations_without_tool_results")
    return write_json(tmp_path / "old-plans.json", doc)


# ─── 6.3: the arm reaches both results files ─────────────────────────────────


def test_the_arm_reaches_harness_score_results(tmp_path, stub_judge, labelled_plans):
    results = harness_score(labelled_plans, tmp_path / "results.json")
    expected = {k: v for k, v in ARMS["r-web"].items() if k != "runtime_arn"}
    assert results["config"]["arm"] == {"label": "r-web", **expected}
    assert "123456789012" not in json.dumps(results)


def test_the_arm_reaches_run_app_from_plans_results(tmp_path, labelled_plans):
    results = run_app_score(tmp_path, labelled_plans, tmp_path / "quality.json")
    assert results["config"]["arm"]["label"] == "r-web"
    assert results["config"]["arm"]["variant"] == ["web-only"]


def test_unlabelled_results_have_no_arm(tmp_path, stub_judge, monkeypatch):
    from plan_files import RUNTIME_ARN

    use_fake_planner(monkeypatch, FakePlanner())
    out = tmp_path / "plans.json"
    generate(profiles_file(tmp_path), "--agent-runtime-arn", RUNTIME_ARN, "-G", 2, "-o", out)
    assert "arm" not in harness_score(out, tmp_path / "results.json")["config"]
    assert "arm" not in run_app_score(tmp_path, out, tmp_path / "quality.json")["config"]


# ─── 6.9: consumers unaffected by the new fields ─────────────────────────────


def scores(results):
    return {k: v for k, v in results.items() if k not in ("config", "generated_at")}


def test_harness_scores_match_with_and_without_the_new_fields(tmp_path, stub_judge, labelled_plans):
    new = harness_score(labelled_plans, tmp_path / "new.json")
    old = harness_score(without_new_fields(labelled_plans, tmp_path), tmp_path / "old.json")
    assert scores(new) == scores(old)
    assert new["config"]["arm"] == old["config"]["arm"]


def test_run_app_scores_match_with_and_without_the_new_fields(tmp_path, labelled_plans):
    new = run_app_score(tmp_path, labelled_plans, tmp_path / "new.json")
    old = run_app_score(
        tmp_path, without_new_fields(labelled_plans, tmp_path), tmp_path / "old.json"
    )
    assert new["scoring"] == old["scoring"]
    # Both profiles cite step 1 of 2 in each of their plans.
    assert {row["recall"] for row in new["scoring"]["per_profile"]} == {0.5}


def test_resuming_an_old_plans_file_keeps_its_generations(tmp_path, monkeypatch, labelled_plans):
    old = without_new_fields(labelled_plans, tmp_path)
    doc = json.loads(old.read_text())
    kept = doc["plans"].pop("P002") and doc["plans"]["P001"]
    doc["profile_ids"] = ["P001"]
    write_json(old, doc)

    planner = use_fake_planner(monkeypatch, FakePlanner())
    code = generate(
        tmp_path / "profiles.json",
        "--arm",
        "r-web",
        "--arms-file",
        tmp_path / "arms.json",
        "-G",
        2,
        "-o",
        old,
        "--resume",
    )
    assert code == 0
    resumed = json.loads(old.read_text())
    assert resumed["plans"]["P001"] == kept
    assert len(planner.calls) == 2
    assert all(gen["tool_results_file"] for gen in resumed["plans"]["P002"])
    # The old generations predate tool results, so they are not counted as missing them.
    assert resumed["config"]["generations_without_tool_results"] == 0


def test_the_dashboard_pairs_both_results_files(tmp_path, stub_judge, labelled_plans):
    import dashboard

    results_dir = tmp_path / "results"
    results_dir.mkdir()
    harness_score(labelled_plans, results_dir / "harness.json")
    run_app_score(tmp_path, labelled_plans, results_dir / "quality.json")
    runs, skipped = dashboard.build(results_dir)
    assert skipped == []
    [run] = runs
    assert run["file"] == "harness.json"
    assert run["quality_file"] == "quality.json"
    assert set(run["profiles"]) == {"P001", "P002"}


# ─── 7.1: storing a real scored run for compare.py ───────────────────────────


def test_a_scored_labelled_run_is_stored_and_loads(tmp_path, stub_judge, labelled_plans):
    from metrics.experiments import ExperimentError, load_baseline, store_run

    results = tmp_path / "results.json"
    quality = tmp_path / "quality.json"
    harness_score(labelled_plans, results)
    run_app_score(tmp_path, labelled_plans, quality)
    run_dir = tmp_path / "baselines/driving/R-WEB/run-1"

    meta = store_run(labelled_plans, results, quality, run_dir, "driving")
    assert meta["label"] == "r-web"
    assert meta["graph_version"] == ARMS["r-web"]["graph_version"]
    assert meta["shared_prompt_sha256"].startswith("sha256:")
    assert (run_dir / "plans.tool-results").is_dir()

    arm = load_baseline(tmp_path / "baselines", "R-WEB")
    [run] = arm.runs
    assert set(run.profiles) == {"P001", "P002"}
    assert run.profiles["P001"]["recall"] == 0.5
    assert run.profiles["P001"]["relevance"] == 1.0
    assert run.budget["response_time_s"]

    with pytest.raises(ExperimentError, match="already exists"):
        store_run(labelled_plans, results, quality, run_dir, "driving")
    with pytest.raises(ExperimentError, match="was not blocked"):
        store_run(labelled_plans, results, quality, tmp_path / "x/run-1-blocked", "driving")
