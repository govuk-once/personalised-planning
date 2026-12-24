"""The comparison tool: stored runs, locked margins, the bootstrap and the rules (7.1–7.6)."""

import json
from pathlib import Path

import pytest
from experiment_runs import EVENTS, MARGINS, STACKS, values, write_arm, write_run

SIZES = {"driving": 18, "having-a-baby": 38}
SNAPSHOT = Path(__file__).parent / "__snapshots__" / "compare_e1-a1.md"


@pytest.fixture
def lab(tmp_path):
    """Stacks and locked margins, and R-SG and R-WEB baselines run twice."""
    from metrics.experiments import lock_margins

    (tmp_path / "stacks.json").write_text(json.dumps(STACKS))
    (tmp_path / "margins.json").write_text(json.dumps(MARGINS))
    lock_margins(tmp_path / "margins.json")
    write_arm(tmp_path, "baselines/R-SG", SIZES, runs=2, label="r-sg")
    write_arm(tmp_path, "baselines/R-WEB", SIZES, runs=2, label="r-web", blocked=True, seed=7)
    return tmp_path


def compare(lab, experiment, challenger, champion="R-SG", *extra, resamples=1000):
    from metrics.compare import main

    out = lab / "out"
    code = main(
        [
            "compare",
            experiment,
            "--challenger",
            str(challenger),
            "--champion",
            str(champion),
            "--baselines",
            str(lab / "baselines"),
            "--stacks",
            str(lab / "stacks.json"),
            "--margins",
            str(lab / "margins.json"),
            "--resamples",
            str(resamples),
            "-o",
            str(out),
            *extra,
        ]
    )
    if code:
        return code, None
    return code, json.loads(out.with_suffix(".json").read_text())


def challenger(lab, shift=None, **kw):
    return write_arm(lab, "challengers/c1", SIZES, shift=shift, seed=3, **kw)


# ─── 7.1 stored runs and pairing ─────────────────────────────────────────────


def test_a_stale_baseline_is_refused_naming_the_field(lab, capsys):
    write_arm(lab, "baselines/R-CHAT", SIZES, model_id="eu.anthropic.claude-haiku-5")
    code, _ = compare(lab, "e1-a1", challenger(lab))
    assert code == 1
    err = capsys.readouterr().err
    assert "R-CHAT" in err and "model_id" in err


@pytest.mark.parametrize("field", ["shared_prompt_sha256", "plan_schema_version"])
def test_a_different_prompt_or_plan_format_is_refused(lab, capsys, field):
    code, _ = compare(lab, "e1-a1", challenger(lab, **{field: "sha256:other"}))
    assert code == 1
    assert field in capsys.readouterr().err


def test_different_graph_versions_are_refused_naming_both(lab, capsys):
    code, _ = compare(lab, "e1-a1", challenger(lab, graph_version="sha256:new"))
    assert code == 1
    err = capsys.readouterr().err
    assert "sha256:new" in err and "sha256:7b948c10" in err


def test_a_run_with_an_unknown_graph_version_is_refused(lab, capsys):
    code, _ = compare(lab, "e1-a1", challenger(lab, graph_version="unknown"))
    assert code == 1
    assert "graph version wasn't recorded" in capsys.readouterr().err


def test_the_baseline_columns_come_from_the_stored_baselines(lab):
    _, report = compare(lab, "e1-a1", challenger(lab))
    assert list(report["table"]) == [
        "Challenger c1",
        "Champion R-SG",
        "R-SG",
        "R-WEB (blocked)",
        "R-CHAT",
    ]
    assert report["table"]["R-CHAT"] is None
    assert report["table"]["R-SG"]["unweighted"]["recall"]["pooled"] == pytest.approx(0.6, abs=0.01)


def test_a_later_challenger_is_judged_against_the_champion(lab):
    champion = write_arm(lab, "champions/1-e3-d1", SIZES, runs=2, shift={"recall": 0.1}, seed=5)
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}), champion)
    assert report["champion"] == "1-e3-d1"
    # Level with the champion, so no superiority, though it's well above R-SG.
    assert report["differences"]["recall"]["unweighted"]["pooled"]["mean"] == pytest.approx(
        0, abs=0.02
    )
    assert any(r.startswith("superiority on recall") for r in report["failed_rules"])
    assert "R-SG" in report["table"]


