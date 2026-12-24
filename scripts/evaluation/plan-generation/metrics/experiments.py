"""Stored experiment runs: where they live, what they record, and how they load.

A run is one arm's plans for one evaluation set, scored by both routes, kept in
its own directory with a ``meta.json``::

    data/experiments/baselines/<eval set>/<R-SG|R-WEB|R-CHAT>/<run-N>[-blocked]/
    data/experiments/champions/<step>-<arm>/<eval set>/<run-N>[-blocked]/
    data/experiments/challengers/<arm>/<eval set>/<run-N>[-blocked]/

Each run directory holds:

- ``plans.json``: the plans file from ``metrics.harness generate --arm``;
- ``results.json``: ``metrics.harness score`` results (Route 2);
- ``quality.json``: ``run_app.py --from-plans --results-out`` results (Route 1);
- ``meta.json``: written by ``store``, with the fields in ``META_FIELDS``.

The tool-results folder (``plans.tool-results/``) is copied with the plans file.
"""

from __future__ import annotations

import datetime
import hashlib
import json
import pathlib
import re
import shutil
import statistics
import sys
from dataclasses import dataclass, field

EXPERIMENTS_DIR = pathlib.Path("data/experiments")
REPO_ROOT = pathlib.Path(__file__).resolve().parents[4]
# Every arm's prompt starts from this one, so it is what baselines must share.
SHARED_PROMPT = REPO_ROOT / "agent/app/system_prompt.md"
# The plan format the planner returns (`ResultPayload` and the models it uses).
PLAN_SCHEMA = REPO_ROOT / "agent/app/structured_outputs.py"

RUN_DIR = re.compile(r"^run-(?P<n>\d+)(?P<blocked>-blocked)?$")
RUN_FILES = ("plans.json", "results.json", "quality.json")

META_FIELDS = (
    "label",
    "eval_set",
    "run",
    "blocked",
    "variant",
    "prompt_path",
    "prompt_sha256",
    "shared_prompt_sha256",
    "plan_schema_version",
    "image_digest",
    "model_id",
    "graph_version",
    "web_cache_run_id",
    "plans_generated_at",
    "stored_at",
)
# Fields every run in a comparison must share with the arm it is compared with.
PAIRING_FIELDS = ("model_id", "shared_prompt_sha256", "plan_schema_version")


class ExperimentError(ValueError):
    """A stored run, stack or margins file that can't be used, and why."""


# ─── Measures ────────────────────────────────────────────────────────────────

# name: (route, True if higher is better)
MEASURES = {
    "recall": ("route1", True),
    "precision": ("route1", True),
    "f1": ("route1", True),
    "blocked_steps": ("route1", False),
    "relevance": ("route2", True),
    "irrelevant_rate": ("route2", False),
    "contradicted_rate": ("route2", False),
    "fact_consistency": ("route2", True),
    "structure_consistency": ("route2", True),
    "service_stability": ("route2", True),
}


def higher_is_better(measure: str) -> bool:
    """Whether a larger value of ``measure`` is an improvement."""
    return MEASURES[measure][1]


def _mean(values):
    values = [v for v in values if v is not None]
    return statistics.fmean(values) if values else None


def route1_measures(quality: dict) -> dict[str, dict[str, float | None]]:
    """Per-profile precision, recall, F1 and blocked steps from ``run_app`` results.

    A profile has one row per plan and guide; each measure is the mean over its
    rows. ``blocked_steps`` is the mean number of blocked steps a plan presents.
    """
    rows_by_profile: dict[str, list[dict]] = {}
    for row in (quality.get("scoring") or {}).get("per_profile") or []:
        rows_by_profile.setdefault(row["profile_id"], []).append(row)
    return {
        pid: {
            "precision": _mean(r["precision"] for r in rows),
            "recall": _mean(r["recall"] for r in rows),
            "f1": _mean(r["f1"] for r in rows),
            "blocked_steps": _mean(len(r["blocked_but_present"]) for r in rows),
        }
        for pid, rows in rows_by_profile.items()
    }


def _task_rate(tasks: list[dict], verdict: str) -> float | None:
    judged = [t for t in tasks if t.get("verdict") not in (None, "unjudged")]
    if not judged:
        return None
    return sum(t["verdict"] == verdict for t in judged) / len(judged)


