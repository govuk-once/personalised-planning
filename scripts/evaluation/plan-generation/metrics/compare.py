r"""Judge an experiment's challenger against the current champion.

``compare.py`` reads stored, scored runs (see ``metrics/experiments.py``); it does
no scoring of its own. For one experiment it pairs the challenger with the
champion profile by profile, bootstraps the differences within each life event,
pools the life events with equal weight, and applies the experiment's stack
rules with the locked margins. R-SG, R-WEB and R-CHAT are reported alongside;
R-SG also decides the budget and the drift check.

Usage:
    python -m metrics.compare store data/plans.json --results data/results.json \
        --quality data/quality.json --eval-set driving \
        --to data/experiments/baselines/driving/R-SG/run-1
    python -m metrics.compare lock
    python -m metrics.compare noise R-SG
    python -m metrics.compare compare e3-d1 \
        --challenger data/experiments/challengers/e3-d1 --champion R-SG
"""

from __future__ import annotations

import argparse
import json
import pathlib
import statistics
import sys

from metrics import bootstrap
from metrics.experiments import (
    EXPERIMENTS_DIR,
    MEASURES,
    Arm,
    ExperimentError,
    higher_is_better,
    load_arm_dir,
    load_baseline,
    load_experiment,
    load_margins,
    lock_margins,
    pairing_problem,
    store_run,
)

BASELINES = ("R-SG", "R-WEB", "R-CHAT")
SCOPES_POOLED = bootstrap.POOLED


# ─── Values per arm ──────────────────────────────────────────────────────────


def _mean(values):
    values = [v for v in values if v is not None]
    return statistics.fmean(values) if values else None


def arm_values(
    arm: Arm, events: list[str], blocked: bool | None = None
) -> dict[str, dict[str, dict[str, float | None]]]:
    """``{measure: {life event: {profile: value}}}``, averaged over the arm's runs.

    Uses the blocked runs where an arm has them, unless ``blocked`` says which.
    """
    out = {m: {} for m in MEASURES}
    for event in events:
        runs = arm.deciding_runs(event, blocked)
        pids = sorted({p for r in runs for p in r.profiles})
        for m in MEASURES:
            out[m][event] = {
                p: _mean(r.profiles.get(p, {}).get(m) for r in runs) for p in pids
            }
    return out


def run_values(arm: Arm, events: list[str], measure: str):
    """``{life event: [{profile: value} per run]}`` for the deciding runs."""
    return {
        e: [
            {p: v.get(measure) for p, v in r.profiles.items()}
            for r in arm.deciding_runs(e)
        ]
        for e in events
    }


def arm_weights(*arms: Arm | None) -> dict[str, dict[str, float]]:
    """Profile weights by life event, from the first arm that recorded them."""
    out: dict[str, dict[str, float]] = {}
    for arm in arms:
        for run in arm.runs if arm else []:
            if run.weights:
                out.setdefault(run.eval_set, run.weights)
    return out


def _scope_means(values: dict[str, dict[str, float | None]], weights, weighted):
    """Each life event's mean, and the pooled mean of those."""
    out = {}
    for event, by_pid in values.items():
        pairs = [(v, (weights.get(event) or {}).get(p)) for p, v in by_pid.items()]
        pairs = [(v, w) for v, w in pairs if v is not None]
        if not pairs or (weighted and any(w is None for _, w in pairs)):
            out[event] = None
        elif weighted:
            out[event] = sum(v * w for v, w in pairs) / sum(w for _, w in pairs)
        else:
            out[event] = statistics.fmean(v for v, _ in pairs)
    events = list(out.values())
    out[SCOPES_POOLED] = (
        statistics.fmean(events) if events and None not in events else None
    )
    return out


# ─── Rules ───────────────────────────────────────────────────────────────────


def _gain(measure: str, value: float) -> float:
    """A difference turned so that positive is always better."""
    return value if higher_is_better(measure) else -value


