"""Download (with cache) and parse every N-PORT report for a fund."""

from __future__ import annotations

from .config import RAW_DIR, Fund
from .discover import list_filings
from .legacy import load_legacy_reports
from .parse import Report, parse_report
from .sec import fetch_cached


def load_history(fund: Fund) -> list[Report]:
    """Pre-2019 schedules followed by every N-PORT report, oldest first."""
    nport = load_reports(fund)
    legacy = load_legacy_reports(fund, before=nport[0].period)
    return [lr.report for lr in legacy] + nport


def load_reports(fund: Fund) -> list[Report]:
    """N-PORT: one report per period, oldest first. Amendments supersede originals."""
    filings = list_filings(fund)
    # Oldest filing first, so later filings (amendments) overwrite earlier ones.
    filings.sort(key=lambda f: (f.filed, f.form))
    by_period: dict[str, Report] = {}
    for f in filings:
        path = RAW_DIR / fund.series_id / f"{f.accession}.xml"
        report = parse_report(fetch_cached(f.primary_doc_url, path))
        if report.series_id and report.series_id != fund.series_id:
            raise ValueError(
                f"{f.accession}: expected series {fund.series_id}, got {report.series_id}"
            )
        by_period[report.period.isoformat()] = report
    return [by_period[k] for k in sorted(by_period)]