def route2_measures(results: dict) -> dict[str, dict[str, float | None]]:
    """Per-profile relevance, task rates and consistency from harness results.

    ``irrelevant_rate`` and ``contradicted_rate`` are the shares of a profile's
    judged tasks, over every plan and judge repeat, with that verdict.
    """
    relevance = (results.get("relevance") or {}).get("per_profile") or {}
    consistency = (results.get("consistency") or {}).get("per_profile") or {}
    out = {}
    for pid in set(relevance) | set(consistency):
        rel, cons = relevance.get(pid) or {}, consistency.get(pid) or {}
        tasks = rel.get("tasks") or []
        out[pid] = {
            "relevance": rel.get("score"),
            "irrelevant_rate": _task_rate(tasks, "irrelevant"),
            "contradicted_rate": _task_rate(tasks, "contradicted"),
            "fact_consistency": cons.get("fact_consistency"),
            "structure_consistency": cons.get("structure_consistency"),
            "service_stability": cons.get("service_stability"),
        }
    return out


def budget_values(plans_doc: dict) -> dict[str, list[float]]:
    """Tokens and response time for every plan, from the stored run statistics."""
    tokens, times = [], []
    for gens in (plans_doc.get("plans") or {}).values():
        for gen in gens:
            total = (gen.get("run_stats") or {}).get("total_tokens")
            if isinstance(total, (int, float)):
                tokens.append(total)
            if isinstance(gen.get("response_time_s"), (int, float)):
                times.append(gen["response_time_s"])
    return {"tokens": tokens, "response_time_s": times}


# ─── Runs ────────────────────────────────────────────────────────────────────


@dataclass
class Run:
    """One stored run: an arm's scored plans for one evaluation set."""

    path: pathlib.Path
    meta: dict
    profiles: dict[str, dict[str, float | None]]
    budget: dict[str, list[float]]
    weights: dict[str, float] = field(default_factory=dict)

    @property
    def eval_set(self) -> str:
        """The evaluation set (life event) the run was made on."""
        return self.meta["eval_set"]

    @property
    def blocked(self) -> bool:
        """Whether step-by-step pages were blocked in this run."""
        return bool(self.meta["blocked"])


def _read_json(path: pathlib.Path):
    try:
        return json.loads(path.read_text())
    except OSError as exc:
        raise ExperimentError(f"cannot read {path}: {exc}") from exc
    except ValueError as exc:
        raise ExperimentError(f"{path} is not valid JSON: {exc}") from exc


def _known_graph_version(version) -> bool:
    return isinstance(version, str) and version not in ("", "unknown")


def load_run(path: pathlib.Path) -> Run:
    """Load a run directory, refusing one whose graph version wasn't recorded."""
    meta = _read_json(path / "meta.json")
    if missing := [f for f in META_FIELDS if f not in meta]:
        raise ExperimentError(f"{path / 'meta.json'} has no {', '.join(missing)}")
    if not _known_graph_version(meta["graph_version"]):
        raise ExperimentError(
            f"{path}: the graph version wasn't recorded "
            f"(graph_version is {meta['graph_version']!r}), so the run can't be used"
        )
    profiles = route1_measures(_read_json(path / "quality.json"))
    for pid, values in route2_measures(_read_json(path / "results.json")).items():
        profiles.setdefault(pid, {}).update(values)
    return Run(
        path=path,
        meta=meta,
        profiles=profiles,
        budget=budget_values(_read_json(path / "plans.json")),
        weights=meta.get("weights") or {},
    )


@dataclass
class Arm:
    """Every stored run of one arm, by evaluation set."""

    name: str
    runs: list[Run]

    def eval_sets(self) -> list[str]:
        """The evaluation sets the arm has runs for, sorted."""
        return sorted({r.eval_set for r in self.runs})

    def kinds(self) -> list[bool]:
        """The blocking settings present: ``[True]``, ``[False]`` or both."""
        return sorted({r.blocked for r in self.runs}, reverse=True)

    def deciding_runs(self, eval_set: str, blocked: bool | None = None) -> list[Run]:
        """The runs for an evaluation set: blocked ones where any exist."""
        runs = [r for r in self.runs if r.eval_set == eval_set]
        if blocked is None:
            blocked = any(r.blocked for r in runs)
        return sorted(
            (r for r in runs if r.blocked == blocked), key=lambda r: r.meta["run"]
        )


def _check_consistent(name: str, runs: list[Run]) -> None:
    for fld in (*PAIRING_FIELDS, "graph_version"):
        if len(found := {str(r.meta[fld]) for r in runs}) > 1:
            raise ExperimentError(
                f"{name}: its runs differ in {fld} ({', '.join(sorted(found))})"
            )


def load_arm_dir(path: pathlib.Path) -> Arm:
    """An arm's runs from a champion or challenger directory."""
    paths = sorted(p.parent for p in path.rglob("meta.json"))
    if not paths:
        raise ExperimentError(f"no stored runs (meta.json) under {path}")
    runs = [load_run(p) for p in paths]
    if len(labels := {r.meta["label"] for r in runs}) > 1:
        raise ExperimentError(
            f"{path} holds runs of more than one arm: {', '.join(sorted(labels))}"
        )
    arm = Arm(name=runs[0].meta["label"], runs=runs)
    _check_consistent(str(path), runs)
    return arm