def _worst(measure: str, s: bootstrap.Summary) -> float:
    return min(_gain(measure, s.low), _gain(measure, s.high))


def _fmt(x, places=3) -> str:
    return "—" if x is None else f"{x:+.{places}f}"


def non_inferior(measure, s, margin) -> str | None:
    """Why ``measure`` fails non-inferiority, or None if it passes."""
    worst = _worst(measure, s)
    if worst >= -abs(margin):
        return None
    note = (
        "; the mean is within the margin, so more data is needed to settle it"
        if _gain(measure, s.mean) >= -abs(margin)
        else ""
    )
    worst_end = s.low if higher_is_better(measure) else s.high
    return (
        f"worst end of the 95% interval {_fmt(worst_end)} "
        f"is beyond the margin {margin:+g}{note}"
    )


def superior(measure, s, noise) -> str | None:
    """Why ``measure`` fails superiority, or None if it passes."""
    gain = _gain(measure, s.mean)
    if gain <= noise:
        return f"change {_fmt(s.mean)} is not beyond the noise floor {noise:.3f}"
    if _worst(measure, s) <= 0:
        return f"95% interval [{_fmt(s.low)}, {_fmt(s.high)}] doesn't exclude zero"
    return None


def no_harm(measure, s, margin) -> str | None:
    """Why a life event fails the no-harm check, or None if it passes."""
    if _gain(measure, s.mean) >= -abs(margin):
        return None
    return f"change {_fmt(s.mean)} is worse than the margin {margin:+g}"


def judge(spec, diffs, noise, drift, margins, budget) -> list[str]:
    """Every adoption rule the challenger fails; empty means it passes.

    Args:
        spec: The experiment, from the stacks file.
        diffs: ``{measure: {scope: Summary}}``, challenger minus champion.
        noise: ``{measure: {scope: {"noise_floor", "mde"}}}`` from the champion.
        drift: ``{measure: {scope: Summary}}``, challenger minus R-SG, or None.
        margins: ``{measure: margin}``.
        budget: Budget failures, already worked out.
    """
    failed = []
    primary, guardrails = spec["primary"], spec["guardrails"]
    events = spec["events"]
    simplification = spec["stack"] == "simplification"
    for m in primary:
        pooled = diffs[m][SCOPES_POOLED]
        if simplification:
            if why := non_inferior(m, pooled, margins[m]):
                failed.append(f"non-inferiority on {m}: {why}")
        elif why := superior(m, pooled, noise[m][SCOPES_POOLED]["noise_floor"]):
            failed.append(f"superiority on {m}: {why}")
        if len(events) > 1:
            for e in events:
                if why := no_harm(m, diffs[m][e], margins[m]):
                    failed.append(f"no-harm check on {m} for {e}: {why}")
    for m in guardrails:
        if why := non_inferior(m, diffs[m][SCOPES_POOLED], margins[m]):
            failed.append(f"non-inferiority on {m}: {why}")
    if drift is None:
        failed.append("drift: no R-SG baseline stored for these life events")
    else:
        for m in guardrails:
            if why := non_inferior(m, drift[m][SCOPES_POOLED], margins[m]):
                failed.append(f"drift on {m} against R-SG: {why}")
    return failed + budget


def _p95(values):
    ordered = sorted(values)
    return ordered[round(0.95 * (len(ordered) - 1))] if ordered else None


