"""Turn parsed N-PORT reports into compact JSON panels for the website.

Per fund we produce a *panel*: one row per company ever held, one column per
quarterly snapshot, with
  - w: index weight (% of equity holdings) at each snapshot (0 = not held)
  - r: price return from each snapshot to the next (None = unknown)
plus per-snapshot summary metrics and the fund's monthly total returns.
"""

from __future__ import annotations

import math
import re
import statistics
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field

from .config import Fund
from .countries import Context, classify
from .parse import Holding, Report

# (company id, name, isin) -> sector id
SectorFn = Callable[[str, str, str | None], str]

EQUITY_CATS = {"EC", "EP"}  # common + preferred equity

# Holdings below this weight (%) are positions written down to ~zero
# (e.g. Russian stocks since 2022): not investable, so they are dropped.
MIN_WEIGHT = 5e-5

# Plausible split/consolidation factors (new shares per old share).
_SPLIT_FACTORS = [
    1.5,
    2,
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    12,
    15,
    20,
    25,
    30,
    40,
    50,
    100,
]
_SPLIT_FACTORS += [1 / f for f in _SPLIT_FACTORS]


@dataclass
class Line:
    """One security line in one snapshot."""

    line_key: str  # ISIN, or CUSIP, or name+title
    value_usd: float
    balance: float

    @property
    def price(self) -> float | None:
        return self.value_usd / self.balance if self.balance > 0 else None


@dataclass
class CompanySnap:
    key: str
    name: str
    country: str
    isin: str | None
    weight: float  # % of equity
    value_usd: float
    lines: list[Line] = field(default_factory=list)


def _norm_name(s: str) -> str:
    s = s.upper()
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    s = re.sub(
        r"\b(INC|CORP|CORPORATION|CO|LTD|LIMITED|PLC|AG|SA|SE|NV|N V|HOLDINGS?|GROUP|THE|CLASS [A-Z])\b",
        " ",
        s,
    )
    return re.sub(r"\s+", " ", s).strip()


# Legal forms and listing tags dropped by the loose comparison of names.
_LOOSE_DROP = re.compile(
    r"\b(PCL|PUBLIC|SAB|DE CV|BHD|BERHAD|TBK|PT|JSC|PJSC|OAO|PAO|ASA|AB|OYJ|SPA|S P A|"
    r"KGAA|BV|LLC|LP|CPO|FOREIGN|LOCAL|NVDR|ADR|GDR|REG|COMPANY|INTERNATIONAL|"
    r"INDUSTRIES|SERIES [A-Z0-9]+|CLASS [A-Z0-9]+|SDR|REITS?|COS|COMPANIES)\b"
)


def _loose_name(s: str) -> str:
    """Aggressive normalization, spaces removed: 'CP ALL PCL' == 'CPALL PCL'."""
    s = re.sub(
        r"/[A-Za-z .]+$", "", s.strip()
    )  # "SMC Corp/Japan", "McCormick & Co Inc/MD"
    s = re.sub(r"(?i)\s+(?:USD|HKD|EUR)\s*\.?\d[\d.]*$", "", s)  # "... ADR USD.01"
    return re.sub(r"\s+", "", _LOOSE_DROP.sub(" ", _norm_name(s)))


# Words that do not tell two issuers apart (legal forms, share classes, listings).
_FILLER = {
    "INC",
    "CORP",
    "CORPORATION",
    "CO",
    "LTD",
    "LIMITED",
    "HOLDING",
    "HOLDINGS",
    "GROUP",
    "CLASS",
    "SERIES",
    "ADR",
    "GDR",
    "NVDR",
    "SPONSORED",
    "PREFERENCE",
    "PREFERRED",
    "PFD",
    "PREF",
    "REG",
    "NON",
    "VOTING",
    "NVS",
    "THE",
    "AND",
    "PLC",
    "COMPANY",
    "SHARES",
}