def load_baseline(root: pathlib.Path, name: str) -> Arm | None:
    """A reference baseline's runs, across evaluation sets, or None if none stored."""
    paths = sorted(p.parent for p in root.glob(f"*/{name}/run-*/meta.json"))
    if not paths:
        return None
    runs = [load_run(p) for p in paths]
    _check_consistent(f"{root}/*/{name}", runs)
    return Arm(name=name, runs=runs)


def pairing_problem(arm: Arm, other: Arm, *, graph: bool) -> str | None:
    """Why two arms can't be compared, or None if they can.

    Args:
        arm: The arm being judged.
        other: The champion or a baseline.
        graph: Also require the same graph version (for the champion).
    """
    a, b = arm.runs[0].meta, other.runs[0].meta
    for fld in PAIRING_FIELDS:
        if a[fld] != b[fld]:
            return f"{other.name} has a different {fld} ({b[fld]!r}, not {a[fld]!r})"
    if graph and a["graph_version"] != b["graph_version"]:
        return (
            f"{arm.name} ran on graph version {a['graph_version']} but "
            f"{other.name} on {b['graph_version']}"
        )
    return None


# ─── Storing a run ───────────────────────────────────────────────────────────


def sha256_file(path: pathlib.Path) -> str:
    """``sha256:<hex>`` of a file's bytes."""
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def _profile_weights(plans_doc: dict) -> dict[str, float]:
    saved = (plans_doc.get("config") or {}).get("profiles_file")
    if not saved:
        return {}
    try:
        profiles = json.loads(pathlib.Path(saved).read_text()).get("profiles") or []
    except (OSError, ValueError, AttributeError):
        print(f"note: cannot read {saved}; storing no weights", file=sys.stderr)
        return {}
    return {p["id"]: p["weight"] for p in profiles if "weight" in p}


def store_run(
    plans: pathlib.Path,
    results: pathlib.Path,
    quality: pathlib.Path,
    run_dir: pathlib.Path,
    eval_set: str,
    items_removed: int | None = None,
) -> dict:
    """Copy a scored, labelled plans file into a run directory with its meta.json.

    The run directory's name gives the run number, and must say ``-blocked`` exactly
    when the arm was blocked. The prompt hashes are taken now, so store a run soon
    after making it, from the same checkout.

    Returns:
        The meta.json written.
    """
    plans_doc = _read_json(plans)
    arm = (plans_doc.get("config") or {}).get("arm")
    if not arm:
        raise ExperimentError(
            f"{plans} has no config.arm: generate it with `metrics.harness generate --arm`"
        )
    for name, path in (("results", results), ("quality", quality)):
        cfg = _read_json(path).get("config") or {}
        if cfg.get("plans_generated_at") != plans_doc.get("generated_at"):
            raise ExperimentError(
                f"{path} ({name}) was not scored from {plans} "
                "(its plans_generated_at doesn't match)"
            )
    match = RUN_DIR.match(run_dir.name)
    if not match:
        raise ExperimentError(f"{run_dir.name}: name the run directory run-N[-blocked]")
    if bool(match["blocked"]) != bool(arm["blocked"]):
        state = "blocked" if arm["blocked"] else "not blocked"
        raise ExperimentError(f"{run_dir.name}: the arm was {state} in {plans}")
    if run_dir.exists():
        raise ExperimentError(f"{run_dir} already exists")

    prompt = REPO_ROOT / "agent/app" / arm["prompt_path"]
    meta = {
        "label": arm["label"],
        "eval_set": eval_set,
        "run": int(match["n"]),
        "blocked": bool(arm["blocked"]),
        "variant": arm["variant"],
        "prompt_path": arm["prompt_path"],
        "prompt_sha256": sha256_file(prompt) if prompt.is_file() else None,
        "shared_prompt_sha256": sha256_file(SHARED_PROMPT),
        "plan_schema_version": sha256_file(PLAN_SCHEMA),
        "image_digest": arm["image_digest"],
        "model_id": arm["model_id"],
        "graph_version": arm["graph_version"],
        "web_cache_run_id": arm.get("web_cache_run_id"),
        "plans_generated_at": plans_doc.get("generated_at"),
        "stored_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "weights": _profile_weights(plans_doc),
        **({"items_removed": items_removed} if items_removed is not None else {}),
    }
    run_dir.mkdir(parents=True)
    shutil.copy2(plans, run_dir / "plans.json")
    tool_results = plans.with_name(plans.stem + ".tool-results")
    if tool_results.is_dir():
        shutil.copytree(tool_results, run_dir / "plans.tool-results")
    shutil.copy2(results, run_dir / "results.json")
    shutil.copy2(quality, run_dir / "quality.json")
    (run_dir / "meta.json").write_text(json.dumps(meta, indent=2))
    return meta


