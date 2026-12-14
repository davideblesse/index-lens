"""Parse an N-PORT primary_doc.xml into plain Python records."""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import date


@dataclass(frozen=True)
class Holding:
    name: str  # issuer name
    title: str  # security title
    lei: str | None
    isin: str | None
    cusip: str | None
    balance: float  # number of shares (when units == "NS")
    units: str
    currency: str | None
    value_usd: float
    pct_nav: float  # % of fund net assets as reported
    asset_cat: str | None  # EC = common equity, EP = preferred equity, ...
    country: str | None  # ISO-3166 alpha-2 as reported (invCountry)


# Equity that N-PORT files under <assetConditional assetCat="OTHER" desc="..">
# instead of <assetCat>EC</assetCat>: ADRs, Thai NVDRs ("DEPOSITORY RECEIPT"),
# GDRs, stapled securities and trust units (Goodman, Link REIT, FEMSA units).
# The other conditional lines ("currency", "Rights") are not equity.
_CONDITIONAL_EQUITY = {"ADR", "GDR", "DEPOSITORY RECEIPT", "UNITS"}


@dataclass(frozen=True)
class Report:
    series_id: str
    period: date  # reporting period end (repPdDate)
    net_assets: float
    # Monthly total returns (%) for the 3 months ending at `period`, oldest first,
    # keyed by share class id.
    monthly_returns: dict[str, tuple[float | None, float | None, float | None]]
    holdings: list[Holding]


def _text(el: ET.Element | None, path: str, ns: dict[str, str]) -> str | None:
    if el is None:
        return None
    v = el.findtext(path, namespaces=ns)
    if v is None:
        return None
    v = v.strip()
    return v or None


def _float(v: str | None) -> float | None:
    if v is None or v in ("N/A", ""):
        return None
    try:
        return float(v)
    except ValueError:
        return None


def _clean_id(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip().upper()
    if not v or v in ("N/A", "NA", "NONE", "000000000"):
        return None
    return v


def _asset_cat(inv: ET.Element, ns: dict[str, str]) -> str | None:
    cat = _text(inv, "n:assetCat", ns)
    if cat is not None:
        return cat
    cond = inv.find("n:assetConditional", ns)
    if cond is not None and cond.attrib.get("desc", "").strip().upper() in _CONDITIONAL_EQUITY:
        return "EC"
    return cond.attrib.get("assetCat") if cond is not None else None


def submission_type(xml_bytes: bytes) -> str:
    """"NPORT-P" or "NPORT-P/A" (amendment), from the filing header."""
    m = re.search(rb"<submissionType>\s*([^<\s]+)", xml_bytes[:20000])
    return m[1].decode() if m else "NPORT-P"


def parse_report(xml_bytes: bytes) -> Report:
    root = ET.fromstring(xml_bytes)
    ns_uri = root.tag.split("}")[0][1:] if root.tag.startswith("{") else ""
    ns = {"n": ns_uri}

    gen = root.find(".//n:genInfo", ns)
    series_id = _text(gen, "n:seriesId", ns) or ""
    period_s = _text(gen, "n:repPdDate", ns)
    if not period_s:
        raise ValueError("missing repPdDate")
    period = date.fromisoformat(period_s)

    fund_info = root.find(".//n:fundInfo", ns)
    net_assets = _float(_text(fund_info, "n:netAssets", ns)) or 0.0

    returns: dict[str, tuple[float | None, float | None, float | None]] = {}
    for mr in root.iter(f"{{{ns_uri}}}monthlyTotReturn"):
        cid = mr.attrib.get("classId")
        if cid:
            returns[cid] = (
                _float(mr.attrib.get("rtn1")),
                _float(mr.attrib.get("rtn2")),
                _float(mr.attrib.get("rtn3")),
            )

    holdings: list[Holding] = []
    for inv in root.iter(f"{{{ns_uri}}}invstOrSec"):
        ids = inv.find("n:identifiers", ns)
        isin_el = ids.find("n:isin", ns) if ids is not None else None
        isin = _clean_id(isin_el.attrib.get("value")) if isin_el is not None else None
        value = _float(_text(inv, "n:valUSD", ns)) or 0.0
        # USD lines use <curCd>; others use <currencyConditional curCd=".." exchangeRt="..">.
        currency = _text(inv, "n:curCd", ns)
        if currency is None:
            cond = inv.find("n:currencyConditional", ns)
            if cond is not None:
                currency = cond.attrib.get("curCd")
        holdings.append(
            Holding(
                name=_text(inv, "n:name", ns) or "",
                title=_text(inv, "n:title", ns) or "",
                lei=_clean_id(_text(inv, "n:lei", ns)),
                isin=isin,
                cusip=_clean_id(_text(inv, "n:cusip", ns)),
                balance=_float(_text(inv, "n:balance", ns)) or 0.0,
                units=_text(inv, "n:units", ns) or "",
                currency=currency,
                value_usd=value,
                pct_nav=_float(_text(inv, "n:pctVal", ns)) or 0.0,
                asset_cat=_asset_cat(inv, ns),
                country=_text(inv, "n:invCountry", ns),
            )
        )

    return Report(
        series_id=series_id,
        period=period,
        net_assets=net_assets,
        monthly_returns=returns,
        holdings=holdings,
    )
