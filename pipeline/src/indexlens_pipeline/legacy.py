"""Holdings before N-PORT (2006-2019), from the HTML schedules of investments.

Before Form N-PORT became public (late 2019) the full portfolio of each fund
was published every quarter in Form N-Q (fiscal Q1 and Q3) and in the annual
and semi-annual shareholder reports (Form N-CSR / N-CSRS). Those are HTML
documents covering many funds at once; inside them each fund has a
"Schedule of Investments" laid out as

    COMMON STOCKS—97.54%          <- asset class heading
    BRAZIL—8.83%                  <- country heading
    Banco Bradesco SA ADR   5,137,197   193,723,699   <- holding: name, shares, value
                                     1,225,610,090   <- subtotal

There are no ISIN/LEI codes, so companies are identified by name; the country
comes from the heading, which is iShares' own (MSCI-style) classification.
"""

from __future__ import annotations

import difflib
import html as htmllib
import json
import re
import sys
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta

from .config import RAW_DIR, Fund
from .parse import Holding, Report
from .sec import fetch, fetch_cached, offline

LEGACY_DIR = RAW_DIR / "legacy"
# NPORT-EX: the schedule of investments filed as an exhibit to N-PORT in 2019,
# after N-Q was retired and before the N-PORT XML became public (the quarter
# ending in May 2019 for URTH/EEM, April 2019 for ACWI exists only there).
FORMS = ("N-Q", "N-CSR", "N-CSRS", "NPORT-EX")

_BROWSE_URL = (
    "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany"
    "&CIK={series}&type={form}&dateb=&owner=include&count=100&start={start}"
)
_ROW_RE = re.compile(
    r"<td nowrap=\"nowrap\">(?P<form>[^<]+)</td>\s*"
    r"<td nowrap=\"nowrap\"><a href=\"/Archives/edgar/data/(?P<cik>\d+)/(?P<acc>\d+)/"
    r"[^\"]*-index\.htm\".*?"
    r"<td>(?P<date>\d{4}-\d{2}-\d{2})</td>",
    re.DOTALL,
)
_DOC_RE = re.compile(
    r"<tr[^>]*>\s*<td[^>]*>\d+</td>\s*<td[^>]*>[^<]*</td>\s*"
    r"<td[^>]*><a href=\"(?P<href>[^\"]+)\">[^<]*</a>.*?</td>\s*"
    r"<td[^>]*>(?P<type>[^<]*)</td>",
    re.DOTALL,
)


@dataclass(frozen=True)
class LegacyFiling:
    form: str
    cik: int
    accession: str
    filed: str

    @property
    def index_url(self) -> str:
        a = self.accession
        return (
            f"https://www.sec.gov/Archives/edgar/data/{self.cik}/{a}/"
            f"{a[:10]}-{a[10:12]}-{a[12:]}-index.htm"
        )


def list_legacy_filings(
    fund: Fund, forms: tuple[str, ...] = FORMS
) -> list[LegacyFiling]:
    """N-Q / N-CSR / N-CSRS / NPORT-EX filed for this series (originals only), oldest first."""
    out: dict[str, LegacyFiling] = {}
    for form in forms:
        start = 0
        while True:
            page = fetch(
                _BROWSE_URL.format(series=fund.series_id, form=form, start=start)
            ).decode("utf-8", "replace")
            rows = list(_ROW_RE.finditer(page))
            for m in rows:
                if m["form"].strip() != form:  # skip amendments and other forms
                    continue
                out[m["acc"]] = LegacyFiling(
                    form=form, cik=int(m["cik"]), accession=m["acc"], filed=m["date"]
                )
            if len(rows) < 100:
                break
            start += 100
    return sorted(out.values(), key=lambda f: f.filed)