def _issuer_words(name: str) -> set[str]:
    return {w for w in _norm_name(name).split() if len(w) >= 3 and w not in _FILLER}


def _lei_mismatches(holdings: list[Holding]) -> set[int]:
    """Lines filed under another issuer's LEI (seen in N-PORT: Alibaba Health
    under Alibaba's LEI, New Oriental under China Mobile's). Within one report,
    a line whose name shares little with the largest line of the same LEI is
    taken as a different company. Returns the ids of those holdings."""
    by_lei: dict[str, list[Holding]] = defaultdict(list)
    for h in holdings:
        if h.lei and len(h.lei) == 20 and h.asset_cat in EQUITY_CATS:
            by_lei[h.lei].append(h)
    bad: set[int] = set()
    for hs in by_lei.values():
        if len(hs) < 2:
            continue
        main = _issuer_words(max(hs, key=lambda h: h.value_usd).name)
        for h in hs:
            own = _issuer_words(h.name)
            if main and own and len(main & own) / len(main | own) < 0.5:
                bad.add(id(h))
    return bad


def company_key(
    h: Holding, aliases: dict[str, str] | None = None, use_lei: bool = True
) -> str:
    """Group share classes of the same issuer (Alphabet A + C) via LEI.

    Lines without an LEI fall back to the key seen for the same ISIN, then for
    the same normalized issuer name, then for the same loose name, and finally
    to the name itself, so a company keeps one identity over time (including
    pre-2019 schedules, which only have names).
    """
    if use_lei and h.lei and len(h.lei) == 20:
        key = f"lei:{h.lei}"
        return aliases.get(f"leimap:{h.lei}", key) if aliases else key
    name = _norm_name(h.name)
    if aliases:
        for k in (f"isin:{h.isin}" if h.isin else "", name, "~" + _loose_name(h.name)):
            if k in aliases:
                return aliases[k]
    return f"name:{name}"


def lei_aliases(reports: list[Report]) -> dict[str, str]:
    """Issuer name -> company key, learned from N-PORT lines.

    Exact normalized names map to the LEI key; "~" + loose name maps to the
    key that loose name was seen with (the LEI key if there is exactly one;
    left out when it is shared by several LEIs).
    """
    out: dict[str, str] = {}
    loose: dict[str, set[str]] = defaultdict(set)

    # One issuer can appear under two LEIs over the years (China Mobile): LEIs
    # that share an ISIN are merged, keeping the one used most recently.
    parent: dict[str, str] = {}

    def find(x: str) -> str:
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    last_seen: dict[str, int] = {}
    lei_of_isin: dict[str, str] = {}
    bad_by_report = [_lei_mismatches(r.holdings) for r in reports]
    for n, (r, bad) in enumerate(zip(reports, bad_by_report, strict=True)):
        for h in r.holdings:
            if (
                not (h.lei and len(h.lei) == 20)
                or id(h) in bad
                or h.asset_cat not in EQUITY_CATS
            ):
                continue
            last_seen[h.lei] = n
            if h.isin:
                other = lei_of_isin.setdefault(h.isin, h.lei)
                if other != h.lei:
                    parent[find(other)] = find(h.lei)
    groups: dict[str, list[str]] = defaultdict(list)
    for lei in last_seen:
        groups[find(lei)].append(lei)
    for members in groups.values():
        if len(members) > 1:
            keep = max(members, key=lambda x: last_seen[x])
            for lei in members:
                if lei != keep:
                    out[f"leimap:{lei}"] = f"lei:{keep}"

    for r, bad in zip(reports, bad_by_report, strict=True):
        for h in r.holdings:
            if h.asset_cat not in EQUITY_CATS or not (h.isin or h.cusip or h.lei):
                continue  # name-only lines teach nothing
            name = _norm_name(h.name)
            if h.lei and len(h.lei) == 20 and id(h) not in bad:
                key = out.get(f"leimap:{h.lei}", f"lei:{h.lei}")
                out.setdefault(name, key)
                if h.isin:
                    out.setdefault(f"isin:{h.isin}", key)
            else:
                key = out.get(name, f"name:{name}")
            loose[_loose_name(h.name)].add(key)
    for k, keys in loose.items():
        if not k:
            continue
        leis = [x for x in keys if x.startswith("lei:")]
        if len(leis) == 1:  # one LEI plus name-only lines of the same issuer
            out.setdefault("~" + k, leis[0])
        elif not leis:  # e.g. "CP ALL PCL" and "CP ALL PCL NVDR": take the plainest
            out.setdefault("~" + k, min(keys, key=lambda x: (len(x), x)))
    return out


