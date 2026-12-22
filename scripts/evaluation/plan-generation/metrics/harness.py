r"""Standalone metrics harness: consistency and relevance, in two steps.

    python -m metrics.harness generate profiles.json -G 3 -o plans.json
    python -m metrics.harness score plans.json -N 2 --results-out results.json

``generate`` calls the hosted planner agent G times per profile and saves the
plans, so the slow part runs once. ``score`` judges a plans file N times per
metric and can be rerun as often as you like. Run both from
scripts/evaluation/plan-generation/ (the parent of this package); see README
Part 4 for the flags, retries, and the plans file and coverage formats.
"""

import argparse
import datetime
import json
import os
import pathlib
import sys
import warnings

from metrics.retry import FatalJudgeError

_VALID_METRICS = frozenset({"consistency", "relevance"})

_PLANS_KIND = "plan-generations"
_PLANS_VERSION = 1


def _load(path: str):
    """Load and parse a JSON file, exiting with an error message on failure."""
    p = pathlib.Path(path).resolve()
    if not p.is_file():
        sys.exit(f"error: not a file: {path}")
    return json.loads(p.read_text())


def _output_path(path: str) -> pathlib.Path:
    """Resolve an output path, exiting if its directory does not exist."""
    out = pathlib.Path(path).resolve()
    if not out.parent.is_dir():
        sys.exit(f"error: output directory does not exist: {out.parent}")
    return out


def _write_json_atomic(path: pathlib.Path, data: dict) -> None:
    """Write JSON so a crash mid-write never leaves a truncated file."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2))
    os.replace(tmp, path)


def tool_results_dir(plans_path: pathlib.Path) -> pathlib.Path:
    """The folder next to a plans file that holds its generations' tool results."""
    return plans_path.with_name(plans_path.stem + ".tool-results")


def _plan_entry(plans_path: pathlib.Path, gen: dict) -> dict:
    """The plans-file entry for a generation from `generate_one`.

    Its tool results are written to `<plans stem>.tool-results/<session_id>.json`
    first (atomically), and the entry records that path relative to the plans
    file, so the two can be moved together. A generation without tool results
    keeps its `no_tool_results` mark and gets no file.
    """
    entry = {k: v for k, v in gen.items() if k not in ("tool_results", "run_stats")}
    if gen.get("no_tool_results"):
        return {**entry, "tool_results_file": None}

    results = gen.get("tool_results") or []
    folder = tool_results_dir(plans_path)
    folder.mkdir(exist_ok=True)
    name = f"{gen['session_id']}.json"
    _write_json_atomic(
        folder / name,
        {
            "session_id": gen["session_id"],
            "tool_results": results,
            "run_stats": gen.get("run_stats"),
        },
    )
    return {
        **entry,
        "run_stats": gen.get("run_stats"),
        "tool_results_file": f"{folder.name}/{name}",
        "tool_call_count": len(results),
        "tool_result_chars": sum(r.get("result_chars") or 0 for r in results),
    }


def _without_tool_results(plans: dict[str, list]) -> int:
    """Generations whose planner returned no tool results."""
    return sum(bool(g.get("no_tool_results")) for gens in plans.values() for g in gens)


def _profile_weights(data) -> dict[str, float]:
    """Profile id mapped to `weight`, for the profiles in a profiles file that have one."""
    profiles = data.get("profiles", []) if isinstance(data, dict) else data
    return {p["id"]: p["weight"] for p in profiles if "id" in p and "weight" in p}


def _short_profiles(plans: dict[str, list], g: int) -> list[str]:
    """Profiles that got at least one plan but fewer than G."""
    return [pid for pid, gens in plans.items() if len(gens) < g]


def _consistency_counts(repeats: list[dict]) -> tuple[int, int]:
    """Pairs and fact checks across a profile's repeats: (judgements, unjudged)."""
    items = [x for r in repeats for x in (*r["pairs"], *r["fact_checks"])]
    return len(items), sum(x["status"] != "judged" for x in items)


def _relevance_counts(repeats: list[list[list[dict]]]) -> tuple[int, int]:
    """Tasks across a profile's repeats and plans: (judgements, unjudged)."""
    tasks = [t for repeat in repeats for plan_tasks in repeat for t in plan_tasks]
    return len(tasks), sum(t["verdict"] == "unjudged" for t in tasks)