def filing_documents(f: LegacyFiling) -> list[bytes]:
    """Main HTML documents of a filing (certifications and exhibits skipped)."""
    folder = LEGACY_DIR / f.accession
    index = fetch_cached(f.index_url, folder / "index.htm").decode("latin-1")
    docs: list[bytes] = []
    for m in _DOC_RE.finditer(index):
        href, typ = m["href"], m["type"].strip().upper()
        name = href.rsplit("/", 1)[1]
        if not re.search(r"\.html?$", name, re.IGNORECASE):
            continue
        wanted = typ.startswith(("N-Q", "N-CSR", "NPORT-EX")) or (
            # an NPORT-EX filing may label its schedule as a plain exhibit
            f.form == "NPORT-EX" and typ.startswith("EX-") and "CERT" not in typ
        )
        if not wanted:
            continue
        docs.append(fetch_cached("https://www.sec.gov" + href, folder / name))
    return docs


# ---------------------------------------------------------------- HTML -> lines


def to_lines(doc: str) -> list[list[str]]:
    """Flatten HTML into lines of cells: one line per table row or paragraph."""
    doc = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", "", doc)

    def row(m: re.Match[str]) -> str:
        # Cells often wrap their text in <p>/<div>: flatten each cell first.
        cells = re.split(r"(?i)<t[dh]\b[^>]*>", m[1])[1:]
        flat = [re.sub(r"<[^>]+>", " ", c).replace("\n", " ") for c in cells]
        return "\n" + "\x1f".join(flat) + "\n"

    # </tr> is optional in old EDGAR HTML: a row ends where the next one starts.
    doc = re.sub(r"(?is)<tr\b[^>]*>(.*?)(?=<tr\b|</table\s*>)", row, doc)
    doc = re.sub(
        r"(?i)</p\s*>|</div\s*>|<br\s*/?>|</h\d\s*>|</table\s*>|<p\b[^>]*>|<div\b[^>]*>",
        "\n",
        doc,
    )
    doc = re.sub(r"<[^>]+>", " ", doc)
    doc = htmllib.unescape(doc).replace("\xa0", " ").replace("\u200b", "")
    out: list[list[str]] = []
    for raw in doc.split("\n"):
        cells = [re.sub(r"\s+", " ", c).strip() for c in raw.split("\x1f")]
        cells = [c for c in cells if c and c != "$"]
        if cells:
            out.append(cells)
    return out


# ------------------------------------------------------------- classification

_NUM_RE = re.compile(
    r"^\(?\$?\s*\d{1,3}(?:,\d{3})*(?:\.\d+)?\)?$|^\(?\$?\s*\d+(?:\.\d+)?\)?$"
)
_DATE_RE = re.compile(
    r"\b(January|February|March|April|May|June|July|August|September|October|"
    r"November|December)\s+(\d{1,2}),?\s+(\d{4})\b"
)
_HEADING_RE = re.compile(
    r"^(?P<label>[A-Za-z][A-Za-z .,'&()/\-]*?)\s*(?:[—–-]+\s*)?\(?(?P<pct>\d*\.?\d+)\s*%\)?$"
)
# "(a)(b)" or, from 2014 on, a bare " a" / " f,g" after the name
# Footnote marks after a name: "(a)", "(1)", "(a)(b)", " a,b".
_FOOTNOTES_RE = re.compile(
    r"(?:\s*\((?:[a-z]{1,2}|\d{1,2})\))+\s*$|(?:\s+[a-z](?:\s*,\s*[a-z])*)+\s*$"
)
_END_RE = re.compile(
    r"^(statements? of (assets|operations|changes)|financial highlights|"
    r"notes to (the )?(consolidated )?(financial statements|schedules?)|"
    r"see notes to|net assets\b|total net assets|other assets)",
    re.IGNORECASE,
)

