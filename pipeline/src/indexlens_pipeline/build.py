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
from .legacy import COUNTRY_NAMES
from .parse import Holding, Report

# (company id, name, isin) -> sector id
SectorFn = Callable[[str, str, str | None], str]

EQUITY_CATS = {"EC", "EP"}  # common + preferred equity

# A single-country iShares ETF held by the fund (ACWI held the iShares MSCI
# India ETF in 2018-2021 instead of Indian shares): counted as that country.
_COUNTRY_FUND = re.compile(r"(?i)\bishares\b.*?\bmsci\s+(.+?)\s+(?:etf|index fund)\b")


def fund_country(h: Holding) -> str | None:
    """ISO country of a single-country iShares ETF line, else None."""
    if h.asset_cat not in ("EC", "RF"):
        return None
    m = _COUNTRY_FUND.search(h.name)
    return COUNTRY_NAMES.get(m[1].upper()) if m else None


def is_equity(h: Holding) -> bool:
    """Shares of a company, or a single-country ETF standing in for them."""
    if h.asset_cat == "RF":
        return fund_country(h) is not None
    return h.asset_cat in EQUITY_CATS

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
    # "S.A.B. DE C.V." -> "SAB DE CV", "Q.P.S.C." -> "QPSC", "S/A" -> "SA"
    s = re.sub(
        r"\b((?:[A-Z][./]){1,4}[A-Z])\.?(?=[\s,]|$)",
        lambda m: re.sub(r"[./]", "", m[1]),
        s,
    )
    s = re.sub(r"[^A-Z0-9 ]+", " ", s)
    s = re.sub(
        r"\b(INC|CORP|CORPORATION|CO|LTD|LIMITED|PLC|AG|SA|SE|NV|N V|HOLDINGS?|GROUP|THE|CLASS [A-Z])\b",
        " ",
        s,
    )
    return re.sub(r"\s+", " ", s).strip()


# Legal forms and listing tags dropped by the loose comparison of names.
_LOOSE_DROP = re.compile(
    r"\b(PCL|PUBLIC|SAB|DE CV|CV|QPSC|QSC|SAA|SAC|BHD|BERHAD|TBK|PT|JSC|PJSC|OAO|PAO|ASA|AB|OYJ|SPA|S P A|"
    r"KGAA|BV|LLC|LP|CPO|FOREIGN|LOCAL|NVDR|ADR|GDR|REG|COMPANY|INTERNATIONAL|"
    r"INDUSTRIES|SERIES [A-Z0-9]+|CLASS [A-Z0-9]+|SDR|REITS?|COS|COMPANIES)\b"
)


def _loose_name(s: str) -> str:
    """Aggressive normalization, spaces removed: 'CP ALL PCL' == 'CPALL PCL'."""
    s = re.sub(r"\b([A-Za-z])/([A-Za-z])\b", r"\1\2", s.strip())  # "S/A"
    s = re.sub(r"/[A-Za-z .]+$", "", s)  # "SMC Corp/Japan", "McCormick & Co Inc/MD"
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
        if h.lei and len(h.lei) == 20 and is_equity(h):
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
    """One identity per issuer over time, grouping share classes (Alphabet A + C).

    The ISIN decides first, through the company it was learned for (see
    lei_aliases): a line keeps its company even in the reports that file it
    under another issuer's LEI. Then the LEI, then the normalized issuer name,
    then the loose name, and finally the name itself (pre-2019 schedules only
    have names).
    """
    if aliases and h.isin and f"isin:{h.isin}" in aliases:
        return aliases[f"isin:{h.isin}"]
    if use_lei and h.lei and len(h.lei) == 20:
        key = f"lei:{h.lei}"
        return aliases.get(f"leimap:{h.lei}", key) if aliases else key
    name = _norm_name(h.name)
    if aliases:
        # The same name in two countries (BHP Group Ltd in Australia, BHP
        # Group PLC in the UK): the country of the line decides first.
        for k in (f"{name}|{h.country}", name, "~" + _loose_name(h.name)):
            if k in aliases:
                return aliases[k]
    return f"name:{name}"