# ─── 7.2 margins and the lock ────────────────────────────────────────────────


def test_no_lock_gives_measures_but_no_verdict(lab):
    (lab / "margins.lock").unlink()
    code, report = compare(lab, "e1-a1", challenger(lab))
    assert code == 0
    assert report["verdict"] is None
    assert "must be locked first" in report["not_judged_because"][0]
    assert report["differences"]["recall"]["unweighted"]["pooled"] is not None


def test_a_changed_margins_file_is_refused_naming_it(lab):
    margins = json.loads((lab / "margins.json").read_text())
    margins["margins"]["precision"] = -0.1
    (lab / "margins.json").write_text(json.dumps(margins))
    _, report = compare(lab, "e1-a1", challenger(lab))
    assert report["verdict"] is None
    assert f"{lab / 'margins.json'} has changed since it was locked" in report["not_judged_because"]


def test_the_output_records_the_margins_hash(lab):
    lock = json.loads((lab / "margins.lock").read_text())
    _, report = compare(lab, "e1-a1", challenger(lab))
    assert report["margins_sha256"] == lock["sha256"]
    assert report["margins_sha256"].startswith("sha256:")


def test_locking_twice_is_refused(lab):
    from metrics.experiments import ExperimentError, lock_margins

    with pytest.raises(ExperimentError, match="already exists"):
        lock_margins(lab / "margins.json")


def test_a_margin_with_the_wrong_sign_is_refused(tmp_path):
    from metrics.experiments import ExperimentError, lock_margins

    (tmp_path / "margins.json").write_text(json.dumps({"margins": {"recall": 0.03}}))
    with pytest.raises(ExperimentError, match="recall should be negative"):
        lock_margins(tmp_path / "margins.json")


# ─── 7.3 the paired, pooled bootstrap ────────────────────────────────────────


def test_a_known_difference_is_recovered_within_the_interval(lab):
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}))
    pooled = report["differences"]["recall"]["unweighted"]["pooled"]
    assert pooled["low"] < 0.1 < pooled["high"]
    assert pooled["low"] > 0
    for event in EVENTS:
        s = report["differences"]["recall"]["unweighted"][event]
        assert s["mean"] == pytest.approx(0.1, abs=0.01)
        assert s["low"] > 0


def test_a_large_life_event_does_not_outweigh_a_small_one():
    from metrics.bootstrap import paired_bootstrap

    diffs = {"big": [(0.2, 1.0)] * 40, "small": [(0.0, 1.0)] * 10}
    result = paired_bootstrap(diffs, resamples=200)
    assert result["pooled"].mean == pytest.approx(0.1)  # not 0.16, the profile mean


def test_weighted_and_unweighted_differ_when_weights_do():
    from metrics.bootstrap import paired_bootstrap

    diffs = {"e": [(1.0, 3.0), (0.0, 1.0)]}
    assert paired_bootstrap(diffs, resamples=50)["e"].mean == pytest.approx(0.5)
    assert paired_bootstrap(diffs, weighted=True, resamples=50)["e"].mean == pytest.approx(0.75)
    assert paired_bootstrap({"e": [(1.0, None)]}, weighted=True, resamples=50) is None


def test_the_seed_is_fixed_and_recorded(lab):
    arm = challenger(lab, shift={"recall": 0.1})
    _, first = compare(lab, "e1-a1", arm)
    _, second = compare(lab, "e1-a1", arm)
    assert first["differences"] == second["differences"]
    assert first["bootstrap"] == {"resamples": 1000, "seed": 20261208}