_TITLE_NOISE = re.compile(r"\b(?:NVS|NON ?VOTING|REGISTERED|SHARES?|COMMON|STOCK)\b")


def _title_key(title: str) -> str:
    """Security title without the punctuation and filler that the old
    schedules change from one report to the next ("Class C" / ", Class C, NVS")."""
    t = re.sub(r"[^A-Z0-9 ]+", " ", title.upper().replace("NON-VOTING", "NON VOTING"))
    t = re.sub(r"\s+", " ", _TITLE_NOISE.sub(" ", t)).strip()
    return re.sub(r"(?:\s\d{1,2})+$", "", t)  # footnote numbers: "GDR 4", "SERIES L 2"


def _line_key(h: Holding) -> str:
    return h.isin or h.cusip or f"{h.name}|{_title_key(h.title)}"


def snapshot(
    report: Report,
    context: Context,
    em_isins: set[str] | None = None,
    aliases: dict[str, str] | None = None,
) -> list[CompanySnap]:
    """Equity holdings of one report aggregated per company, weights sum to 100.

    For a mixed portfolio (ACWI) pass `em_isins` so that lines also held by the
    EM fund get the EM context when classifying the country.
    """
    eq = [h for h in report.holdings if h.asset_cat in EQUITY_CATS and h.value_usd > 0]
    total = sum(h.value_usd for h in eq)
    if total <= 0:
        return []
    acc: dict[str, CompanySnap] = {}
    bad = _lei_mismatches(eq)
    for h in eq:
        ctx: Context = context
        if em_isins is not None:
            ctx = "em" if (h.isin and h.isin in em_isins) else "dm"
        key = company_key(h, aliases, use_lei=id(h) not in bad)
        snap = acc.get(key)
        if snap is None:
            snap = CompanySnap(
                key=key,
                name=h.name.strip(),
                country=classify(h.country, h.currency, ctx, h.isin),
                isin=h.isin,
                weight=0.0,
                value_usd=0.0,
            )
            acc[key] = snap
        snap.value_usd += h.value_usd
        snap.weight += h.value_usd / total * 100
        snap.lines.append(Line(_line_key(h), h.value_usd, h.balance))
    return sorted(
        (c for c in acc.values() if c.weight >= MIN_WEIGHT), key=lambda c: -c.weight
    )


def _price_ratio(
    p: Line, c: Line, scale: float, bounds: tuple[float, float] = (0.15, 6)
) -> float | None:
    """Split-adjusted price ratio of one position between two snapshots.

    `scale` removes the fund's own share creation/redemption, which scales
    every balance; what is left of a balance change is a split (or an ADR
    ratio change), and the price is adjusted by the same factor.
    """
    p0, p1 = p.price, c.price
    if not p0 or not p1 or p.balance <= 0 or c.balance <= 0:
        return None
    ratio = p1 / p0
    g = (c.balance / p.balance) / scale
    if abs(g - 1) > 0.25:
        # The fund may also have bought or sold in the same quarter (small,
        # sampled funds especially), so the share change only roughly matches
        # the split: among the factors within 1.6x of it, take the one that
        # makes the price move most plausible.
        # A share change within 10% of a factor is that split (Apple 2014:
        # 6.7x -> 7:1). Otherwise, among the factors within 1.6x, take the one
        # that makes the price move most plausible (Astellas 2014: 3.5x -> 5:1).
        f = min(_SPLIT_FACTORS, key=lambda f: abs(math.log(g / f)))
        if abs(g / f - 1) >= 0.1:
            near = [f for f in _SPLIT_FACTORS if abs(math.log(g / f)) < math.log(1.6)]
            f = min(near, key=lambda f: abs(math.log(ratio * f))) if near else 1.0
        if abs(math.log(ratio * f)) < abs(math.log(ratio)):
            ratio *= f
    # discard implausible values instead of polluting aggregates
    return ratio if bounds[0] < ratio < bounds[1] else None