def _trusted_leis(reports: list[Report]) -> dict[str, str]:
    """ISIN -> the LEI it is filed with in most reports.

    Early N-PORT filings (late 2019 to mid 2020) carry LEIs shuffled between
    issuers: Lennar under Paychex's LEI, ResMed under Cincinnati Financial's,
    Progressive under Hoya's. Each pairing lasts a few reports, while the right
    one lasts for years, so the majority wins (ties: the most recent).
    """
    votes: dict[str, dict[str, list[int]]] = defaultdict(dict)
    for n, r in enumerate(reports):
        bad = _lei_mismatches(r.holdings)
        for h in r.holdings:
            if not (h.isin and h.lei and len(h.lei) == 20) or id(h) in bad:
                continue
            if not is_equity(h):
                continue
            seen = votes[h.isin].setdefault(h.lei, [0, -1])
            seen[0] += 1
            seen[1] = n
    return {
        isin: max(leis, key=lambda lei: (leis[lei][0], leis[lei][1]))
        for isin, leis in votes.items()
    }


def lei_aliases(reports: list[Report]) -> dict[str, str]:
    """ISIN / issuer name -> company key, learned from N-PORT lines.

    "isin:X" maps to the LEI key the ISIN is trusted with (or, for lines with
    no LEI, to the key of the first name it was seen with). Exact normalized
    names map to the LEI key; "~" + loose name maps to the key that loose name
    was seen with (the LEI key if there is exactly one; left out when it is
    shared by several LEIs).
    """
    out: dict[str, str] = {}
    loose: dict[str, set[str]] = defaultdict(set)
    trusted = _trusted_leis(reports)

    # One issuer can appear under two LEIs over the years (China Mobile): the
    # ISIN takes it to the one it is filed with most.
    for r in reports:
        bad = _lei_mismatches(r.holdings)
        for h in r.holdings:
            if not is_equity(h) or not (h.isin or h.cusip or h.lei):
                continue  # name-only lines teach nothing
            name = _norm_name(h.name)
            lei = trusted.get(h.isin or "") or (
                h.lei if h.lei and len(h.lei) == 20 and id(h) not in bad else None
            )
            if lei:
                key = f"lei:{lei}"
                if h.lei and h.lei != lei and h.isin:
                    # the LEI of this line belongs to the ISIN's issuer only
                    # if it never shows up with an ISIN of its own
                    out.setdefault(f"leimap:{h.lei}", key)
                out.setdefault(name, key)
                if h.country:
                    out.setdefault(f"{name}|{h.country}", key)
                if h.isin:
                    out.setdefault(f"isin:{h.isin}", key)
            else:
                key = out.get(f"isin:{h.isin}") if h.isin else None
                key = key or out.get(name, f"name:{name}")
                if h.isin:
                    out.setdefault(f"isin:{h.isin}", key)
            loose[_loose_name(h.name)].add(key)
    # A "leimap" is only safe for LEIs that are never the trusted LEI of an ISIN.
    own = {f"leimap:{lei}" for lei in trusted.values()}
    for k in [k for k in out if k in own]:
        del out[k]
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


_NAME_NOISE = re.compile(r"(?i)\s+common stock\b.*$|\s+(?:ord|ordinary) shares?$")


def display_name(name: str) -> str:
    """Issuer name without listing noise: "IBERDROLA SA COMMON STOCK" -> "IBERDROLA SA"."""
    return _NAME_NOISE.sub("", name.strip()).strip(" ,") or name.strip()


def snapshot(
    report: Report,
    context: Context,
    em_isins: set[str] | None = None,
    aliases: dict[str, str] | None = None,
) -> list[CompanySnap]:
    """Equity holdings of one report aggregated per company, weights sum to 100.

    For a mixed portfolio (ACWI) pass `em_isins` so that lines also held by the
    EM fund get the EM context when classifying the country. A company's
    country is the one of its largest line.
    """
    eq = [h for h in report.holdings if is_equity(h) and h.value_usd > 0]
    total = sum(h.value_usd for h in eq)
    if total <= 0:
        return []
    acc: dict[str, CompanySnap] = {}
    largest: dict[str, float] = {}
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
                name=display_name(h.name),
                country="",
                isin=h.isin,
                weight=0.0,
                value_usd=0.0,
            )
            acc[key] = snap
        if h.value_usd > largest.get(key, 0.0):
            largest[key] = h.value_usd
            snap.country = fund_country(h) or classify(h.country, h.currency, ctx, h.isin)
            snap.isin = h.isin or snap.isin
        snap.value_usd += h.value_usd
        snap.weight += h.value_usd / total * 100
        lk = _line_key(h)
        same = next((ln for ln in snap.lines if ln.line_key == lk), None)
        if same is None:
            snap.lines.append(Line(lk, h.value_usd, h.balance))
        else:  # the same security printed twice (two lots): one line
            same.value_usd += h.value_usd
            same.balance += h.balance
    return sorted(
        (c for c in acc.values() if c.weight >= MIN_WEIGHT), key=lambda c: -c.weight
    )