def test_single_event_judges_one_life_event_with_no_pooling(lab):
    arm = challenger(lab, shift={"recall": 0.1})
    _, report = compare(lab, "e1-a1", arm, "R-SG", "--single-event", "having-a-baby")
    assert report["life_events"] == ["having-a-baby"]
    d = report["differences"]["recall"]["unweighted"]
    assert set(d) == {"having-a-baby", "pooled"}
    assert d["pooled"]["mean"] == d["having-a-baby"]["mean"]
    assert not any("no-harm" in r for r in report["failed_rules"])


def test_profiles_missing_from_one_run_are_left_out_and_counted(lab):
    arm = lab / "challengers/c1"
    for event, n in SIZES.items():
        write_run(lab, "challengers/c1", event, 1, values(event, n - 3, seed=3))
    _, report = compare(lab, "e1-a1", arm)
    assert report["left_out_profiles"]["recall"] == {"driving": 3, "having-a-baby": 3}
    assert report["differences"]["recall"]["unweighted"]["driving"]["n"] == 15


# ─── 7.4 noise floor and detectable effect ───────────────────────────────────


def test_one_champion_run_refuses_to_judge(lab):
    champion = write_arm(lab, "champions/1-x", SIZES, runs=1, seed=5)
    _, report = compare(lab, "e1-a1", challenger(lab), champion)
    assert report["verdict"] is None
    assert any("a second run is needed" in r for r in report["not_judged_because"])


def test_the_noise_floor_is_reported_pooled_and_per_life_event(lab):
    _, report = compare(lab, "e1-a1", challenger(lab))
    noise = report["noise"]["recall"]["unweighted"]
    assert set(noise) == {"pooled", *EVENTS}
    assert all(n["noise_floor"] > 0 and n["mde"] > 0 for n in noise.values())


def test_a_margin_below_its_detectable_effect_is_flagged(lab):
    # Noisy champion runs: the detectable effect is far above the 0.03 margin.
    write_arm(lab, "champions/noisy", SIZES, runs=2, noise=0.3, seed=9)
    _, report = compare(lab, "e1-a1", challenger(lab, noise=0.3), lab / "champions/noisy")
    text = (lab / "out.md").read_text()
    assert "Margins smaller than the smallest detectable effect" in text
    assert "precision" in text.split("smallest detectable effect, so")[1]
    assert report["noise"]["precision"]["unweighted"]["pooled"]["mde"] > 0.03


def test_the_noise_command_reports_an_a_a_table(lab, capsys):
    from metrics.compare import main

    code = main(
        [
            "noise",
            "R-SG",
            "--baselines",
            str(lab / "baselines"),
            "--margins",
            str(lab / "margins.json"),
            "--resamples",
            "500",
        ]
    )
    assert code == 0
    out = capsys.readouterr().out
    assert "# Noise floor: R-SG against itself" in out
    assert "| recall | pooled |" in out and "| recall | having-a-baby |" in out


# ─── 7.5 the adoption rules ──────────────────────────────────────────────────


def test_coverage_clear_improvement_passes(lab):
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}))
    assert report["failed_rules"] == []
    assert report["verdict"] == "pass"


def test_coverage_guardrail_not_shown_non_inferior_fails_naming_it(lab):
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1, "precision": -0.05}))
    assert report["verdict"] == "fail"
    assert any(r.startswith("non-inferiority on precision") for r in report["failed_rules"])
    assert any(r.startswith("drift on precision") for r in report["failed_rules"])


def test_coverage_one_life_event_harmed_fails_naming_it(lab):
    arm = lab / "challengers/c1"
    write_arm(lab, "challengers/c1", {"driving": 18}, shift={"recall": 0.3}, seed=3)
    write_arm(lab, "challengers/c1", {"having-a-baby": 38}, shift={"recall": -0.06}, seed=3)
    _, report = compare(lab, "e1-a1", arm)
    assert report["verdict"] == "fail"
    assert any(
        r.startswith("no-harm check on recall for having-a-baby") for r in report["failed_rules"]
    )
    assert not any("superiority" in r for r in report["failed_rules"])


def test_coverage_over_budget_fails_naming_the_budget(lab):
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}, tokens=20_000))
    assert report["verdict"] == "fail"
    assert report["failed_rules"] == [
        "budget: median tokens per plan are 2.00 times R-SG's, over the limit of 1.5"
    ]