def _line_returns(prev: list[CompanySnap], cur: list[CompanySnap]) -> dict[str, float]:
    """Split-adjusted price return per line between two snapshots."""
    p_lines = {ln.line_key: ln for c in prev for ln in c.lines}
    c_lines = {ln.line_key: ln for c in cur for ln in c.lines}
    common = [
        k
        for k in p_lines
        if k in c_lines and p_lines[k].balance > 0 and c_lines[k].balance > 0
    ]
    if not common:
        return {}
    scale = statistics.median(c_lines[k].balance / p_lines[k].balance for k in common)
    out: dict[str, float] = {}
    for k in common:
        ratio = _price_ratio(p_lines[k], c_lines[k], scale)
        if ratio is not None:
            out[k] = ratio - 1
    return out


def company_returns(
    prev: list[CompanySnap], cur: list[CompanySnap]
) -> dict[str, float]:
    """Value-weighted price return per company between two snapshots.

    Lines are matched by ISIN (or by name before 2019). Across the switch from
    the old schedules to N-PORT no line matches, so single-line companies are
    then compared directly, with tighter plausibility bounds.
    """
    lr = _line_returns(prev, cur)
    out: dict[str, float] = {}
    for c in prev:
        num = den = 0.0
        for ln in c.lines:
            if ln.line_key in lr:
                num += ln.value_usd * lr[ln.line_key]
                den += ln.value_usd
        if den > 0:
            out[c.key] = num / den

    # Companies with no line in common (across the switch from the old
    # schedules to N-PORT lines are keyed differently): pair each old line with
    # the new line holding nearly the same number of shares.
    cur_by_key = {c.key: c for c in cur}
    todo = [
        (c, cur_by_key[c.key]) for c in prev if c.key not in out and c.key in cur_by_key
    ]
    pairs: list[tuple[Line, Line]] = []
    by_company: dict[str, list[tuple[Line, Line]]] = defaultdict(list)
    company_value = {a.key: a.value_usd for a, _ in todo}
    for a, b in todo:
        free = [ln for ln in b.lines if ln.balance > 0]
        for la in sorted(a.lines, key=lambda ln: -ln.value_usd):
            if la.balance <= 0 or not free:
                continue
            lb = min(free, key=lambda ln: abs(math.log(ln.balance / la.balance)))
            free.remove(lb)
            pairs.append((la, lb))
            by_company[a.key].append((la, lb))
    if len(pairs) >= 20:
        scale = statistics.median(b.balance / a.balance for a, b in pairs)
        for key, ps in by_company.items():
            num = den = 0.0
            for a, b in ps:
                g = (b.balance / a.balance) / scale
                if abs(math.log(g)) > math.log(1.25):
                    continue  # not the same line, or a split: leave it out
                ratio = _price_ratio(a, b, scale, bounds=(0.5, 2))
                if ratio is not None:
                    num += a.value_usd * (ratio - 1)
                    den += a.value_usd
            # only when the matched lines are most of the company
            if den > 0.8 * company_value[key]:
                out[key] = num / den
    return out


def _sorted_round(d: dict[str, float]) -> dict[str, float]:
    return {k: round(v, 3) for k, v in sorted(d.items(), key=lambda kv: -kv[1])}


