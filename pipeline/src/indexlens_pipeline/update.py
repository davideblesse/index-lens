"""Entry point: fetch N-PORT history for every fund and write site JSON.

Usage (from pipeline/):
    SEC_USER_AGENT="Name email@domain" uv run python -m indexlens_pipeline.update
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import about, sectors, wikidata, wikinames
from .build import EQUITY_CATS, SectorFn, build_panel, company_key, lei_aliases
from .config import FUNDS, OUT_DIR
from .fetch import load_history
from .parse import Report


def _write_json(path: Path, obj: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))


def _name_only_companies(reports: list[Report]) -> dict[str, tuple[str, str]]:
    """Companies known only by name (pre-2019 schedules): key -> (latest name, country)."""
    aliases = lei_aliases(reports)
    out: dict[str, tuple[str, str]] = {}
    for r in reports:
        for h in r.holdings:
            if h.asset_cat in EQUITY_CATS and not (h.isin or h.lei or h.cusip):
                key = company_key(h, aliases)
                if key.startswith("name:"):
                    out[key] = (h.name, h.country or "XX")
    return out


def _renames(
    reports: list[Report],
    named: dict[str, tuple[str, str]],
    found: dict[str, wikidata.WikiInfo],
) -> dict[str, str]:
    """Old name -> current company key, when the Wikidata item found for an old
    name carries the ISIN of a company in the N-PORT era (Google -> Alphabet).

    Guard: the target must never sit next to the old name in the same snapshot.
    """
    aliases = lei_aliases(reports)
    by_isin: dict[str, str] = {}
    for r in reports:
        for h in r.holdings:
            if h.isin and h.asset_cat in EQUITY_CATS:
                by_isin.setdefault(h.isin, company_key(h, aliases))
    together: dict[str, set[str]] = {}
    for r in reports:
        keys = {
            company_key(h, aliases) for h in r.holdings if h.asset_cat in EQUITY_CATS
        }
        for k in keys:
            if k in named:
                together.setdefault(k, set()).update(keys)
    out: dict[str, str] = {}
    for key, (name, _cc) in named.items():
        info = found.get(name)
        targets = {by_isin[i] for i in (info or {}).get("isin", []) if i in by_isin}
        if len(targets) == 1:
            target = targets.pop()
            if target not in together.get(key, set()):
                out[key[len("name:") :]] = target
    return out


def _sector_classifier(
    reports: dict[str, list[Report]], name_info: dict[str, wikidata.WikiInfo]
) -> SectorFn:
    keys = {
        (h.isin, h.lei if h.lei and len(h.lei) == 20 else None)
        for rs in reports.values()
        for r in rs
        for h in r.holdings
        if h.asset_cat in EQUITY_CATS and (h.isin or h.lei)
    }
    info = wikidata.lookup(sorted(keys, key=lambda k: (k[0] or "", k[1] or "")))
    overrides = sectors.load_overrides()

    def sector_of(company_id: str, name: str, isin: str | None) -> str:
        lei = company_id[4:] if company_id.startswith("lei:") else None
        merged = sectors.merge_info(
            info.get(isin or ""), info.get(lei or ""), name_info.get(company_id)
        )
        sector, _source = sectors.classify(company_id, name, isin, merged, overrides)
        return sector

    return sector_of


def _summary(panel: dict[str, Any]) -> dict[str, object]:
    """Small digest of the first and latest snapshot, for the home page and sidebar."""
    metrics: list[dict[str, Any]] = panel["metrics"]
    weights: list[list[float]] = panel["w"]
    companies: list[dict[str, Any]] = panel["companies"]

    def digest(m: dict[str, Any]) -> dict[str, object]:
        countries: dict[str, float] = m["countries"]
        sectors_: dict[str, float] = m.get("sectors") or {}
        top_c = next(iter(countries.items()), None)
        top_s = next((kv for kv in sectors_.items() if kv[0] != "other"), None)
        return {
            "period": m["period"],
            "n": m["n"],
            "top10": m["top10"],
            "effN": m["effN"],
            "topCountry": list(top_c) if top_c else None,
            "topSector": list(top_s) if top_s else None,
        }

    last = len(panel["periods"]) - 1
    leaders = sorted(
        range(len(companies)), key=lambda i: weights[i][last], reverse=True
    )[:5]
    return {
        "first": digest(metrics[0]),
        "latest": digest(metrics[-1]),
        "leaders": [
            {"name": companies[i]["name"], "w": weights[i][last]} for i in leaders
        ],
    }


def main() -> None:
    reports: dict[str, list[Report]] = {}
    for fund in FUNDS:
        print(f"[{fund.etf}] fetching filings…")
        reports[fund.id] = load_history(fund)
        rs = reports[fund.id]
        print(f"[{fund.etf}] {len(rs)} reports {rs[0].period} → {rs[-1].period}")

    # Every ISIN ever held by the EM fund: used to classify ACWI lines.
    em_isins = {h.isin for r in reports.get("em", []) for h in r.holdings if h.isin}

    # Pre-2019 companies known only by name: look them up on Wikidata, for a
    # sector and to reconnect renamed companies to their current identity.
    named = {f.id: _name_only_companies(reports[f.id]) for f in FUNDS}
    found = wikinames.lookup(
        sorted({pair for per_fund in named.values() for pair in per_fund.values()})
    )
    renames = {f.id: _renames(reports[f.id], named[f.id], found) for f in FUNDS}
    for fid, rn in renames.items():
        print(f"[{fid}] {len(rn)} renamed companies reconnected via Wikidata")
    name_info = {
        key: found[name]
        for per_fund in named.values()
        for key, (name, _) in per_fund.items()
        if name in found
    }

    sector_of = _sector_classifier(reports, name_info)

    meta_funds: list[dict[str, object]] = []
    for fund in FUNDS:
        context = "em" if fund.id == "em" else "dm"
        mixed = em_isins if fund.id == "acwi" else None
        panel = build_panel(
            fund, reports[fund.id], context, mixed, sector_of, renames[fund.id]
        )
        _write_json(OUT_DIR / f"{fund.id}.json", panel)
        last = panel["metrics"][-1]  # type: ignore[index]
        print(f"[{fund.etf}] wrote {fund.id}.json: {last}")
        meta_funds.append(
            {
                "id": fund.id,
                "index": fund.index_name,
                "etf": fund.etf,
                "issuer": fund.issuer,
                "latest": reports[fund.id][-1].period.isoformat(),
                "first": reports[fund.id][0].period.isoformat(),
                "monthly": panel["monthly"],
                "summary": _summary(panel),
            }
        )

    _write_json(
        OUT_DIR / "meta.json",
        {
            "generatedAt": datetime.now(UTC).isoformat(timespec="seconds"),
            "source": "SEC EDGAR, Form N-PORT (public portion)",
            "funds": meta_funds,
        },
    )
    about.build()


if __name__ == "__main__":
    main()
