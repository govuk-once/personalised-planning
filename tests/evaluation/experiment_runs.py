"""Synthetic stored runs for the comparison tool's tests.

A run is written from per-profile values, so a test knows exactly what each
measure should come to.
"""

import json
import random
from pathlib import Path

EVENTS = ("driving", "having-a-baby")
META = {
    "variant": ["baseline"],
    "prompt_path": "./system_prompt.md",
    "prompt_sha256": "sha256:p",
    "shared_prompt_sha256": "sha256:shared",
    "plan_schema_version": "sha256:schema",
    "image_digest": "sha256:image",
    "model_id": "eu.anthropic.claude-sonnet-5",
    "graph_version": "sha256:7b948c10",
    "web_cache_run_id": None,
    "plans_generated_at": "2026-12-10T00:00:00+00:00",
    "stored_at": "2026-12-10T00:00:00+00:00",
}
BASE = {
    "recall": 0.6,
    "precision": 0.8,
    "f1": 0.69,
    "blocked_steps": 0.0,
    "relevance": 0.9,
    "irrelevant_rate": 0.1,
    "contradicted_rate": 0.0,
}
TASKS = 20  # tasks per profile, so the task rates move in steps of 0.05


def profile_ids(event: str, n: int) -> list[str]:
    return [f"{event[:1].upper()}{i:03d}" for i in range(n)]


def values(event, n, shift=None, noise=0.0, seed=0):
    """Per-profile values: BASE, plus ``shift`` per measure, plus seeded noise."""
    rng = random.Random(f"{event}-{seed}")
    out = {}
    for pid in profile_ids(event, n):
        v = {}
        for m, base in BASE.items():
            x = base + (shift or {}).get(m, 0.0) + rng.uniform(-noise, noise)
            if m.endswith("_rate"):
                x = round(min(max(x, 0.0), 1.0) * TASKS) / TASKS
            v[m] = x if m == "blocked_steps" else min(max(x, 0.0), 1.0)
        v["blocked_steps"] = max(0, round(v["blocked_steps"]))
        out[pid] = v
    return out


def _tasks(rates):
    irrelevant = round(rates["irrelevant_rate"] * TASKS)
    contradicted = round(rates["contradicted_rate"] * TASKS)
    verdicts = (
        ["irrelevant"] * irrelevant
        + ["contradicted"] * contradicted
        + ["relevant"] * (TASKS - irrelevant - contradicted)
    )
    return [{"title": f"t{i}", "verdict": v} for i, v in enumerate(verdicts)]


def write_run(
    root: Path,
    arm_dir: str,
    event: str,
    run: int,
    profile_values: dict,
    *,
    label=None,
    blocked=False,
    tokens=10_000,
    seconds=60.0,
    weights=None,
    **meta,
) -> Path:
    """Write one run directory: plans, both results files and meta.json.

    An ``arm_dir`` of ``baselines/R-SG`` uses the baseline layout
    (``baselines/<eval set>/R-SG/run-N``); anything else is an arm directory.
    """
    run_name = f"run-{run}{'-blocked' if blocked else ''}"
    if arm_dir.startswith("baselines/"):
        path = root / "baselines" / event / arm_dir.split("/", 1)[1] / run_name
    else:
        path = root / arm_dir / event / run_name
    path.mkdir(parents=True)
    quality = {
        "scoring": {
            "per_profile": [
                {
                    "profile_id": pid,
                    "plan": 1,
                    "precision": v["precision"],
                    "recall": v["recall"],
                    "f1": v["f1"],
                    "blocked_but_present": list(range(v["blocked_steps"])),
                }
                for pid, v in profile_values.items()
            ]
        }
    }
    results = {
        "relevance": {
            "per_profile": {
                pid: {"score": v["relevance"], "tasks": _tasks(v)}
                for pid, v in profile_values.items()
            }
        },
        "consistency": {"per_profile": {}},
    }
    plans = {
        "plans": {
            pid: [{"run_stats": {"total_tokens": tokens}, "response_time_s": seconds}]
            for pid in profile_values
        }
    }
    full_meta = {
        **META,
        "label": label or Path(arm_dir).name,
        "eval_set": event,
        "run": run,
        "blocked": blocked,
        "weights": weights if weights is not None else dict.fromkeys(profile_values, 1.0),
        **meta,
    }
    for name, doc in (
        ("quality.json", quality),
        ("results.json", results),
        ("plans.json", plans),
        ("meta.json", full_meta),
    ):
        (path / name).write_text(json.dumps(doc))
    return path


def write_arm(root, arm_dir, sizes, runs=1, shift=None, noise=0.02, seed=0, **kw):
    """Runs of an arm on each life event in ``sizes`` (``{event: profiles}``)."""
    for event, n in sizes.items():
        for r in range(1, runs + 1):
            write_run(
                root,
                arm_dir,
                event,
                r,
                values(event, n, shift, noise, seed=f"{seed}-{r}"),
                **kw,
            )
    return root / arm_dir


STACKS = {
    "experiments": {
        "e1-a1": {
            "stack": "coverage",
            "primary": ["recall"],
            "guardrails": ["precision", "irrelevant_rate", "contradicted_rate"],
            "budget": {"max_tokens_ratio": 1.5, "max_p95_response_time_s": 600},
            "life_events": list(EVENTS),
        },
        "e3-d1": {
            "stack": "simplification",
            "primary": ["f1", "relevance"],
            "guardrails": ["recall", "contradicted_rate"],
            "budget": None,
            "life_events": list(EVENTS),
        },
        "e6-r1": {
            "stack": "right-for-this-person",
            "primary": ["blocked_steps"],
            "guardrails": ["recall", "precision"],
            "budget": {"max_tokens_ratio": 1.5},
            "life_events": ["having-a-baby"],
        },
    }
}
MARGINS = {
    "margins": {
        "recall": -0.03,
        "precision": -0.03,
        "f1": -0.03,
        "relevance": -0.02,
        "irrelevant_rate": 0.02,
        "contradicted_rate": 0.01,
        "blocked_steps": 0.1,
    }
}