def metrics(
    snap: list[CompanySnap], sector_by_key: dict[str, str] | None = None
) -> dict[str, object]:
    ws = [c.weight for c in snap]  # already sorted desc
    shares = [w / 100 for w in ws]
    hhi = sum(s * s for s in shares)
    by_country: dict[str, float] = defaultdict(float)
    by_sector: dict[str, float] = defaultdict(float)
    for c in snap:
        by_country[c.country] += c.weight
        if sector_by_key is not None:
            by_sector[sector_by_key.get(c.key, "other")] += c.weight
    out: dict[str, object] = {
        "n": len(snap),
        "top1": round(ws[0], 3) if ws else 0,
        "top10": round(sum(ws[:10]), 3),
        "top50": round(sum(ws[:50]), 3),
        "effN": round(1 / hhi, 1) if hhi else 0,
        "countries": _sorted_round(by_country),
    }
    if sector_by_key is not None:
        out["sectors"] = _sorted_round(by_sector)
    return out


def monthly_returns(fund: Fund, reports: list[Report]) -> list[dict[str, object]]:
    """Fund total return per calendar month (%), from each report's 3 months."""
    out: dict[str, float] = {}
    for r in reports:
        rets = r.monthly_returns.get(fund.class_id)
        if not rets:
            continue
        y, m = r.period.year, r.period.month
        for offset, val in zip((2, 1, 0), rets):
            if val is None:
                continue
            mm = m - offset
            yy = y
            while mm <= 0:
                mm += 12
                yy -= 1
            out[f"{yy:04d}-{mm:02d}"] = val
    return [{"m": k, "r": out[k]} for k in sorted(out)]


def build_panel(
    fund: Fund,
    reports: list[Report],
    context: Context,
    em_isins: set[str] | None = None,
    sector_of: SectorFn | None = None,
    renames: dict[str, str] | None = None,
) -> dict[str, object]:
    """`renames`: normalized old issuer name -> current company key (see update.py)."""
    aliases = lei_aliases(reports)
    for old_name, key in (renames or {}).items():
        aliases.setdefault(old_name, key)
    snaps = [snapshot(r, context, em_isins, aliases) for r in reports]
    periods = [r.period.isoformat() for r in reports]

    # Stable company list; latest name/country wins.
    info: dict[str, CompanySnap] = {}
    for s in snaps:
        for c in s:
            info[c.key] = c
    latest_w = {c.key: c.weight for c in snaps[-1]}
    order = sorted(info, key=lambda k: (-latest_w.get(k, 0.0), info[k].name))
    idx = {k: i for i, k in enumerate(order)}
    sector_by_key = (
        {k: sector_of(k, info[k].name, info[k].isin) for k in order}
        if sector_of
        else None
    )

    n_p = len(periods)
    weights = [[0.0] * n_p for _ in order]
    rets: list[list[float | None]] = [[None] * max(n_p - 1, 0) for _ in order]
    for j, s in enumerate(snaps):
        for c in s:
            weights[idx[c.key]][j] = round(c.weight, 6)
    for j in range(n_p - 1):
        for key, r in company_returns(snaps[j], snaps[j + 1]).items():
            rets[idx[key]][j] = round(r, 5)

    companies = [
        {
            "id": k,
            "name": info[k].name,
            "country": info[k].country,
            "isin": info[k].isin,
            **({"sector": sector_by_key[k]} if sector_by_key else {}),
        }
        for k in order
    ]
    return {
        "fund": {
            "id": fund.id,
            "index": fund.index_name,
            "etf": fund.etf,
            "issuer": fund.issuer,
            "seriesId": fund.series_id,
        },
        "periods": periods,
        "companies": companies,
        "w": weights,
        "r": rets,
        "metrics": [
            {"period": p, **metrics(s, sector_by_key)} for p, s in zip(periods, snaps)
        ],
        "monthly": monthly_returns(fund, reports),
        "netAssets": [round(r.net_assets) for r in reports],
    }
