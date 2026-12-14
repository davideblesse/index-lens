"""Sanity checks on a built panel: things a reader would notice as wrong.

They do not stop the build (a filing can be odd for real), but every warning
is printed, so a broken parser or a new filing format shows up at once
instead of as a quietly missing country (Thai NVDRs, late 2025).
"""

from __future__ import annotations

from datetime import date
from typing import Any

from .build import is_equity
from .parse import Report


def _months(a: str, b: str) -> int:
    da, db = date.fromisoformat(a), date.fromisoformat(b)
    return (db.year - da.year) * 12 + db.month - da.month


def check_panel(panel: dict[str, Any], reports: list[Report]) -> list[str]:
    out: list[str] = []
    periods: list[str] = panel["periods"]
    weights: list[list[float]] = panel["w"]
    rets: list[list[float | None]] = panel["r"]
    companies: list[dict[str, Any]] = panel["companies"]
    n_c = len(companies)

    for a, b in zip(periods, periods[1:]):
        if _months(a, b) != 3:
            out.append(f"{a} -> {b}: {_months(a, b)} months between snapshots")

    for j, p in enumerate(periods):
        total = sum(weights[i][j] for i in range(n_c))
        if abs(total - 100) > 0.01:
            out.append(f"{p}: weights add up to {total:.3f}")

    # Equity held vs net assets (N-PORT only: the old schedules have no total).
    prev: float | None = None
    for r in reports:
        if r.net_assets <= 0:
            continue
        eq = sum(h.value_usd for h in r.holdings if is_equity(h) and h.value_usd > 0)
        cover = eq / r.net_assets
        if cover < 0.95 or (prev is not None and cover < prev - 0.015):
            out.append(f"{r.period}: equity is {cover:.1%} of net assets")
        prev = cover

    counts = [sum(1 for i in range(n_c) if weights[i][j] > 0) for j in range(len(periods))]
    for j in range(1, len(periods)):
        if counts[j - 1] and abs(counts[j] / counts[j - 1] - 1) > 0.15:
            out.append(f"{periods[j]}: {counts[j - 1]} -> {counts[j]} companies")

    for i, c in enumerate(companies):
        for j, r in enumerate(rets[i]):
            if r is not None and weights[i][j] > 0.2 and not -0.7 < r < 2:
                out.append(f"{periods[j + 1]}: {c['name']} price {r:+.0%} in one step")

    # Share of the index whose price change is unknown although it was held
    # at both ends: it is left out of every return the site rebuilds.
    for j in range(len(periods) - 1):
        unknown = sum(
            weights[i][j]
            for i in range(n_c)
            if weights[i][j] > 0 and weights[i][j + 1] > 0 and rets[i][j] is None
        )
        if unknown > 3:
            out.append(f"{periods[j + 1]}: no price change for {unknown:.1f}% of the index")
    return out