_EQUITY_CLASSES = {"COMMON STOCK": "EC", "PREFERRED STOCK": "EP"}
# Other funds held by the fund (ACWI held the iShares MSCI India ETF): kept as
# "RF" lines, and build.py counts the single-country iShares ETFs among them.
_FUND_CLASSES = ("INVESTMENT COMPAN", "EXCHANGE-TRADED FUND", "EXCHANGE TRADED FUND")
_OTHER_CLASSES = (
    "RIGHTS",
    "WARRANTS",
    "SHORT-TERM",
    "SHORT TERM",
    "MONEY MARKET",
    "INVESTMENT COMPAN",
    "EXCHANGE-TRADED",
    "EXCHANGE TRADED",
    "CORPORATE BOND",
    "CERTIFICATES",
    "PARTICIPATION",
    "REPURCHASE",
    "TIME DEPOSIT",
    "FUTURES",
    "EQUITY-LINKED",
    "COLLATERAL",
    "TOTAL INVESTMENTS",
    "COMMERCIAL PAPER",
    "NOTES",
    "IN SECURITIES",
)

# Country headings as printed by iShares -> ISO 3166 alpha-2.
COUNTRY_NAMES: dict[str, str] = {
    "ARGENTINA": "AR",
    "AUSTRALIA": "AU",
    "AUSTRIA": "AT",
    "BELGIUM": "BE",
    "BERMUDA": "BM",
    "BRAZIL": "BR",
    "CANADA": "CA",
    "CAYMAN ISLANDS": "KY",
    "CHILE": "CL",
    "CHINA": "CN",
    "COLOMBIA": "CO",
    "CZECH REPUBLIC": "CZ",
    "DENMARK": "DK",
    "EGYPT": "EG",
    "FINLAND": "FI",
    "FRANCE": "FR",
    "GERMANY": "DE",
    "GREECE": "GR",
    "HONG KONG": "HK",
    "HUNGARY": "HU",
    "INDIA": "IN",
    "INDONESIA": "ID",
    "IRELAND": "IE",
    "ISRAEL": "IL",
    "ITALY": "IT",
    "JAPAN": "JP",
    "JORDAN": "JO",
    "KUWAIT": "KW",
    "LUXEMBOURG": "LU",
    "MACAU": "MO",
    "MALAYSIA": "MY",
    "MEXICO": "MX",
    "MOROCCO": "MA",
    "NETHERLANDS": "NL",
    "NEW ZEALAND": "NZ",
    "NORWAY": "NO",
    "PAKISTAN": "PK",
    "PERU": "PE",
    "PHILIPPINES": "PH",
    "PHILIPPINE ISLANDS": "PH",
    "POLAND": "PL",
    "PORTUGAL": "PT",
    "QATAR": "QA",
    "ROMANIA": "RO",
    "RUSSIA": "RU",
    "RUSSIAN FEDERATION": "RU",
    "SAUDI ARABIA": "SA",
    "SINGAPORE": "SG",
    "SOUTH AFRICA": "ZA",
    "SOUTH KOREA": "KR",
    "KOREA": "KR",
    "REPUBLIC OF KOREA": "KR",
    "SPAIN": "ES",
    "SWEDEN": "SE",
    "SWITZERLAND": "CH",
    "TAIWAN": "TW",
    "THAILAND": "TH",
    "TURKEY": "TR",
    "UNITED ARAB EMIRATES": "AE",
    "UNITED KINGDOM": "GB",
    "UNITED STATES": "US",
    "VENEZUELA": "VE",
}
# Misprints seen in the filings.
COUNTRY_NAMES["ISREAL"] = "IL"


def country_of_heading(label: str) -> str | None:
    """ISO code of a country heading, tolerating small misprints."""
    if label in COUNTRY_NAMES:
        return COUNTRY_NAMES[label]
    close = difflib.get_close_matches(label, list(COUNTRY_NAMES), n=1, cutoff=0.85)
    return COUNTRY_NAMES[close[0]] if close else None


# Lines that a schedule printed under the wrong fund (combined N-CSR documents):
# (series id, period, issuer name as parsed).
_STRAY_LINES = {
    ("S000004266", "2007-02-28", "AMP Ltd."),  # iShares MSCI Australia's schedule
}