_ARMS_FILE = "data/experiments/arms.json"
# How long to wait for a plan. AgentCore lets a synchronous call run 15 minutes; R-WEB
# on a heavy having-a-baby profile takes about 5, past the 300 seconds run_app.py waits.
_TIMEOUT_S = 900
# Every arm in the arms file must give these. `web_cache_run_id` is for web arms only.
_ARM_FIELDS = (
    "runtime_arn",
    "variant",
    "blocked",
    "prompt_path",
    "image_digest",
    "model_id",
    "graph_version",
)


def _load_arm(label: str, arms_file: str) -> tuple[str, dict]:
    """The runtime ARN for an arm, and the settings recorded as `config.arm`.

    The arms file (`{arm: {runtime_arn, variant, blocked, prompt_path,
    image_digest, model_id, graph_version, web_cache_run_id?}}`) is written by
    hand after an arm is deployed. The ARN isn't copied into `config.arm`: the
    config already has it, and `score` keeps it out of results.
    """
    path = pathlib.Path(arms_file)
    if not path.is_file():
        sys.exit(f"error: --arm: no arms file at {arms_file} (see README Part 4)")
    try:
        arms = json.loads(path.read_text())
    except ValueError as exc:
        sys.exit(f"error: --arm: {arms_file} is not valid JSON: {exc}")
    if not isinstance(arms, dict) or label not in arms:
        known = ", ".join(sorted(arms)) if isinstance(arms, dict) else "none"
        sys.exit(f"error: --arm: no arm {label!r} in {arms_file} (arms: {known})")
    arm = arms[label]
    if missing := [f for f in _ARM_FIELDS if f not in arm]:
        sys.exit(f"error: --arm: {label} in {arms_file} has no {', '.join(missing)}")
    settings = {k: arm[k] for k in _ARM_FIELDS if k != "runtime_arn"}
    settings["web_cache_run_id"] = arm.get("web_cache_run_id")
    return arm["runtime_arn"], {"label": label, **settings}


def _arm_difference(recorded: dict | None, requested: dict | None) -> str | None:
    """Why a plans file's arm doesn't match the requested one, or None if it does."""
    if recorded == requested:
        return None
    old = (recorded or {}).get("label") or "no arm"
    new = (requested or {}).get("label") or "no arm"
    if old != new:
        return f"was made with {old}, not {new}"
    fields = sorted(
        k for k in {**recorded, **requested} if recorded.get(k) != requested.get(k)
    )
    return f"has different settings for {old}: {', '.join(fields)}"


def _resume_from(out_path: pathlib.Path, args: argparse.Namespace) -> dict | None:
    """The plans file to continue, or None to start a new one.

    Continuing keeps the file's `generated_at`, so results already scored
    against it still pair with it, and records each resume in `config`. A file
    made with a different G, profiles file or arm is refused rather than mixed.
    """
    if not out_path.is_file():
        if args.resume:
            print(f"{out_path.name} does not exist yet; starting it", file=sys.stderr)
        return None
    if not args.resume:
        print(
            f"warning: overwriting {out_path.name} (use --resume to continue it instead)",
            file=sys.stderr,
        )
        return None
    doc = json.loads(out_path.read_text())
    if not isinstance(doc, dict) or doc.get("kind") != _PLANS_KIND:
        sys.exit(f"error: --resume: {out_path} is not a plans file")
    config = doc.get("config") or {}
    profiles_file = str(pathlib.Path(args.profiles).resolve())
    if config.get("G") != args.G:
        sys.exit(
            f"error: --resume: {out_path.name} has G={config.get('G')}, not {args.G}"
        )
    if config.get("profiles_file") != profiles_file:
        sys.exit(
            f"error: --resume: {out_path.name} was made from {config.get('profiles_file')}, "
            f"not {profiles_file}"
        )
    if difference := _arm_difference(config.get("arm"), args.arm_config):
        sys.exit(f"error: --resume: {out_path.name} {difference}")
    if config.get("agent_runtime_arn") != args.agent_runtime_arn:
        print(
            "warning: --resume: the agent runtime differs from the one that started this file",
            file=sys.stderr,
        )
    # Files from before --timeout waited 300s. A different wait keeps different runs.
    started_with = config.get("timeout_s", 300)
    if started_with != args.timeout:
        print(
            f"warning: --resume: this file was started with --timeout {started_with}, "
            f"not {args.timeout}; its plans were made under different waits",
            file=sys.stderr,
        )
    return doc