# A split moves the fund's share count by its factor; anything else that big
# is the fund trading, or the index changing how much of the company it counts.
_SAME_SHARES = math.log(1.25)

# Splits seen clearly in some fund: ISIN -> [(from period, to period, factor)].
SplitEvents = dict[str, list[tuple[str, str, float]]]


def _split_factor(g: float, ratio: float) -> float | None:
    """The split a share change `g` (net of the fund's own flows) shows
    clearly: a factor within 3% and a price that drops by about as much."""
    f = min(_SPLIT_FACTORS, key=lambda f: abs(math.log(g / f)))
    if abs(g / f - 1) < 0.03 and abs(math.log(ratio * f)) < abs(math.log(ratio)):
        return f
    return None


def split_events(reports: list[Report]) -> SplitEvents:
    """Clear splits in one fund's N-PORT reports, by ISIN.

    A split shows in every fund that holds the stock, but not always clearly:
    the World fund bought Tesla on the very day of its 2020 split (shares x5.5,
    price -40% while the stock rose about 200%). Passing the events of all
    funds to build_panel lets a clear reading in one fix the others.
    """
    out: SplitEvents = defaultdict(list)
    for a, b in zip(reports, reports[1:]):
        def lines(r: Report) -> dict[str, tuple[float, float]]:
            acc: dict[str, tuple[float, float]] = {}
            for h in r.holdings:
                if h.isin and is_equity(h) and h.balance > 0 and h.value_usd > 0:
                    v, n = acc.get(h.isin, (0.0, 0.0))
                    acc[h.isin] = (v + h.value_usd, n + h.balance)
            return acc

        la, lb = lines(a), lines(b)
        common = [k for k in la if k in lb]
        if len(common) < 20:
            continue
        scale = statistics.median(lb[k][1] / la[k][1] for k in common)
        for k in common:
            (v0, n0), (v1, n1) = la[k], lb[k]
            f = _split_factor(n1 / n0 / scale, (v1 / n1) / (v0 / n0))
            if f is not None:
                out[k].append((a.period.isoformat(), b.period.isoformat(), f))
    return dict(out)


def _forced_split(
    events: SplitEvents | None, isin: str, start: str, end: str
) -> float | None:
    """Factor of a clear split of `isin` (seen in any fund) within (start, end]."""
    for a, b, f in (events or {}).get(isin, []):
        if a < end and start < b:
            return f
    return None