# Security-type words that are not part of the issuer's name.
_SECURITY_WORDS_RE = re.compile(
    r"(?i)(?:[\s,]+(?:sponsored|spons?|spadr|sp|unsponsored|registered|reg|bearer|new|"
    r"non[- ]?voting|nvs|nvdr|adr|gdr|ads|edr|ord(?:inary)?|shares?|preference|pref|pfd|"
    r"preferred|participating|certificates?|units?|series [a-z0-9]+|class [a-z0-9]+|"
    r"foreign|local|cpo|receipts?|sdr|participation(?: certificates?)?|"
    r"reg s|144a|genusscheine?|cva|rsp|savings|\d(?:,\d)*|"
    r"-[a-z]-|[a-z]{1,2} shares|\d{4} rights?))+\s*$"
)


# Companies renamed before their first N-PORT report: old name -> N-PORT name.
RENAMED: dict[str, str] = {
    "Mexichem SAB de CV": "Orbia Advance Corp SAB de CV",
    "Kroton Educacional SA": "Cogna Educacao",
    "Yahoo Japan Corp.": "Z Holdings Corp",
    "HCP Inc.": "Healthpeak Properties Inc",
    "Woongjin Coway Co. Ltd.": "Coway Co Ltd",
    "Ascendas REIT": "Ascendas Real Estate Investment Trust",
    "FamilyMart UNY Holdings Co. Ltd.": "FamilyMart Co Ltd",
    "Ctrip.com International Ltd.": "Trip.com Group Ltd",
    "BHP Billiton Ltd.": "BHP Group Ltd.",
    "BHP Billiton PLC": "BHP Group PLC",
    # ACE bought Chubb in 2016 and took its name: ACE is today's Chubb Ltd,
    # the old Chubb Corp. is another company.
    "ACE Ltd.": "Chubb Ltd.",
    "Chubb Corp. (The)": "Chubb Corp. (before 2016)",
    "Chubb Corp.": "Chubb Corp. (before 2016)",
}


def clean_name(raw: str) -> str:
    """Issuer name from a schedule line: no footnotes, no ADR/class suffixes."""
    name = _FOOTNOTES_RE.sub("", raw).strip()
    prev = None
    while prev != name:
        prev = name
        name = _SECURITY_WORDS_RE.sub("", name).strip(" ,")
    # "Amcor Ltd./Australia" -> "Amcor Ltd."
    name = re.sub(r"(?<=\.)/[A-Z][A-Za-z .]+$", "", name).strip()
    name = name or raw.strip()
    # a space lost in the filing: "PTTelekomunikasi Indonesia Tbk"
    name = re.sub(r"^PT(?=[A-Z][a-z])", "PT ", name)
    return RENAMED.get(name, name)


def _num(s: str) -> float | None:
    s = s.strip()
    if not _NUM_RE.match(s):
        return None
    neg = s.startswith("(")
    v = float(re.sub(r"[^\d.]", "", s))
    return -v if neg else v


def _fund_name(text: str) -> str:
    """'iSHARES® MSCI Emerging Markets ETF' -> 'MSCI EMERGING MARKETS ETF'."""
    t = re.sub(r"(?i)^i\s*shares\s*(®|\(r\))?\s*", "", text.strip())
    t = re.sub(r"(?i)\binc\.?$", "", t).replace("®", "")
    return re.sub(r"\s+", " ", t).strip().upper()


def _looks_like_fund(name: str) -> bool:
    return 5 < len(name) < 90 and bool(re.search(r"\b(ETF|FUND)$", name))


def _header_name(cells: list[str]) -> str | None:
    """Fund name if this line is (part of) a schedule header, else None.

    Seen layouts: a line with just the fund name; "iSHARES®" and the name on
    two lines; "Schedule of Investments (unaudited) <date>" and
    "iShares® <name> (Percentages shown are based on Net Assets)" as two cells.
    """
    if any(_num(c) is not None for c in cells):
        return None
    for c in cells:
        c = re.sub(r"(?i)\((percentages|formerly)[^)]*\)", "", c)
        c = re.sub(
            r"(?i)^.*schedules? of investments\s*(\((un)?audited\))?\s*(\(continued\))?",
            "",
            c,
        )
        c = _DATE_RE.sub("", c)
        name = _fund_name(c)
        if _looks_like_fund(name):
            return name
    return None


