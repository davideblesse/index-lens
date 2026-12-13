"""Static configuration: which funds we track and where files live."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
RAW_DIR = REPO_ROOT / "data" / "raw"
OUT_DIR = REPO_ROOT / "site" / "public" / "data"


@dataclass(frozen=True)
class Fund:
    """A US-registered ETF used as a public proxy for an index."""

    id: str  # short id used in URLs and file names
    index_name: str  # the index the ETF tracks
    etf: str  # ETF ticker
    issuer: str
    cik: int  # SEC registrant (the trust)
    series_id: str  # SEC series id of this specific fund
    class_id: str  # SEC share class id (for monthly returns)
    # How the fund is titled in pre-N-PORT schedules of investments (upper case,
    # without the "iShares®" prefix); empty = no legacy history.
    legacy_names: tuple[str, ...] = ()


FUNDS: tuple[Fund, ...] = (
    Fund(
        id="world",
        index_name="MSCI World",
        etf="URTH",
        issuer="iShares",
        cik=930667,
        series_id="S000035395",
        class_id="C000108746",
        legacy_names=("MSCI WORLD ETF", "MSCI WORLD INDEX FUND"),
    ),
    Fund(
        id="em",
        index_name="MSCI Emerging Markets",
        etf="EEM",
        issuer="iShares",
        cik=930667,
        series_id="S000004266",
        class_id="C000011970",
        legacy_names=("MSCI EMERGING MARKETS ETF", "MSCI EMERGING MARKETS INDEX FUND"),
    ),
    Fund(
        id="acwi",
        index_name="MSCI ACWI",
        etf="ACWI",
        issuer="iShares",
        cik=1100663,
        series_id="S000021461",
        class_id="C000061364",
        legacy_names=("MSCI ACWI ETF", "MSCI ACWI INDEX FUND"),
    ),
)