def test_coverage_slow_responses_fail_the_budget(lab):
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}, seconds=900.0))
    assert report["failed_rules"] == ["budget: 95th-percentile response time is 900s, over 600s"]


def test_simplification_non_inferior_passes_with_items_removed(lab):
    _, report = compare(lab, "e3-d1", challenger(lab, items_removed=412))
    assert report["verdict"] == "pass", report["failed_rules"]
    assert report["items_removed"] == 412
    assert "Hand-maintained items removed: 412" in (lab / "out.md").read_text()


def test_simplification_uncertain_result_fails_saying_more_data_is_needed(lab):
    # Mean change about 0, but noisy enough that the interval reaches past −0.03.
    write_arm(lab, "challengers/noisy", SIZES, noise=0.4, seed=11)
    _, report = compare(lab, "e3-d1", lab / "challengers/noisy")
    assert report["verdict"] == "fail"
    f1 = [r for r in report["failed_rules"] if r.startswith("non-inferiority on f1")]
    assert f1 and "more data is needed" in f1[0]


def test_drift_against_r_sg_fails_even_when_the_champion_check_passes(lab):
    # The champion has already lost 0.05 precision against R-SG; the challenger matches it.
    champion = write_arm(
        lab, "champions/1-d1", SIZES, runs=2, shift={"recall": 0.0, "precision": -0.05}, seed=5
    )
    arm = challenger(lab, shift={"recall": 0.1, "precision": -0.05})
    _, report = compare(lab, "e1-a1", arm, champion)
    assert report["failed_rules"] == [
        r for r in report["failed_rules"] if r.startswith("drift on precision")
    ]
    assert report["verdict"] == "fail"


def test_right_for_this_person_on_one_life_event(lab):
    _, report = compare(lab, "e6-r1", challenger(lab, shift={"blocked_steps": -1}))
    # Every challenger profile is clipped to 0 blocked steps, as is R-SG, so no gain.
    assert report["life_events"] == ["having-a-baby"]
    assert any(r.startswith("superiority on blocked_steps") for r in report["failed_rules"])


def test_blocked_runs_decide_and_unblocked_are_reported(lab):
    arm = write_arm(lab, "challengers/c1", SIZES, shift={"recall": 0.1}, seed=3, blocked=True)
    write_arm(lab, "challengers/c1", SIZES, shift={"recall": 0.4}, seed=3)
    _, report = compare(lab, "e1-a1", arm)
    assert report["judged_on"]["c1"] == {"driving": "blocked", "having-a-baby": "blocked"}
    assert report["differences"]["recall"]["unweighted"]["pooled"]["mean"] == pytest.approx(
        0.1, abs=0.02
    )
    assert "Challenger c1 (blocked)" in report["table"]
    unblocked = report["table"]["Challenger c1 (unblocked)"]["unweighted"]["recall"]["pooled"]
    assert unblocked == pytest.approx(1.0, abs=0.01)


def test_r_chat_missing_leaves_an_empty_column_and_the_verdict_unchanged(lab):
    _, report = compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}))
    assert report["table"]["R-CHAT"] is None
    header = next(
        line for line in (lab / "out.md").read_text().splitlines() if line.startswith("| Scope")
    )
    assert header.endswith("| R-CHAT |")
    assert report["verdict"] == "pass"


# ─── 7.6 the table ───────────────────────────────────────────────────────────


def test_the_markdown_table_matches_its_snapshot(lab):
    """Delete the snapshot file to regenerate it after a deliberate change."""
    import re

    compare(lab, "e1-a1", challenger(lab, shift={"recall": 0.1}), resamples=300)
    text = (lab / "out.md").read_text().replace(str(lab), "<lab>")
    text = re.sub(r"sha256:[0-9a-f]{64}", "sha256:<hash>", text)
    if not SNAPSHOT.exists():
        SNAPSHOT.parent.mkdir(exist_ok=True)
        SNAPSHOT.write_text(text)
    assert text == SNAPSHOT.read_text()