# ─── Stacks and margins ──────────────────────────────────────────────────────

STACK_RULES = ("coverage", "simplification", "right-for-this-person")


def load_experiment(stacks_path: pathlib.Path, experiment: str) -> dict:
    """One experiment's entry from the stacks file, checked.

    Each entry has ``stack`` (one of ``STACK_RULES``), ``primary`` and
    ``guardrails`` (lists of measure names), ``budget`` (null, or limits:
    ``max_tokens_ratio`` against R-SG and ``max_p95_response_time_s``) and
    ``life_events`` (evaluation set names). ``decide_on`` is ``unweighted``
    (the default) or ``weighted``.
    """
    stacks = _read_json(stacks_path)
    experiments = stacks.get("experiments") or {}
    if experiment not in experiments:
        known = ", ".join(sorted(experiments)) or "none"
        raise ExperimentError(
            f"no experiment {experiment!r} in {stacks_path} (experiments: {known})"
        )
    spec = experiments[experiment]
    if spec.get("stack") not in STACK_RULES:
        raise ExperimentError(
            f"{experiment}: stack must be one of {', '.join(STACK_RULES)}"
        )
    for key in ("primary", "guardrails"):
        values = spec.get(key)
        if not isinstance(values, list) or not values and key == "primary":
            raise ExperimentError(f"{experiment}: {key} must be a list of measures")
        if unknown := [m for m in values if m not in MEASURES]:
            raise ExperimentError(
                f"{experiment}: unknown measure {', '.join(unknown)} in {key} "
                f"(measures: {', '.join(MEASURES)})"
            )
    if not isinstance(spec.get("life_events"), list) or not spec["life_events"]:
        raise ExperimentError(f"{experiment}: life_events must be a non-empty list")
    if spec.get("decide_on", "unweighted") not in ("unweighted", "weighted"):
        raise ExperimentError(f"{experiment}: decide_on is unweighted or weighted")
    return {"budget": None, "decide_on": "unweighted", **spec, "name": experiment}


def lock_path(margins_path: pathlib.Path) -> pathlib.Path:
    """Where a margins file's lock is kept: ``margins.lock`` beside it."""
    return margins_path.with_suffix(".lock")


def _check_margins(margins: dict, path: pathlib.Path) -> None:
    values = margins.get("margins")
    if not isinstance(values, dict):
        raise ExperimentError(f"{path} has no margins object")
    for measure, margin in values.items():
        if measure not in MEASURES:
            raise ExperimentError(f"{path}: unknown measure {measure!r}")
        if not isinstance(margin, (int, float)):
            raise ExperimentError(f"{path}: the margin for {measure} isn't a number")
        if (margin > 0) if higher_is_better(measure) else (margin < 0):
            want = "negative" if higher_is_better(measure) else "positive"
            raise ExperimentError(
                f"{path}: the margin for {measure} should be {want} or 0 "
                "(the worst change allowed)"
            )


def lock_margins(margins_path: pathlib.Path, force: bool = False) -> str:
    """Record ``locked_at`` in the margins file and write its hash to the lock.

    Returns:
        The ``sha256:<hex>`` written to the lock.
    """
    lock = lock_path(margins_path)
    if lock.exists() and not force:
        raise ExperimentError(
            f"{lock} already exists: margins are locked once, before step 1. "
            "Pass --force to re-lock deliberately, and record why"
        )
    margins = _read_json(margins_path)
    _check_margins(margins, margins_path)
    margins["locked_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    margins_path.write_text(json.dumps(margins, indent=2) + "\n")
    digest = sha256_file(margins_path)
    lock.write_text(
        json.dumps({"sha256": digest, "locked_at": margins["locked_at"]}, indent=2)
    )
    return digest


def load_margins(margins_path: pathlib.Path) -> tuple[dict | None, str | None, str]:
    """The locked margins, their hash, and the state of the lock.

    Returns:
        ``(margins, sha256, state)``. ``state`` is ``locked``, ``unlocked`` (no
        file or no lock, so no pass or fail is given) or ``changed`` (the file no
        longer matches its lock, so judging is refused).
    """
    lock = lock_path(margins_path)
    if not margins_path.is_file() or not lock.is_file():
        return None, None, "unlocked"
    digest = sha256_file(margins_path)
    if _read_json(lock).get("sha256") != digest:
        return None, digest, "changed"
    margins = _read_json(margins_path)
    _check_margins(margins, margins_path)
    return margins["margins"], digest, "locked"