def _price_ratio(
    p: Line,
    c: Line,
    scale: float,
    bounds: tuple[float, float] = (0.15, 6),
    forced: float | None = None,
) -> float | None:
    """Split-adjusted price ratio of one position between two snapshots, or
    None when the holdings cannot tell.

    `scale` removes the fund's own share creation/redemption, which scales
    every balance; what is left of a balance change is a split (or an ADR
    ratio change), an index event or the fund trading. `forced` is a split
    known from another fund.
    """
    p0, p1 = p.price, c.price
    if not p0 or not p1 or p.balance <= 0 or c.balance <= 0:
        return None
    ratio = p1 / p0
    g = (c.balance / p.balance) / scale
    if forced is not None and abs(math.log(g / forced)) < math.log(1.5):
        # The split seen elsewhere falls in this step, not in the one next to
        # it (the funds' quarters overlap): the shares moved by about as much.
        ratio *= forced
    elif abs(math.log(g)) <= _SAME_SHARES:
        # Same shares: the price move is real, crashes included (Sberbank
        # 2022). Only absurd values (a misprinted line) are dropped.
        return ratio if 0.01 < ratio < 25 else None
    else:
        f = min(_SPLIT_FACTORS, key=lambda f: abs(math.log(g / f)))
        a = abs(math.log(ratio))
        err = abs(g / f - 1)
        if max(f, 1 / f) <= 2 and err >= 0.03:
            # 1.5x or 2x, roughly: as often a capital raise or an index step
            # as a split (Carnival 2020: +40% shares, -53% price, not a 2:1
            # split and a -6%). Unknown if the price moved a lot.
            if a > math.log(1.4):
                return None
        elif err < 0.1:
            # A split (Apple 2014: 6.7x -> 7:1) if it makes the move ordinary;
            # otherwise an index step (China A, Saudi inclusions) or a merger
            # (Kinder Morgan 2014: shares x2.8, price +3%).
            if abs(math.log(ratio * f)) < a:
                ratio *= f
        else:
            # No clean factor: the fund traded. If the price also moved a lot
            # and some split nearby would explain it, the holdings cannot tell
            # a split plus trading (Astellas 2014) from a crash during a
            # capital raise (Carnival 2020): better unknown than a guess.
            near = [x for x in _SPLIT_FACTORS if abs(math.log(g / x)) < math.log(1.6)]
            if a > math.log(1.4) and any(abs(math.log(ratio * x)) < a for x in near):
                return None
    # discard implausible values instead of polluting aggregates
    return ratio if bounds[0] < ratio < bounds[1] else None


def _line_returns(
    prev: list[CompanySnap],
    cur: list[CompanySnap],
    splits: SplitEvents | None = None,
    window: tuple[str, str] = ("", ""),
) -> tuple[dict[str, float], float]:
    """Split-adjusted price return per line between two snapshots, and the
    fund's own scale (median change of the share counts)."""
    p_lines = {ln.line_key: ln for c in prev for ln in c.lines}
    c_lines = {ln.line_key: ln for c in cur for ln in c.lines}
    common = [
        k
        for k in p_lines
        if k in c_lines and p_lines[k].balance > 0 and c_lines[k].balance > 0
    ]
    if not common:
        return {}, 1.0
    scale = statistics.median(c_lines[k].balance / p_lines[k].balance for k in common)
    out: dict[str, float] = {}
    for k in common:
        forced = _forced_split(splits, k, *window)
        ratio = _price_ratio(p_lines[k], c_lines[k], scale, forced=forced)
        if ratio is not None:
            out[k] = ratio - 1
    return out, scale


def company_returns(
    prev: list[CompanySnap],
    cur: list[CompanySnap],
    splits: SplitEvents | None = None,
    window: tuple[str, str] = ("", ""),
) -> dict[str, float]:
    """Value-weighted price return per company between two snapshots.

    Lines are matched by ISIN (or by name before 2019). Across the switch from
    the old schedules to N-PORT no line matches, so single-line companies are
    then compared directly, with tighter plausibility bounds.
    """
    lr, fund_scale = _line_returns(prev, cur, splits, window)
    cur_by_key = {c.key: c for c in cur}
    out: dict[str, float] = {}
    for c in prev:
        num = den = 0.0
        for ln in c.lines:
            if ln.line_key in lr:
                num += ln.value_usd * lr[ln.line_key]
                den += ln.value_usd
        if den > 0:
            out[c.key] = num / den
        # A new share class paid as a dividend (Google 2014, Discovery and
        # Liberty Global 2014): the old line halves, the new one makes up for
        # it. Then the value of the whole company is the better measure.
        nxt = cur_by_key.get(c.key)
        if nxt is None or c.key not in out or out[c.key] > -0.3:
            continue
        old = {ln.line_key for ln in c.lines}
        if not any(ln.line_key not in old for ln in nxt.lines):
            continue
        whole = nxt.value_usd / (c.value_usd * fund_scale) - 1
        if -0.3 < whole < 0.6:
            out[c.key] = whole

    # Companies with no line in common (across the switch from the old
    # schedules to N-PORT lines are keyed differently; a new holding company
    # swaps its shares one for one under a new ISIN, ExxonMobil 2026): pair
    # each old line with the new line holding nearly the same number of shares.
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
    if pairs:
        # Many pairs (the 2019 switch) give their own scale; a few use the
        # fund's, from the lines that did match.
        scale = (
            statistics.median(b.balance / a.balance for a, b in pairs)
            if len(pairs) >= 20
            else fund_scale
        )
        for key, ps in by_company.items():
            num = den = 0.0
            for a, b in ps:
                g = (b.balance / a.balance) / scale
                if abs(math.log(g)) > math.log(1.25):
                    continue  # not the same line, or a split: leave it out
                ratio = _price_ratio(a, b, scale, bounds=(0.5, 2))
                if ratio is not None and 0.5 < ratio < 2:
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