@dataclass
class _Section:
    """Everything parsed for one fund + period."""

    period: date
    holdings: list[Holding] = field(default_factory=list)
    reported_equity: float = 0.0  # sum of the "Total common/preferred stocks" lines
    unknown_headings: set[str] = field(default_factory=set)
    # holding index -> title without the line above, when joining was a guess
    alternatives: dict[int, str] = field(default_factory=dict)


def parse_schedules(
    lines: list[list[str]], fund_names: set[str]
) -> dict[date, _Section]:
    """Extract the holdings of one fund (any of `fund_names`) from a document."""
    sections: dict[date, _Section] = {}
    current: _Section | None = None
    asset_class: str | None = None
    country: str | None = None
    pending_name: str | None = None  # a name whose numbers are on the next line
    pending_at = -1  # line index of the last piece of pending_name
    pending_total = False  # "TOTAL COMMON STOCKS" with "(Cost: $..) value" below
    carry = ""  # "iSHARES® CORE" split from "MSCI EMERGING MARKETS ETF"

    texts = [" ".join(c) for c in lines]
    for i, cells in enumerate(lines):
        text = texts[i]

        # --- fund header (only near a "Schedule of Investments" title)
        if len(text) < 200:
            if carry:
                fname = _header_name([carry + " " + text])
                carry = ""
            else:
                fname = _header_name(cells)
                stripped = _fund_name(text)
                if (
                    fname is None
                    and len(cells) == 1
                    and re.match(r"(?i)^i\s*shares", text)
                    and len(stripped) < 30
                ):
                    carry = text  # "iSHARES® CORE" + next line "MSCI ... ETF"
                    continue
            if fname is not None:
                window = " ".join(texts[max(0, i - 4) : i + 5])
                if re.search(r"(?i)schedules? of investments", window):
                    if fname in fund_names:
                        m = (
                            _DATE_RE.search(text)
                            or _DATE_RE.search(" ".join(texts[i + 1 : i + 5]))
                            or _DATE_RE.search(" ".join(texts[max(0, i - 4) : i]))
                        )
                        if m:
                            period = datetime.strptime(
                                f"{m[1]} {m[2]} {m[3]}", "%B %d %Y"
                            ).date()
                            current = sections.setdefault(period, _Section(period))
                            continue
                    current = None
                    asset_class = country = pending_name = None
                    continue
        if current is None:
            continue

        if _END_RE.match(text):
            current = None
            asset_class = country = pending_name = None
            continue

        nums = [_num(c) for c in cells]
        words = [c for c, n in zip(cells, nums) if n is None]
        values = [n for n in nums if n is not None]

        # --- "TOTAL COMMON STOCKS (Cost: $...)" lines, for validation
        if pending_total and values and text.upper().startswith("(COST"):
            current.reported_equity += values[-1]
            pending_total = False
            continue
        pending_total = False
        label = words[0].upper() if words else ""
        if label.startswith("TOTAL ") and (
            "(COST" in label
            or "—" in label
            or any(k in label for k in (*_EQUITY_CLASSES, *_OTHER_CLASSES))
        ):  # not "Total SA" / "TOTAL SA", the oil company
            if any(k in label for k in _EQUITY_CLASSES):
                if values:
                    current.reported_equity += values[-1]
                else:
                    pending_total = True
            pending_name = None
            continue

        # --- headings: asset class or country
        if not values or (len(values) == 1 and re.search(r"%\s*\)?$", text)):
            m = _HEADING_RE.match(text) if len(text) < 70 else None
            label = (m["label"] if m else text).strip(" —–-").upper()
            label = re.sub(r"\s*\(CONTINUED\)$", "", label)
            if "SCHEDULE" in label or "CONTENTS" in label:
                continue  # page titles repeated on every page
            bare_class = len(text) < 40 and any(
                k in label for k in (*_EQUITY_CLASSES, *_OTHER_CLASSES)
            )
            heading_cc = country_of_heading(label) if len(text) < 40 else None
            if m and not heading_cc:
                heading_cc = country_of_heading(label)
            if m or bare_class or heading_cc:
                cls = next((v for k, v in _EQUITY_CLASSES.items() if k in label), None)
                if cls:
                    asset_class, country = cls, None
                elif any(k in label for k in _FUND_CLASSES):
                    asset_class, country = "RF", None
                elif any(k in label for k in _OTHER_CLASSES):
                    asset_class, country = None, None
                elif heading_cc:
                    country = heading_cc
                else:
                    # Do not leave the lines below under the previous country.
                    current.unknown_headings.add(label)
                    country = None
                pending_name = None
                continue
            # page furniture between rows: dates, "(Continued)", percentages
            if _DATE_RE.search(text) or re.search(r"(?i)\(continued\)|%", text):
                pending_name = None
                continue
            # a bare name: its numbers may follow on the next line
            if len(words) == 1 and not re.search(r"(?i)security|shares|value", text):
                pending_name = (
                    (pending_name + " " + words[0]) if pending_name else words[0]
                )
                pending_at = i
            continue

        # --- holding line: name, shares, value
        if len(values) >= 2:
            name = words[0] if words else pending_name
            guessed = False
            if (
                words
                and pending_name
                and (
                    words[0][:1].islower()
                    or pending_name.endswith((",", "&", "-"))
                    or re.match(
                        r"(?i)^(class|series|cl\.|ser\.|cpo|units?|nvdr|adr|gdr)\b",
                        words[0],
                    )
                    # the line holds nothing but security words ("Sponsored ADR")
                    or not _SECURITY_WORDS_RE.sub(
                        "", " " + _FOOTNOTES_RE.sub("", words[0])
                    ).strip(" ,")
                )
            ):
                name = pending_name + " " + words[0]
            elif words and pending_name and pending_at == i - 1:
                # Probably a long name wrapped right above ("China Resources
                # Power" / "Holdings Co. Ltd."), but it can also be a stray
                # fragment: keep both and let load_legacy_reports choose.
                name = pending_name + " " + words[0]
                guessed = True
            if (
                words
                and not pending_name
                and current.holdings
                and re.match(r"(?i)^(class|series|cl\.|ser\.)\b", words[0])
            ):
                # Another share class of the issuer on the line above
                # ("Hyundai Motor Co." / "Series 2, Preference Shares, NVS").
                name = current.holdings[-1].title + " " + words[0]
            pending_name = None
            if not name or asset_class is None:
                continue
            shares, value = values[-2], values[-1]
            if value <= 0:
                continue
            title = _FOOTNOTES_RE.sub("", name).strip()
            if guessed:
                alt = _FOOTNOTES_RE.sub("", words[0]).strip()
                current.alternatives[len(current.holdings)] = alt
            current.holdings.append(
                Holding(
                    name=clean_name(title),
                    title=title,
                    lei=None,
                    isin=None,
                    cusip=None,
                    balance=shares,
                    units="NS",
                    currency=None,
                    value_usd=value,
                    pct_nav=0.0,
                    asset_cat=asset_class,
                    country=country or "XX",
                )
            )
        else:
            pending_name = None  # a subtotal
    return sections


