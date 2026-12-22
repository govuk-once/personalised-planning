"""Paired bootstrap over profiles, pooled across life events with equal weight.

Profiles are resampled within each life event. A life event's statistic is the
mean (or weighted mean) of its profiles' paired differences, and the pooled
statistic is the plain mean of the life events' statistics, so a life event
with more profiles doesn't count for more.
"""

from __future__ import annotations

import itertools
import random
import statistics
from dataclasses import dataclass

RESAMPLES = 10_000
SEED = 20261208
# Smallest detectable effect at 80% power and the 95% level (two-sided).
MDE_FACTOR = statistics.NormalDist().inv_cdf(0.975) + statistics.NormalDist().inv_cdf(
    0.8
)
POOLED = "pooled"


@dataclass
class Summary:
    """A bootstrapped difference: point estimate, 95% interval and spread."""

    mean: float
    low: float
    high: float
    se: float
    abs95: float  # 95th percentile of the absolute bootstrapped difference
    n: int  # profiles

    def as_dict(self) -> dict:
        """The summary as a JSON-ready dict, rounded to 4 places."""
        return {
            k: round(v, 4) if isinstance(v, float) else v for k, v in vars(self).items()
        }


def _stat(items: list[tuple[float, float]], weighted: bool) -> float:
    if not weighted:
        return statistics.fmean(d for d, _ in items)
    total = sum(w for _, w in items)
    if total <= 0:
        return statistics.fmean(d for d, _ in items)
    return sum(d * w for d, w in items) / total


def _quantile(sorted_values: list[float], q: float) -> float:
    return sorted_values[round(q * (len(sorted_values) - 1))]


def _summary(point: float, draws: list[float], n: int) -> Summary:
    ordered = sorted(draws)
    return Summary(
        mean=point,
        low=_quantile(ordered, 0.025),
        high=_quantile(ordered, 0.975),
        se=statistics.stdev(draws) if len(draws) > 1 else 0.0,
        abs95=_quantile(sorted(abs(d) for d in draws), 0.95),
        n=n,
    )


def paired_bootstrap(
    diffs: dict[str, list[tuple[float, float | None]]],
    *,
    weighted: bool = False,
    resamples: int = RESAMPLES,
    seed: int = SEED,
) -> dict[str, Summary] | None:
    """Bootstrap paired differences, per life event and pooled.

    Args:
        diffs: ``{life event: [(difference, weight), ...]}``, one pair per profile
            present in both runs.
        weighted: Weight each profile by its weight (all must have one).
        resamples: Bootstrap resamples.
        seed: Random seed, so reruns give the same intervals.

    Returns:
        ``{life event: Summary, "pooled": Summary}``, or None if a life event has
        no profiles or, when weighted, a profile has no weight.
    """
    if not diffs or any(not items for items in diffs.values()):
        return None
    if weighted and any(w is None for items in diffs.values() for _, w in items):
        return None
    events = sorted(diffs)
    items = {e: [(d, w or 0.0) for d, w in diffs[e]] for e in events}
    points = {e: _stat(items[e], weighted) for e in events}

    rng = random.Random(seed)
    draws = {e: [] for e in (*events, POOLED)}
    for _ in range(resamples):
        stats = []
        for e in events:
            sample = rng.choices(items[e], k=len(items[e]))
            stats.append(_stat(sample, weighted))
            draws[e].append(stats[-1])
        draws[POOLED].append(statistics.fmean(stats))

    out = {e: _summary(points[e], draws[e], len(items[e])) for e in events}
    out[POOLED] = _summary(
        statistics.fmean(points.values()),
        draws[POOLED],
        sum(len(v) for v in items.values()),
    )
    return out


def paired_differences(
    challenger: dict[str, dict[str, float | None]],
    champion: dict[str, dict[str, float | None]],
    weights: dict[str, dict[str, float]],
) -> tuple[dict[str, list[tuple[float, float | None]]], dict[str, int]]:
    """Per-profile differences (challenger minus champion) for one measure.

    Args:
        challenger: ``{life event: {profile id: value}}``.
        champion: The same for the champion.
        weights: ``{life event: {profile id: weight}}``.

    Returns:
        The differences by life event, and how many profiles each life event
        left out because they weren't in both runs (or had no value).
    """
    diffs, left_out = {}, {}
    for event in sorted(set(challenger) | set(champion)):
        a, b = challenger.get(event) or {}, champion.get(event) or {}
        shared = sorted(
            p for p in set(a) & set(b) if a[p] is not None and b[p] is not None
        )
        diffs[event] = [
            (a[p] - b[p], (weights.get(event) or {}).get(p)) for p in shared
        ]
        left_out[event] = len(set(a) | set(b)) - len(shared)
    return diffs, left_out


def noise_floor(
    runs: dict[str, list[dict[str, float | None]]],
    weights: dict[str, dict[str, float]],
    *,
    weighted: bool = False,
    resamples: int = RESAMPLES,
    seed: int = SEED,
) -> dict[str, dict[str, float]] | None:
    """Noise floor and smallest detectable effect from an arm's repeated runs.

    The noise floor is the 95th percentile of the absolute bootstrapped
    difference between two identical runs (A/A); with more than two runs, the
    largest over every pair. The smallest detectable effect is ``MDE_FACTOR``
    times the bootstrap standard error (again the largest over pairs).

    Args:
        runs: ``{life event: [{profile id: value}, ...]}``, the runs in order.
        weights: ``{life event: {profile id: weight}}``.
        weighted: Weight profiles by their weight.
        resamples: Bootstrap resamples.
        seed: Random seed.

    Returns:
        ``{scope: {"noise_floor", "mde"}}`` for each life event and pooled, or
        None if any life event has fewer than two runs.
    """
    if not runs or any(len(r) < 2 for r in runs.values()):
        return None
    pairs = min(len(r) for r in runs.values())
    out: dict[str, dict[str, float]] = {}
    for i, j in itertools.combinations(range(pairs), 2):
        diffs, _ = paired_differences(
            {e: r[j] for e, r in runs.items()},
            {e: r[i] for e, r in runs.items()},
            weights,
        )
        result = paired_bootstrap(
            diffs, weighted=weighted, resamples=resamples, seed=seed
        )
        if result is None:
            return None
        for scope, s in result.items():
            best = out.setdefault(scope, {"noise_floor": 0.0, "mde": 0.0})
            best["noise_floor"] = max(best["noise_floor"], s.abs95)
            best["mde"] = max(best["mde"], MDE_FACTOR * s.se)
    return out