# Renames that share no word, so _successors cannot see them by itself:
# (normalized old name prefix, normalized new name prefix).
_KNOWN_SUCCESSORS = (
    ("GOOGLE", "ALPHABET"),
    ("KOOKMIN BANK", "KB FINANCIAL"),
    ("WOLSELEY", "FERGUSON"),
    ("ACE", "CHUBB"),
    ("YANDEX", "NEBIUS"),
    ("FACEBOOK", "META PLATFORMS"),
)
# Words too common in issuer names to link two of them.
_COMMON_WORDS = {
    "BANK", "BANCO", "CHINA", "FIRST", "NATIONAL", "INTERNATIONAL", "GENERAL",
    "UNITED", "AMERICAN", "JAPAN", "NIPPON", "HONG", "KONG", "NEW", "GLOBAL",
    "ROYAL", "STANDARD", "SAMSUNG", "HYUNDAI", "TATA", "MITSUBISHI", "MITSUI",
    "SUMITOMO", "LG", "SK", "CK",
}


def _related(old: str, new: str) -> bool:
    """Same issuer under a new name or a new holding company?"""
    a, b = _norm_name(old), _norm_name(new)
    if any(
        f"{a} ".startswith(f"{x} ") and f"{b} ".startswith(f"{y} ")
        for x, y in _KNOWN_SUCCESSORS
    ):
        return True
    wa = [w for w in a.split() if w not in _FILLER]
    wb = [w for w in b.split() if w not in _FILLER]
    if not wa or not wb or wa[0] != wb[0] or wa[0] in _COMMON_WORDS:
        return False
    return len(wa[0]) >= 4 or len(set(wa) & set(wb)) >= 2


def _successors(snaps: list[list[CompanySnap]]) -> dict[str, str]:
    """Old company key -> new key, for companies that changed identity.

    A redomicile, a new holding company or a rename can come with a new ISIN
    and LEI (Linde 2023, CPKC, BlackRock 2024, Google -> Alphabet): one company
    leaves at a snapshot and a related one enters at the next, with about the
    same weight, in the same country.
    """
    first: dict[str, int] = {}
    last: dict[str, int] = {}
    at: list[dict[str, CompanySnap]] = []
    for j, s in enumerate(snaps):
        at.append({c.key: c for c in s})
        for c in s:
            first.setdefault(c.key, j)
            last[c.key] = j
    out: dict[str, str] = {}
    for j in range(1, len(snaps)):
        gone = [at[j - 1][k] for k in at[j - 1] if last[k] == j - 1]
        new = [at[j][k] for k in at[j] if first[k] == j]
        cand: dict[str, list[str]] = defaultdict(list)
        back: dict[str, list[str]] = defaultdict(list)
        for a in gone:
            for b in new:
                if (
                    a.country == b.country
                    and 1 / 3 < b.weight / a.weight < 3
                    and _related(a.name, b.name)
                ):
                    cand[a.key].append(b.key)
                    back[b.key].append(a.key)
        for a_key, bs in cand.items():
            if len(bs) == 1 and len(back[bs[0]]) == 1:
                out[a_key] = bs[0]
    # chains: A -> B -> C
    for k in list(out):
        seen = {k}
        while out[k] in out and out[k] not in seen:
            seen.add(out[k])
            out[k] = out[out[k]]
    return out