def budget_check(spec, challenger: Arm, rsg: Arm | None):
    """The budget figures and any budget failures, against R-SG."""

    def figures(arm):
        if arm is None:
            return None
        runs = [r for e in spec["events"] for r in arm.deciding_runs(e)]
        tokens = [t for r in runs for t in r.budget["tokens"]]
        times = [t for r in runs for t in r.budget["response_time_s"]]
        return {
            "median_tokens": statistics.median(tokens) if tokens else None,
            "p95_response_time_s": _p95(times),
        }

    report = {
        "challenger": figures(challenger),
        "R-SG": figures(rsg),
        "limits": spec["budget"],
    }
    limits = spec["budget"]
    if not limits:
        return report, []
    failed = []
    mine, base = report["challenger"], report["R-SG"]
    ratio = limits.get("max_tokens_ratio")
    if ratio is not None:
        if base is None or not base["median_tokens"]:
            failed.append("budget: R-SG has no token counts to measure against")
        elif mine["median_tokens"] is None:
            failed.append("budget: the challenger's runs have no token counts")
        else:
            report["tokens_ratio"] = mine["median_tokens"] / base["median_tokens"]
            if report["tokens_ratio"] > ratio:
                failed.append(
                    f"budget: median tokens per plan are {report['tokens_ratio']:.2f} "
                    f"times R-SG's, over the limit of {ratio}"
                )
    limit = limits.get("max_p95_response_time_s")
    if limit is not None:
        p95 = mine["p95_response_time_s"]
        if p95 is None:
            failed.append("budget: the challenger's runs have no response times")
        elif p95 > limit:
            failed.append(
                f"budget: 95th-percentile response time is {p95:.0f}s, over {limit}s"
            )
    return report, failed


# ─── The comparison ──────────────────────────────────────────────────────────


def resolve_arm(ref: str, baselines: pathlib.Path) -> Arm:
    """An arm from a directory, or a baseline by name (``R-SG``)."""
    path = pathlib.Path(ref)
    if path.is_dir():
        return load_arm_dir(path)
    if arm := load_baseline(baselines, ref):
        return arm
    raise ExperimentError(
        f"{ref}: not a directory, and no baseline {ref} in {baselines}"
    )


def _bootstraps(a_vals, b_vals, weights, measures, opts):
    out, left_out = {}, {}
    for m in measures:
        diffs, left = bootstrap.paired_differences(a_vals[m], b_vals[m], weights)
        left_out[m] = left
        out[m] = {
            w: bootstrap.paired_bootstrap(diffs, weighted=(w == "weighted"), **opts)
            for w in ("unweighted", "weighted")
        }
    return out, left_out