def _cmd_generate(args: argparse.Namespace) -> int:
    """Generate G plans per profile from the hosted agent and save a plans file."""
    if args.max_attempts < 1:
        sys.exit("error: --max-attempts must be at least 1")
    if args.timeout < 1:
        sys.exit("error: --timeout must be at least 1")
    if args.G < 1:
        sys.exit("error: -G must be at least 1")
    if args.min_weight < 0:
        sys.exit("error: --min-weight must not be negative")

    profiles_data = _load(args.profiles)
    all_profiles = (
        profiles_data.get("profiles", [])
        if isinstance(profiles_data, dict)
        else profiles_data
    )
    total_weight = sum(p.get("weight", 0) for p in all_profiles)
    if args.profile:
        known = {p.get("id") for p in all_profiles}
        if unknown := [pid for pid in args.profile if pid not in known]:
            sys.exit(f"error: not in {args.profiles}: {', '.join(unknown)}")
        all_profiles = [p for p in all_profiles if p.get("id") in args.profile]

    # Profiles weighted by weights.py whose weight is too small to move a
    # weighted aggregate are not worth the agent calls.
    below = {
        p.get("id"): p["weight"]
        for p in all_profiles
        if "weight" in p and p["weight"] < args.min_weight
    }
    if below:
        share = sum(below.values()) / total_weight if total_weight else 0
        print(
            f"skipping {len(below)} profile(s) below weight {args.min_weight} "
            f"({share:.1%} of total weight): {', '.join(below)}",
            file=sys.stderr,
        )
        all_profiles = [p for p in all_profiles if p.get("id") not in below]
    if not all_profiles:
        sys.exit("error: no matching profiles found")

    from metrics.agent_calls import generate_one
    from run_app import make_agent_client, profile_context, profile_situation

    # Check every situation before the first slow agent call.
    try:
        situations = [profile_situation(p) for p in all_profiles]
    except ValueError as exc:
        sys.exit(f"error: {exc}")

    args.arm_config = None
    if args.arm:
        arm_arn, args.arm_config = _load_arm(args.arm, args.arms_file)
        if args.agent_runtime_arn and args.agent_runtime_arn != arm_arn:
            sys.exit(
                f"error: --agent-runtime-arn differs from the runtime for arm {args.arm} "
                f"in {args.arms_file}; pass one or the other"
            )
        args.agent_runtime_arn = arm_arn
    args.agent_runtime_arn = args.agent_runtime_arn or os.environ.get(
        "AGENT_RUNTIME_ARN"
    )
    if not args.agent_runtime_arn:
        sys.exit(
            "error: AGENT_RUNTIME_ARN is not set (or pass --agent-runtime-arn or --arm)"
        )
    try:
        client = make_agent_client(args.agent_runtime_arn, timeout=args.timeout)
    except ValueError as exc:
        sys.exit(f"error: {exc}")

    out_path = _output_path(args.plans_out)
    profile_ids = [p.get("id", f"profile_{i}") for i, p in enumerate(all_profiles, 1)]
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    doc = _resume_from(out_path, args)
    if doc is None:
        doc = {
            "kind": _PLANS_KIND,
            "version": _PLANS_VERSION,
            "generated_at": now,
            "config": {
                "G": args.G,
                "agent_runtime_arn": args.agent_runtime_arn,
                "max_attempts": args.max_attempts,
                "timeout_s": args.timeout,
                "min_weight": args.min_weight,
                "profiles_file": str(pathlib.Path(args.profiles).resolve()),
                "profile": args.profile,
                **({"arm": args.arm_config} if args.arm_config else {}),
            },
            "below_min_weight": {},
            "profile_ids": [],
            "plans": {},
            "failures": {},
        }
    else:
        doc["config"].setdefault("resumed_at", []).append(now)
        doc["config"]["min_weight"] = args.min_weight
    plans: dict[str, list[dict]] = doc["plans"]
    failures: dict[str, str] = doc["failures"]
    doc["below_min_weight"] = {
        **{k: v for k, v in doc["below_min_weight"].items() if k not in profile_ids},
        **below,
    }
    doc["profile_ids"] += [pid for pid in profile_ids if pid not in doc["profile_ids"]]

    # On resume, profiles that already have G plans are kept as they are; one
    # with fewer is topped up, and one that failed is tried again.
    todo = [
        (pid, profile, situation)
        for pid, profile, situation in zip(
            profile_ids, all_profiles, situations, strict=True
        )
        if len(plans.get(pid, [])) < args.G
    ]
    if len(todo) < len(profile_ids):
        print(
            f"resuming {out_path.name}: {len(profile_ids) - len(todo)} profile(s) already "
            f"have {args.G} plans, {len(todo)} to do",
            file=sys.stderr,
        )

    runtime = (args.arm_config or {}).get("label") or args.agent_runtime_arn.rsplit(
        "/", 1
    )[-1]
    warned_no_tool_results = False
    total = len(todo)
    for i, (pid, profile, situation) in enumerate(todo, 1):
        print(f"[{i}/{total}] {pid}", file=sys.stderr)
        ctx = profile_context(profile)
        gens = list(plans.get(pid, []))
        last_error = None
        for g in range(len(gens), args.G):
            gen, error = generate_one(
                client, args.agent_runtime_arn, situation, ctx, args.max_attempts
            )
            if gen:
                if gen.get("no_tool_results") and not warned_no_tool_results:
                    warned_no_tool_results = True
                    print(
                        f"warning: {runtime} returned no tool results (deployed before "
                        "they were added?); plans are saved without them",
                        file=sys.stderr,
                    )
                gens.append(_plan_entry(out_path, gen))
            else:
                last_error = error
                print(f"  gen {g + 1} failed: {error}", file=sys.stderr)

        if gens:
            plans[pid] = gens
            failures.pop(pid, None)
        else:
            failures[pid] = last_error
            print(f"  {pid}: all generations failed, skipping", file=sys.stderr)

        # Save after every profile so an interrupted run keeps the work done so far.
        # Tool-result files are written before their entries, so every entry saved
        # has its file.
        doc["config"]["generations_without_tool_results"] = _without_tool_results(plans)
        _write_json_atomic(out_path, doc)

    if not todo:
        doc["config"]["generations_without_tool_results"] = _without_tool_results(plans)
        _write_json_atomic(out_path, doc)
    print(f"wrote plans to {args.plans_out}", file=sys.stderr)

    wanted = set(profile_ids)
    short = [pid for pid in _short_profiles(plans, args.G) if pid in wanted]
    failed = {pid: e for pid, e in failures.items() if pid in wanted}
    done = sum(1 for pid in profile_ids if pid in plans)
    print(f"plans for {done}/{len(profile_ids)} profiles", file=sys.stderr)
    if missing := doc["config"]["generations_without_tool_results"]:
        print(f"  {missing} generation(s) have no tool results", file=sys.stderr)
    for pid, error in failed.items():
        print(f"  skipped {pid}: {error}", file=sys.stderr)
    for pid in short:
        print(f"  short {pid}: {len(plans[pid])}/{args.G} plans", file=sys.stderr)
    if failed or short:
        print("  run the same command with --resume to retry these", file=sys.stderr)

    return 1 if failed or short else 0