def _same_loose_name(snaps: list[list[CompanySnap]]) -> dict[str, str]:
    """Merge companies whose names differ only in legal form or listing
    ("... SAB de CV" / "... SA de CV", "PT ... Tbk" / "... Tbk PT") and that
    are never held side by side. The key seen last wins."""
    groups: dict[str, list[str]] = defaultdict(list)
    periods: dict[str, set[int]] = defaultdict(set)
    for j, s in enumerate(snaps):
        for c in s:
            if c.key not in periods:
                groups[_loose_name(c.name)].append(c.key)
            periods[c.key].add(j)
    out: dict[str, str] = {}
    for loose, keys in groups.items():
        if len(loose) < 4 or len(keys) < 2:
            continue
        keys = sorted(keys, key=lambda k: max(periods[k]))
        survivor = keys[-1]
        taken = set(periods[survivor])
        for k in reversed(keys[:-1]):
            if periods[k] & taken:
                continue  # held together: two lines that are not one company
            out[k] = survivor
            taken |= periods[k]
    return out


def _rekey(snaps: list[list[CompanySnap]], mapping: dict[str, str]) -> list[list[CompanySnap]]:
    """Apply old key -> new key, merging companies that end up in one."""
    out: list[list[CompanySnap]] = []
    for s in snaps:
        acc: dict[str, CompanySnap] = {}
        for c in s:
            key = mapping.get(c.key, c.key)
            if key not in acc:
                acc[key] = CompanySnap(key, c.name, c.country, c.isin, 0.0, 0.0, [])
            m = acc[key]
            if c.value_usd > m.value_usd:
                m.name, m.country, m.isin = c.name, c.country, c.isin or m.isin
            m.weight += c.weight
            m.value_usd += c.value_usd
            m.lines.extend(c.lines)
        out.append(sorted(acc.values(), key=lambda c: -c.weight))
    return out


_POOR_NAME = re.compile(r"^[A-Z0-9]{2,5}$")  # a ticker in place of a name ("CMES")


def _best_name(names: list[str]) -> str:
    """Latest name, unless it is a bare ticker and a real name is known."""
    good = [n for n in names if not _POOR_NAME.match(n)]
    return (good or names)[-1]


def build_panel(
    fund: Fund,
    reports: list[Report],
    context: Context,
    em_isins: set[str] | None = None,
    sector_of: SectorFn | None = None,
    renames: dict[str, str] | None = None,
    splits: SplitEvents | None = None,
) -> dict[str, object]:
    """`renames`: normalized old issuer name -> current company key (see update.py).
    `splits`: clear splits seen in any fund (see split_events)."""
    aliases = lei_aliases(reports)
    for old_name, key in (renames or {}).items():
        aliases.setdefault(old_name, key)
    snaps = [snapshot(r, context, em_isins, aliases) for r in reports]
    snaps = _rekey(snaps, _same_loose_name(snaps))
    snaps = _rekey(snaps, _successors(snaps))
    periods = [r.period.isoformat() for r in reports]

    # Stable company list; latest name/country wins.
    info: dict[str, CompanySnap] = {}
    names: dict[str, list[str]] = defaultdict(list)
    for s in snaps:
        for c in s:
            info[c.key] = c
            names[c.key].append(c.name)
    latest_w = {c.key: c.weight for c in snaps[-1]}
    order = sorted(info, key=lambda k: (-latest_w.get(k, 0.0), info[k].name))
    idx = {k: i for i, k in enumerate(order)}
    best = {k: _best_name(names[k]) for k in order}
    sector_by_key = (
        {k: sector_of(k, best[k], info[k].isin) for k in order} if sector_of else None
    )

    n_p = len(periods)
    weights = [[0.0] * n_p for _ in order]
    rets: list[list[float | None]] = [[None] * max(n_p - 1, 0) for _ in order]
    # Country per snapshot, as change points [snapshot index, country], for
    # companies that moved (Linde AG in Germany, then Linde plc in the US).
    moves: dict[str, list[list[object]]] = defaultdict(list)
    for j, s in enumerate(snaps):
        for c in s:
            weights[idx[c.key]][j] = round(c.weight, 6)
            m = moves[c.key]
            if not m or m[-1][1] != c.country:
                m.append([j, c.country])
    for j in range(n_p - 1):
        window = (periods[j], periods[j + 1])
        for key, r in company_returns(snaps[j], snaps[j + 1], splits, window).items():
            rets[idx[key]][j] = round(r, 5)

    companies = [
        {
            "id": k,
            "name": best[k],
            "country": info[k].country,
            "isin": info[k].isin,
            **({"sector": sector_by_key[k]} if sector_by_key else {}),
            **({"cc": moves[k]} if len(moves[k]) > 1 else {}),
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