def run_comparison(args) -> dict:
    """Everything the report needs, as one JSON-ready dict."""
    spec = load_experiment(args.stacks, args.experiment)
    events = [args.single_event] if args.single_event else spec["life_events"]
    spec["events"] = events
    opts = {"resamples": args.resamples, "seed": args.seed}

    challenger = resolve_arm(args.challenger, args.baselines)
    champion = resolve_arm(args.champion, args.baselines)
    baselines = {name: load_baseline(args.baselines, name) for name in BASELINES}
    for arm in (challenger, champion):
        if missing := [e for e in events if not arm.deciding_runs(e)]:
            raise ExperimentError(f"{arm.name} has no runs for {', '.join(missing)}")
    if problem := pairing_problem(challenger, champion, graph=True):
        raise ExperimentError(f"can't compare with the champion: {problem}")
    for name, arm in baselines.items():
        if arm and (problem := pairing_problem(challenger, arm, graph=False)):
            raise ExperimentError(
                f"can't compare with stored baseline {name}: {problem}"
            )

    weights = arm_weights(challenger, champion)
    measures = list(MEASURES)
    a_vals, b_vals = arm_values(challenger, events), arm_values(champion, events)
    diffs, left_out = _bootstraps(a_vals, b_vals, weights, measures, opts)
    if any(
        diffs[m]["unweighted"] is None for m in (*spec["primary"], *spec["guardrails"])
    ):
        raise ExperimentError(
            "a primary measure or guardrail has no shared profiles with values "
            "in some life event"
        )

    noise = {
        m: {
            w: bootstrap.noise_floor(
                run_values(champion, events, m),
                weights,
                weighted=(w == "weighted"),
                **opts,
            )
            for w in ("unweighted", "weighted")
        }
        for m in measures
    }
    rsg = baselines["R-SG"]
    rsg_events = rsg and all(rsg.deciding_runs(e) for e in events)
    drift = None
    if rsg_events:
        drift, _ = _bootstraps(
            a_vals, arm_values(rsg, events), weights, spec["guardrails"], opts
        )

    budget, budget_failed = budget_check(spec, challenger, rsg if rsg_events else None)
    margins, margins_sha, lock_state = load_margins(args.margins)

    decide = spec["decide_on"]
    verdict, failed, reasons = None, [], []
    if lock_state == "changed":
        reasons.append(f"{args.margins} has changed since it was locked")
    elif lock_state == "unlocked":
        reasons.append(f"the margins must be locked first ({args.margins})")
    elif missing := [
        m for m in (*spec["primary"], *spec["guardrails"]) if m not in margins
    ]:
        reasons.append(f"{args.margins} has no margin for {', '.join(missing)}")
    if any(noise[m][decide] is None for m in spec["primary"]):
        reasons.append(
            f"the champion {champion.name} has only one run of a life event; "
            "a second run is needed to measure the noise floor"
        )
    if decide == "weighted" and any(
        diffs[m]["weighted"] is None for m in (*spec["primary"], *spec["guardrails"])
    ):
        reasons.append(
            "some profiles have no weight, so a weighted judgement can't be made"
        )
    if not reasons:
        failed = judge(
            spec,
            {m: diffs[m][decide] for m in measures},
            {m: noise[m][decide] for m in spec["primary"]},
            {m: drift[m][decide] for m in spec["guardrails"]} if drift else None,
            margins,
            budget_failed,
        )
        verdict = "fail" if failed else "pass"

    columns = table_columns(challenger, champion, baselines)
    return {
        "experiment": spec["name"],
        "stack": spec["stack"],
        "primary": spec["primary"],
        "guardrails": spec["guardrails"],
        "life_events": events,
        "decide_on": decide,
        "challenger": challenger.name,
        "champion": champion.name,
        "judged_on": {
            arm.name: {
                e: "blocked"
                if any(r.blocked for r in arm.deciding_runs(e))
                else "unblocked"
                for e in events
            }
            for arm in (challenger, champion)
        },
        "bootstrap": {"resamples": args.resamples, "seed": args.seed},
        "margins_file": str(args.margins),
        "margins_sha256": margins_sha,
        "margins_state": lock_state,
        "margins": margins,
        "verdict": verdict,
        "failed_rules": failed,
        "not_judged_because": reasons,
        "items_removed": challenger.runs[0].meta.get("items_removed"),
        "left_out_profiles": {m: left_out[m] for m in measures},
        "differences": {m: {w: _dump(diffs[m][w]) for w in diffs[m]} for m in measures},
        "noise": noise,
        "drift_against_r_sg": (
            {m: {w: _dump(drift[m][w]) for w in drift[m]} for m in drift}
            if drift
            else None
        ),
        "budget": budget,
        "table": {
            col: {
                w: {
                    m: _scope_means(vals[m], weights, w == "weighted") for m in measures
                }
                for w in ("unweighted", "weighted")
            }
            if vals
            else None
            for col, vals in (
                (c, arm_values(a, events, k) if a else None) for c, a, k in columns
            )
        },
    }


def _dump(result):
    return {k: v.as_dict() for k, v in result.items()} if result else None


def table_columns(challenger, champion, baselines):
    """(column, arm, blocked) for the table, blocked and unblocked split out."""
    arms = [
        (f"Challenger {challenger.name}", challenger),
        (f"Champion {champion.name}", champion),
        *((name, arm) for name, arm in baselines.items()),
    ]
    columns = []
    for title, arm in arms:
        kinds = arm.kinds() if arm else []
        if len(kinds) > 1:
            columns += [
                (f"{title} (blocked)", arm, True),
                (f"{title} (unblocked)", arm, False),
            ]
        else:
            suffix = " (blocked)" if kinds == [True] else ""
            columns.append((title + suffix, arm, kinds[0] if kinds else None))
    return columns


