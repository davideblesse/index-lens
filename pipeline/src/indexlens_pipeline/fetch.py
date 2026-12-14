"""Download (with cache) and parse every N-PORT report for a fund."""

from __future__ import annotations

import sys

from .config import RAW_DIR, Fund
from .discover import list_filings
from .legacy import load_legacy_reports
from .parse import Report, parse_report, submission_type
from .sec import fetch_cached, offline


def load_history(fund: Fund) -> list[Report]:
    """Pre-2019 schedules followed by every N-PORT report, oldest first."""
    nport = load_reports(fund)
    legacy = load_legacy_reports(fund, before=nport[0].period)
    return [lr.report for lr in legacy] + nport


def _cached_reports(fund: Fund) -> list[tuple[str, bytes]]:
    """(sort key, XML) of every N-PORT already on disk, amendments last."""
    out: list[tuple[str, bytes]] = []
    for path in sorted((RAW_DIR / fund.series_id).glob("*.xml")):
        xml = path.read_bytes()
        # Accession numbers grow with time within one filer agent, and an
        # amendment must win over the original of the same period.
        amended = submission_type(xml).endswith("/A")
        out.append((f"{int(amended)}{path.stem}", xml))
    return sorted(out, key=lambda kv: kv[0])


def load_reports(fund: Fund) -> list[Report]:
    """N-PORT: one report per period, oldest first. Amendments supersede originals."""
    if offline():
        docs = [xml for _, xml in _cached_reports(fund)]
        print(f"[{fund.etf}] offline: {len(docs)} N-PORT reports from the cache", file=sys.stderr)
    else:
        filings = list_filings(fund)
        # Oldest filing first, so later filings (amendments) overwrite earlier ones.
        filings.sort(key=lambda f: (f.filed, f.form))
        docs = [
            fetch_cached(f.primary_doc_url, RAW_DIR / fund.series_id / f"{f.accession}.xml")
            for f in filings
        ]
    by_period: dict[str, Report] = {}
    for xml in docs:
        report = parse_report(xml)
        if report.series_id and report.series_id != fund.series_id:
            raise ValueError(f"expected series {fund.series_id}, got {report.series_id}")
        by_period[report.period.isoformat()] = report
    return [by_period[k] for k in sorted(by_period)]