@dataclass(frozen=True)
class LegacyReport:
    report: Report
    filing: LegacyFiling
    parsed_equity: float
    reported_equity: float
    unknown_headings: tuple[str, ...]

    @property
    def mismatch(self) -> float:
        """Parsed vs reported equity total, as a fraction (0 = they agree)."""
        if self.reported_equity <= 0:
            return 0.0
        return self.parsed_equity / self.reported_equity - 1


def load_legacy_reports(fund: Fund, before: date) -> list[LegacyReport]:
    """One report per period before `before` (the first N-PORT period)."""
    names = set(fund.legacy_names)
    if not names:
        return []
    filings = _filings(fund)
    by_period: dict[date, LegacyReport] = {}
    alternatives: dict[date, dict[int, str]] = {}
    for f in filings:
        if f.filed > (before + timedelta(days=366)).isoformat():
            continue
        for doc in filing_documents(f):
            for period, sec in parse_schedules(
                to_lines(doc.decode("latin-1")), names
            ).items():
                if period >= before or not sec.holdings:
                    continue
                key = (fund.series_id, period.isoformat())
                sec.holdings = [
                    h for h in sec.holdings if (*key, h.name) not in _STRAY_LINES
                ]
                parsed = sum(
                    h.value_usd for h in sec.holdings if h.asset_cat in ("EC", "EP")
                )
                prev = by_period.get(period)
                if prev and prev.parsed_equity >= parsed:
                    continue
                by_period[period] = LegacyReport(
                    report=Report(
                        series_id=fund.series_id,
                        period=period,
                        net_assets=0.0,
                        monthly_returns={},
                        holdings=sec.holdings,
                    ),
                    filing=f,
                    parsed_equity=parsed,
                    reported_equity=sec.reported_equity,
                    unknown_headings=tuple(sorted(sec.unknown_headings)),
                )
                alternatives[period] = sec.alternatives
    _resolve_guessed_names(by_period, alternatives)
    out = [by_period[k] for k in sorted(by_period)]
    for lr in out:
        # Every quarter must add up to the "Total common stocks" of the filing.
        if lr.reported_equity and abs(lr.mismatch) > 0.002:
            print(
                f"[{fund.etf}] check: {lr.report.period} parsed equity differs from "
                f"the filing's total by {lr.mismatch:+.2%}",
                file=sys.stderr,
            )
        if lr.unknown_headings:
            print(
                f"[{fund.etf}] check: {lr.report.period} unknown headings "
                f"{', '.join(lr.unknown_headings)}",
                file=sys.stderr,
            )
    return out