# ─── Output ──────────────────────────────────────────────────────────────────


def _cell(x, places=3):
    return "—" if x is None else f"{x:.{places}f}"


def _role(report, m):
    if m in report["primary"]:
        return "primary"
    return "guardrail" if m in report["guardrails"] else "reported"


def render_markdown(report: dict) -> str:
    """The results table and judgement, as Markdown."""
    scopes = (
        [SCOPES_POOLED, *report["life_events"]]
        if len(report["life_events"]) > 1
        else report["life_events"]
    )
    lines = [
        f"# {report['experiment']}: {report['challenger']} against {report['champion']}",
        "",
        f"Stack: {report['stack']}. Primary: {', '.join(report['primary'])}. "
        f"Guardrails: {', '.join(report['guardrails']) or 'none'}. "
        f"Judged {report['decide_on']}, on "
        + "; ".join(
            f"{arm}: " + ", ".join(f"{e} {k}" for e, k in by.items())
            for arm, by in report["judged_on"].items()
        )
        + ".",
        "",
        f"Margins: `{report['margins_file']}` ({report['margins_state']}, "
        f"{report['margins_sha256'] or 'no hash'}). Bootstrap: "
        f"{report['bootstrap']['resamples']} resamples, seed {report['bootstrap']['seed']}.",
        "",
        "## Values",
        "",
        "Each cell is the unweighted mean, then the weighted mean in brackets.",
        "",
    ]
    columns = list(report["table"])
    lines.append("| Scope | Measure | " + " | ".join(columns) + " |")
    lines.append("|---|---|" + "---|" * len(columns))
    for scope in scopes:
        for m in MEASURES:
            cells = []
            for col in columns:
                t = report["table"][col]
                if t is None:
                    cells.append("")
                    continue
                u, w = t["unweighted"][m][scope], t["weighted"][m][scope]
                cells.append(f"{_cell(u)} ({_cell(w)})" if u is not None else "—")
            lines.append(f"| {scope} | {m} | " + " | ".join(cells) + " |")

    lines += [
        "",
        "## Challenger minus champion",
        "",
        "Each change is the mean, with its 95% interval; positive means a higher value.",
        "",
        "| Measure | Role | Scope | Change (unweighted) | Change (weighted) | Margin | Noise floor | Detectable effect | Profiles left out |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    margins = report["margins"] or {}
    decide = report["decide_on"]
    for m in MEASURES:
        for scope in scopes:
            d = report["differences"][m]
            cells = []
            for w in ("unweighted", "weighted"):
                s = (d[w] or {}).get(scope)
                cells.append(
                    f"{_fmt(s['mean'])} [{_fmt(s['low'])}, {_fmt(s['high'])}]"
                    if s
                    else "—"
                )
            n = (report["noise"][m][decide] or {}).get(scope)
            margin = margins.get(m)
            flag = (
                " ⚠ below detectable effect"
                if n and margin is not None and abs(margin) < n["mde"]
                else ""
            )
            left = (
                sum(report["left_out_profiles"][m].values())
                if scope == SCOPES_POOLED
                else report["left_out_profiles"][m].get(scope, 0)
            )
            lines.append(
                f"| {m} | {_role(report, m)} | {scope} | {cells[0]} | {cells[1]} | "
                f"{'—' if margin is None else f'{margin:+g}'}{flag} | "
                f"{_cell(n and n['noise_floor'])} | {_cell(n and n['mde'])} | {left} |"
            )

    b = report["budget"]
    lines += ["", "## Budget (against R-SG)", ""]
    for who in ("challenger", "R-SG"):
        f = b.get(who)
        lines.append(
            f"- {who}: median tokens per plan {_cell(f and f['median_tokens'], 0)}, "
            f"95th-percentile response time {_cell(f and f['p95_response_time_s'], 1)}s"
        )
    lines.append(f"- limits: {b['limits'] or 'none (reported only)'}")
    if report["items_removed"] is not None:
        lines += ["", f"Hand-maintained items removed: {report['items_removed']}"]

    lines += ["", "## Result", ""]
    if report["verdict"] is None:
        lines.append("**Not judged:** " + "; ".join(report["not_judged_because"]))
    elif report["verdict"] == "pass":
        lines.append("**Pass.**")
    else:
        lines.append("**Fail.** Rules failed:")
        lines += [f"- {rule}" for rule in report["failed_rules"]]
    flagged = [
        m
        for m in (*report["primary"], *report["guardrails"])
        if (n := (report["noise"][m][decide] or {}).get(SCOPES_POOLED))
        and m in margins
        and abs(margins[m]) < n["mde"]
    ]
    if flagged:
        lines += [
            "",
            "Margins smaller than the smallest detectable effect, so these can't pass "
            f"non-inferiority at this sample size: {', '.join(flagged)}",
        ]
    return "\n".join(lines) + "\n"


def render_noise(arm: Arm, events, weights, margins, opts) -> tuple[str, dict]:
    """The A/A noise floor and detectable-effect table for one arm."""
    data = {
        m: {
            w: bootstrap.noise_floor(
                run_values(arm, events, m), weights, weighted=(w == "weighted"), **opts
            )
            for w in ("unweighted", "weighted")
        }
        for m in MEASURES
    }
    scopes = [SCOPES_POOLED, *events] if len(events) > 1 else events
    lines = [
        f"# Noise floor: {arm.name} against itself",
        "",
        f"{opts['resamples']} resamples, seed {opts['seed']}. Each cell is the noise "
        "floor, then the smallest detectable effect (80% power, 95% level).",
        "",
        "| Measure | Scope | Unweighted | Weighted | Margin |",
        "|---|---|---|---|---|",
    ]
    for m in MEASURES:
        for scope in scopes:
            cells = []
            for w in ("unweighted", "weighted"):
                n = (data[m][w] or {}).get(scope)
                cells.append(
                    f"{_cell(n['noise_floor'])} / {_cell(n['mde'])}" if n else "—"
                )
            margin = (margins or {}).get(m)
            n = (data[m]["unweighted"] or {}).get(scope)
            flag = (
                " ⚠ below detectable effect"
                if n and margin is not None and abs(margin) < n["mde"]
                else ""
            )
            lines.append(
                f"| {m} | {scope} | {cells[0]} | {cells[1]} | "
                f"{'—' if margin is None else f'{margin:+g}'}{flag} |"
            )
    return "\n".join(lines) + "\n", data


# ─── CLI ─────────────────────────────────────────────────────────────────────


def _cmd_compare(args) -> int:
    report = run_comparison(args)
    text = render_markdown(report)
    out = (
        pathlib.Path(args.out)
        if args.out
        else pathlib.Path(args.challenger) / f"compare-{args.experiment}"
    )
    if not out.parent.is_dir() and not args.out:
        out = pathlib.Path(f"compare-{args.experiment}")
    out.with_suffix(".md").write_text(text)
    out.with_suffix(".json").write_text(json.dumps(report, indent=2))
    print(text)
    print(
        f"wrote {out.with_suffix('.md')} and {out.with_suffix('.json')}",
        file=sys.stderr,
    )
    return 0


def _cmd_noise(args) -> int:
    arm = resolve_arm(args.arm, args.baselines)
    events = args.life_events or arm.eval_sets()
    if missing := [e for e in events if len(arm.deciding_runs(e)) < 2]:
        print(
            f"warning: {arm.name} has fewer than two runs for {', '.join(missing)}; "
            "no noise floor there",
            file=sys.stderr,
        )
    margins = None
    if args.margins.is_file():
        margins = json.loads(args.margins.read_text()).get("margins")
    text, data = render_noise(
        arm,
        events,
        arm_weights(arm),
        margins,
        {"resamples": args.resamples, "seed": args.seed},
    )
    print(text)
    if args.out:
        out = pathlib.Path(args.out)
        out.with_suffix(".md").write_text(text)
        out.with_suffix(".json").write_text(
            json.dumps({"arm": arm.name, "noise": data}, indent=2)
        )
    return 0


def _cmd_store(args) -> int:
    meta = store_run(
        pathlib.Path(args.plans),
        pathlib.Path(args.results),
        pathlib.Path(args.quality),
        pathlib.Path(args.to),
        args.eval_set,
        args.items_removed,
    )
    print(
        f"stored {meta['label']} {args.eval_set} run {meta['run']} in {args.to}",
        file=sys.stderr,
    )
    return 0


def _cmd_lock(args) -> int:
    digest = lock_margins(args.margins, force=args.force)
    print(f"locked {args.margins}: {digest}", file=sys.stderr)
    return 0


def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="python -m metrics.compare",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = ap.add_subparsers(dest="command", required=True)

    def common(p):
        p.add_argument(
            "--baselines", type=pathlib.Path, default=EXPERIMENTS_DIR / "baselines"
        )
        p.add_argument(
            "--margins", type=pathlib.Path, default=EXPERIMENTS_DIR / "margins.json"
        )
        p.add_argument("--resamples", type=int, default=bootstrap.RESAMPLES)
        p.add_argument("--seed", type=int, default=bootstrap.SEED)

    c = sub.add_parser("compare", help="judge a challenger against the champion")
    c.add_argument("experiment", help="experiment id in the stacks file, e.g. e3-d1")
    c.add_argument("--challenger", required=True, help="the challenger's arm directory")
    c.add_argument(
        "--champion",
        required=True,
        help="the champion's arm directory, or a baseline name (R-SG)",
    )
    c.add_argument(
        "--stacks", type=pathlib.Path, default=EXPERIMENTS_DIR / "stacks.json"
    )
    c.add_argument(
        "--single-event",
        metavar="EVAL_SET",
        help="judge on this life event alone, with no pooling",
    )
    c.add_argument(
        "-o",
        "--out",
        help="output path without extension (default: <challenger>/compare-<experiment>)",
    )
    common(c)
    c.set_defaults(func=_cmd_compare)

    n = sub.add_parser(
        "noise",
        help="noise floor and detectable effect from an arm's repeated runs (A/A)",
    )
    n.add_argument("arm", help="an arm directory, or a baseline name (R-SG)")
    n.add_argument("--life-events", nargs="+", metavar="EVAL_SET")
    n.add_argument(
        "-o", "--out", help="also write the table here (path without extension)"
    )
    common(n)
    n.set_defaults(func=_cmd_noise)

    s = sub.add_parser("store", help="store a scored, labelled plans file as a run")
    s.add_argument("plans")
    s.add_argument("--results", required=True, help="metrics.harness score results")
    s.add_argument("--quality", required=True, help="run_app.py --from-plans results")
    s.add_argument("--eval-set", required=True, help="e.g. driving or having-a-baby")
    s.add_argument(
        "--to", required=True, help="the run directory, ending run-N or run-N-blocked"
    )
    s.add_argument(
        "--items-removed",
        type=int,
        help="hand-maintained items the arm removes (Simplification)",
    )
    s.set_defaults(func=_cmd_store)

    lk = sub.add_parser("lock", help="lock the margins file")
    lk.add_argument(
        "--margins", type=pathlib.Path, default=EXPERIMENTS_DIR / "margins.json"
    )
    lk.add_argument(
        "--force", action="store_true", help="re-lock an already locked file"
    )
    lk.set_defaults(func=_cmd_lock)
    return ap


def main(argv=None) -> int:
    """Entry point."""
    args = _parser().parse_args(argv)
    try:
        return args.func(args)
    except ExperimentError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
