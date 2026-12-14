"""Find all public N-PORT filings for a given fund series on EDGAR."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .config import Fund
from .sec import fetch

_BROWSE_URL = (
    "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany"
    "&CIK={series}&type=NPORT-P&dateb=&owner=include&count=100&start={start}"
)

_ROW_RE = re.compile(
    r"<td nowrap=\"nowrap\">(?P<form>NPORT-P(?:/A)?)</td>\s*"
    r"<td nowrap=\"nowrap\"><a href=\"/Archives/edgar/data/(?P<cik>\d+)/(?P<acc>\d+)/"
    r"[^\"]*-index\.htm\".*?"
    r"<td>(?P<date>\d{4}-\d{2}-\d{2})</td>",
    re.DOTALL,
)


@dataclass(frozen=True)
class Filing:
    form: str  # "NPORT-P" or "NPORT-P/A"
    cik: int
    accession: str  # without dashes
    filed: str  # YYYY-MM-DD

    @property
    def primary_doc_url(self) -> str:
        return f"https://www.sec.gov/Archives/edgar/data/{self.cik}/{self.accession}/primary_doc.xml"


def list_filings(fund: Fund) -> list[Filing]:
    """All NPORT-P (and amendments) filed for this series, newest first."""
    filings: list[Filing] = []
    start = 0
    while True:
        html = fetch(_BROWSE_URL.format(series=fund.series_id, start=start)).decode(
            "utf-8", "replace"
        )
        page = [
            Filing(
                form=m["form"], cik=int(m["cik"]), accession=m["acc"], filed=m["date"]
            )
            for m in _ROW_RE.finditer(html)
        ]
        if start == 0 and not page and "NPORT-P" in html:
            # The page lists filings but none matched: EDGAR's layout changed.
            raise RuntimeError(f"cannot read the EDGAR filing list for {fund.series_id}")
        filings.extend(page)
        if len(page) < 100:
            break
        start += 100
    return filings