def _filings(fund: Fund) -> list[LegacyFiling]:
    """The filing list, cached once complete (filings never change)."""
    cache = LEGACY_DIR / f"{fund.series_id}.filings.json"
    data = json.loads(cache.read_text()) if cache.exists() else None
    if isinstance(data, list):  # first cache format: no NPORT-EX
        data = {"forms": ["N-Q", "N-CSR", "N-CSRS"], "filings": data}
    if data is None:
        if offline():
            return []
        data = {"forms": [], "filings": []}
    have = [LegacyFiling(**d) for d in data["filings"]]
    missing = tuple(f for f in FORMS if f not in data["forms"])
    if missing and not offline():
        have = sorted(
            {f.accession: f for f in [*have, *list_legacy_filings(fund, missing)]}.values(),
            key=lambda f: f.filed,
        )
        data = {"forms": list(FORMS), "filings": [f.__dict__ for f in have]}
        if have and have[-1].filed >= "2019-12-31":
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps(data))
    elif missing:
        print(
            f"[{fund.etf}] offline: {', '.join(missing)} filings not in the cache",
            file=sys.stderr,
        )
    return have


def _resolve_guessed_names(
    by_period: dict[date, LegacyReport], alternatives: dict[date, dict[int, str]]
) -> None:
    """Pick, for each guessed join, the name the other quarters know.

    "China Resources Power" + "Holdings Co. Ltd." is one name, but a stray
    "BBVA Banco" above "Angang New Steel Co. Ltd." is not: keep the joined name
    unless only the shorter one appears elsewhere.
    """
    known: set[str] = set()
    for period, rep in by_period.items():
        alts = alternatives.get(period, {})
        known.update(h.name for k, h in enumerate(rep.report.holdings) if k not in alts)
    for period, alts in alternatives.items():
        rep = by_period[period]
        holdings = list(rep.report.holdings)
        for k, short in alts.items():
            h = holdings[k]
            short_name = clean_name(short)
            if h.name not in known and short_name in known:
                holdings[k] = replace(h, name=short_name, title=short)
        by_period[period] = replace(rep, report=replace(rep.report, holdings=holdings))