def _load_checkpoint(
    path: pathlib.Path, signature: dict, resume: bool
) -> tuple[dict, dict]:
    """Judgements saved by an earlier `score` run, as (consistency, relevance).

    The checkpoint holds every profile judged so far, so a run cut short (by
    expiring credentials, say) can carry on with --resume. Its settings must
    match this run's: judgements made with another N, judge or plans file are
    refused rather than mixed. Without --resume, an old checkpoint is discarded.
    """
    if not path.is_file():
        if resume:
            print(
                f"no partial results at {path.name}; starting from the first profile",
                file=sys.stderr,
            )
        return {}, {}
    if not resume:
        print(
            f"warning: discarding partial results in {path.name} "
            "(use --resume to continue them instead)",
            file=sys.stderr,
        )
        path.unlink()
        return {}, {}
    data = json.loads(path.read_text())
    saved = data.get("signature") or {}
    if diff := sorted(k for k in signature if saved.get(k) != signature[k]):
        sys.exit(
            f"error: --resume: {path.name} was scored with different settings "
            f"({', '.join(f'{k}: {saved.get(k)} vs {signature[k]}' for k in diff)})"
        )
    return data.get("consistency") or {}, data.get("relevance") or {}


def _cmd_score(args: argparse.Namespace) -> int:
    """Judge a saved plans file N times per metric and write results.json."""
    if args.N < 1:
        sys.exit("error: -N must be at least 1")
    doc = _load(args.plans)
    if (
        not isinstance(doc, dict)
        or doc.get("kind") != _PLANS_KIND
        or doc.get("version") != _PLANS_VERSION
    ):
        sys.exit(
            f"error: {args.plans} is not a plans file "
            f"(expected kind={_PLANS_KIND!r}, version={_PLANS_VERSION}); "
            "create one with `python -m metrics.harness generate`"
        )

    gen_config = doc.get("config") or {}
    g = gen_config.get("G")
    if not isinstance(g, int) or g < 1:
        sys.exit("error: plans file has no valid G in its config")

    profile_ids = list(doc.get("profile_ids") or [])
    plans = doc.get("plans") or {}
    failures = doc.get("failures") or {}
    below_min_weight = doc.get("below_min_weight") or {}
    if args.profile:
        if unknown := [
            pid
            for pid in args.profile
            if pid not in profile_ids and pid not in below_min_weight
        ]:
            sys.exit(f"error: not in {args.plans}: {', '.join(unknown)}")
        profile_ids = [pid for pid in profile_ids if pid in args.profile]
        plans = {k: v for k, v in plans.items() if k in profile_ids}
        failures = {k: v for k, v in failures.items() if k in profile_ids}
        below_min_weight = {
            k: v for k, v in below_min_weight.items() if k in args.profile
        }
    if not plans:
        sys.exit("error: no plans to score in this file")

    # Without --weights, use the weights in the profiles file `generate` read.
    weights, weights_path = None, args.weights
    if args.weights:
        weights = _profile_weights(_load(args.weights))
        if absent := [pid for pid in profile_ids if pid not in weights]:
            sys.exit(
                f"error: {args.weights} has no weight for: {', '.join(absent)}; "
                "create it with weights.py"
            )
    elif saved := gen_config.get("profiles_file"):
        try:
            found = _profile_weights(json.loads(pathlib.Path(saved).read_text()))
        except (OSError, ValueError):
            found = {}
            print(
                f"note: cannot read {saved}; scoring unweighted "
                "(pass --weights to weight)",
                file=sys.stderr,
            )
        if absent := [pid for pid in profile_ids if pid not in found]:
            if found:
                print(
                    f"warning: {saved} has no weight for: {', '.join(absent)}; "
                    "scoring unweighted",
                    file=sys.stderr,
                )
        elif found:
            weights, weights_path = found, saved
            print(f"weighting by {saved}", file=sys.stderr)

    # Each profile has one situation, saved with every generation.
    situations = {}
    for pid, gens in plans.items():
        found = {gen.get("situation") for gen in gens}
        if len(found) != 1 or not next(iter(found)):
            sys.exit(f"error: {pid} has a missing or inconsistent situation")
        situations[pid] = found.pop()

    if "consistency" in args.metrics and g < 2:
        warnings.warn(
            f"G={g}: consistency requires G>=2; "
            "consistency scores will be null for all profiles.",
            stacklevel=1,
        )

    from metrics.bedrock_judge import MAX_TOKENS as JUDGE_MAX_TOKENS
    from metrics.bedrock_judge import BedrockJudge
    from metrics.relevance import DEFAULT_RELEVANCE_REGION

    judge_model_id = args.judge_model or os.environ.get("EVAL_ANTHROPIC_MODEL")
    if not judge_model_id:
        sys.exit("error: EVAL_ANTHROPIC_MODEL is not set (required for LLM judging)")
    judge_region = args.judge_region or DEFAULT_RELEVANCE_REGION

    out_path = _output_path(args.results_out)
    config = {
        **{k: v for k, v in gen_config.items() if k != "agent_runtime_arn"},
        "plans_file": str(pathlib.Path(args.plans).resolve()),
        "plans_generated_at": doc.get("generated_at"),
        "scored_profile": args.profile,
        **(
            {"weights_file": str(pathlib.Path(weights_path).resolve())}
            if weights
            else {}
        ),
        "N": args.N,
        "metrics": sorted(args.metrics),
        "judge_model": judge_model_id,
        "judge_region": judge_region,
        "judge_max_tokens": JUDGE_MAX_TOKENS,
    }

    judge = BedrockJudge(model_id=judge_model_id, region=judge_region)
    judge.load_model()  # fail fast if credentials are missing

    relevance_template = None
    if "relevance" in args.metrics:
        from metrics.relevance import load_relevance_prompt

        relevance_template = load_relevance_prompt()

    # Saved after every profile, so a run cut short can be continued with --resume.
    checkpoint = out_path.with_name(out_path.name + ".partial")
    signature = {
        k: config[k]
        for k in (
            "plans_file",
            "plans_generated_at",
            "N",
            "metrics",
            "judge_model",
            "judge_region",
        )
    }
    consistency_scores, relevance_scores = _load_checkpoint(
        checkpoint, signature, args.resume
    )
    # Running (judgements, unjudged) per metric, for the summary at the end.
    totals = {"consistency": [0, 0], "relevance": [0, 0]}

    def done(pid):
        return ("consistency" not in args.metrics or pid in consistency_scores) and (
            "relevance" not in args.metrics or pid in relevance_scores
        )

    if already := sum(1 for pid in plans if done(pid)):
        print(
            f"resuming: {already} of {len(plans)} profile(s) already scored",
            file=sys.stderr,
        )

    for i, (pid, gens) in enumerate(plans.items(), 1):
        if done(pid):
            for name, counts in (
                ("consistency", _consistency_counts(consistency_scores.get(pid) or [])),
                ("relevance", _relevance_counts(relevance_scores.get(pid) or [])),
            ):
                totals[name][0] += counts[0]
                totals[name][1] += counts[1]
            continue
        print(f"[{i}/{len(plans)}] {pid}", file=sys.stderr)

        if "consistency" in args.metrics:
            from metrics.consistency import score_consistency

            context = gens[0].get("context") or {}
            consistency_scores[pid] = [
                score_consistency(gens, judge, situations[pid], context, repeat=n)
                for n in range(args.N)
            ]
            judged, unjudged = _consistency_counts(consistency_scores[pid])
            totals["consistency"][0] += judged
            totals["consistency"][1] += unjudged
            print(
                f"  consistency: {judged} judgements, {unjudged} unjudged",
                file=sys.stderr,
            )

        if "relevance" in args.metrics:
            from metrics.relevance import score_relevance

            relevance_scores[pid] = [
                [
                    score_relevance(gen, judge, relevance_template)["tasks"]
                    for gen in gens
                ]
                for _ in range(args.N)
            ]
            judged, unjudged = _relevance_counts(relevance_scores[pid])
            totals["relevance"][0] += judged
            totals["relevance"][1] += unjudged
            print(
                f"  relevance: {judged} judgements, {unjudged} unjudged",
                file=sys.stderr,
            )

        _write_json_atomic(
            checkpoint,
            {
                "signature": signature,
                "consistency": consistency_scores,
                "relevance": relevance_scores,
            },
        )

    from metrics.aggregate import compute_results

    results = compute_results(
        profile_ids,
        plans,
        {pid: v for pid, v in consistency_scores.items() if pid in plans},
        {pid: v for pid, v in relevance_scores.items() if pid in plans},
        config,
        failures,
        weights,
        below_min_weight,
    )
    text = json.dumps(results, indent=2)
    runtime_arn = gen_config.get("agent_runtime_arn")
    if runtime_arn:
        # The ARN carries the AWS account ID, and AWS error messages can quote it.
        text = text.replace(runtime_arn, "<runtime-arn>")
    out_path.write_text(text)
    checkpoint.unlink(missing_ok=True)
    print(f"wrote results to {args.results_out}", file=sys.stderr)

    units = {"consistency": "pairs and fact checks", "relevance": "tasks"}
    counts = [
        f"{name} {bad} of {n} {units[name]}" for name, (n, bad) in totals.items() if n
    ]
    if counts:
        print(
            "unjudged after retries (left out of the scores): " + "; ".join(counts),
            file=sys.stderr,
        )

    short = _short_profiles(plans, g)
    if failures or short:
        print(
            f"warning: the plans file is incomplete ({len(failures)} profile(s) with "
            f"no plans, {len(short)} with fewer than G={g}); see the coverage block",
            file=sys.stderr,
        )
    return 0


def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="python -m metrics.harness",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = ap.add_subparsers(dest="command", required=True, metavar="{generate,score}")

    gen = sub.add_parser(
        "generate",
        help="call the hosted agent and save plans to a plans file",
        description="Generate G plans per profile from the hosted planner agent.",
    )
    gen.add_argument("profiles", help="Path to profiles JSON file")
    gen.add_argument(
        "--profile",
        nargs="+",
        metavar="ID",
        help="Generate for these profile IDs only",
    )
    gen.add_argument(
        "-G",
        type=int,
        default=3,
        metavar="N_GENS",
        help="Plan generations per profile (default: 3)",
    )
    gen.add_argument(
        "--agent-runtime-arn",
        default=None,
        help="ARN of the hosted planner runtime (default: $AGENT_RUNTIME_ARN)",
    )
    gen.add_argument(
        "--arm",
        metavar="LABEL",
        help=(
            "Experiment arm to generate for: its runtime ARN and settings come from "
            "--arms-file, and the settings are recorded in the plans file as config.arm"
        ),
    )
    gen.add_argument(
        "--arms-file",
        default=_ARMS_FILE,
        help=f"Arms file for --arm (default: {_ARMS_FILE})",
    )
    gen.add_argument(
        "--max-attempts",
        type=int,
        default=3,
        help="Tries per plan generation, including the first (default: 3)",
    )
    gen.add_argument(
        "--timeout",
        type=int,
        default=_TIMEOUT_S,
        metavar="SECONDS",
        help=(
            f"Seconds to wait for each plan before the attempt fails (default: {_TIMEOUT_S}, "
            "AgentCore's 15-minute limit). A shorter wait drops the slowest runs"
        ),
    )
    gen.add_argument(
        "--min-weight",
        type=float,
        default=0.005,
        metavar="W",
        help=(
            "Skip profiles whose `weight` is below W (default: 0.005, which is "
            "0.00 at 2 d.p.); profiles with no weight are kept; 0 keeps all"
        ),
    )
    gen.add_argument(
        "-o",
        "--plans-out",
        default="plans.json",
        help="Where to write the plans file (default: plans.json)",
    )
    gen.add_argument(
        "--resume",
        action="store_true",
        help=(
            "Continue --plans-out if it exists: keep profiles that already have G "
            "plans, top up any with fewer and retry any that failed. It must have "
            "the same G, profiles file and arm. Without it, an existing file is "
            "overwritten"
        ),
    )
    gen.set_defaults(func=_cmd_generate)

    score = sub.add_parser(
        "score",
        help="judge a saved plans file and write results.json",
        description="Score a plans file written by `generate`.",
    )
    score.add_argument("plans", help="Path to a plans file written by `generate`")
    score.add_argument(
        "--profile", nargs="+", metavar="ID", help="Score these profile IDs only"
    )
    score.add_argument(
        "-N",
        type=int,
        default=1,
        metavar="N_REPEATS",
        help="Judge repeats per profile (default: 1)",
    )
    score.add_argument(
        "--metrics",
        nargs="+",
        choices=sorted(_VALID_METRICS),
        default=sorted(_VALID_METRICS),
        help="Metrics to compute (default: all)",
    )
    score.add_argument(
        "--judge-model",
        default=None,
        help="Bedrock model ID for judging (overrides EVAL_ANTHROPIC_MODEL; required if not set)",
    )
    score.add_argument(
        "--judge-region",
        default=None,
        help="AWS region for judge model (default: eu-west-1)",
    )
    score.add_argument(
        "--weights",
        metavar="PROFILES",
        help=(
            "Profiles file written by weights.py; adds weighted aggregates "
            "(default: the weights in the profiles file `generate` read, if any)"
        ),
    )
    score.add_argument(
        "--results-out",
        default="results.json",
        help="Path for the results JSON output (default: results.json)",
    )
    score.add_argument(
        "--resume",
        action="store_true",
        help=(
            "Continue a run that stopped part-way, from the judgements saved in "
            "<results-out>.partial: profiles already scored are not judged again. "
            "Needs the same plans file, N, metrics and judge"
        ),
    )
    score.set_defaults(func=_cmd_score)
    return ap


def main(argv=None):
    """Entry point for the metrics harness."""
    args = _parser().parse_args(argv)
    try:
        return args.func(args)
    except FatalJudgeError as exc:
        # results.json is only written once judging is done; the profiles judged
        # so far are kept in <results-out>.partial for --resume.
        sys.exit(
            f"error: scoring stopped, no results written: {exc}\n"
            "Fix the AWS credentials or Bedrock access and rerun `score` with "
            "--resume to continue from the last profile it finished."
        )


if __name__ == "__main__":
    sys.exit(main())
