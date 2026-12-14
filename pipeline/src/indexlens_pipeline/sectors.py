"""Our own 11-sector classification, derived from open data.

Signals, strongest first:
  1. manual overrides (sector_overrides.csv) for ambiguous large companies
  2. Wikidata "industry" (P452) and "instance of" (P31) labels, scored
  3. keywords in the company name
Companies with no signal are "other" (shown as "Non classificato").

The sector set mirrors the usual 11-sector split used by index providers,
but the assignment is ours and may differ from official classifications.
"""

from __future__ import annotations

import csv
import re
from collections import Counter
from pathlib import Path

from .wikidata import WikiInfo

SECTORS = (
    "tech",
    "comm",
    "cons_disc",
    "cons_staples",
    "health",
    "fin",
    "industrials",
    "energy",
    "materials",
    "utilities",
    "real_estate",
)

OVERRIDES_FILE = Path(__file__).resolve().parents[2] / "sector_overrides.csv"

# (regex on a lower-cased label, sector). Order matters only for readability;
# every matching rule adds a vote.
_RULES: list[tuple[str, str]] = [
    # real estate first: REITs are often also tagged "financial"
    (r"real estate|reit\b|self storage|property (developer|management)", "real_estate"),
    # utilities
    (
        (
            r"electricity|electric power|power (generation|station|plant)|public utility|water supply|"
            r"energy supply|electric utility|utility company|natural gas distribution"
        ),
        "utilities",
    ),
    # energy
    (
        (
            r"petroleum|crude|oil (company|refin|and gas)|\boil\b|natural gas|gas station|coal|"
            r"downstream|upstream|liquefied natural gas|national oil company"
        ),
        "energy",
    ),
    # health
    (
        (
            r"pharma|biotech|biopharm|medical|health ?care|health insurance|hospital|biomedical|"
            r"life science|diagnostic|drug"
        ),
        "health",
    ),
    # financials
    (
        (
            r"financ|bank|banking|insurance|insurer|reinsurance|credit|monetary|investment|asset management|"
            r"brokerage|stock exchange|payment|card association|fintech|neobank|securities|"
            r"capital market|wealth management|pension|lending|mortgage"
        ),
        "fin",
    ),
    # information technology
    (
        (
            r"semiconductor|software|computer|information technology|\bit service|cloud computing|"
            r"electronics|electronic component|networking hardware|computer security|information security|"
            r"cybersecurity|data analytics|analytics|enterprise software|software as a service|"
            r"technology company|fabless|integrated device manufacturer|original design manufacturer|"
            r"data storage|storage media|calculator|consumer electronics|mobile phone|artificial intelligence|"
            r"infrastructure platform|it consulting|information technology consulting|solar industry"
        ),
        "tech",
    ),
    # communication services
    (
        (
            r"telecommunication|mobile network operator|internet service provider|media|film|television|"
            r"streaming|video game|entertainment|publishing|radio|search engine|online community|"
            r"social network|broadcast|advertising|animation|newspaper"
        ),
        "comm",
    ),
    # consumer discretionary
    (
        (
            r"\bretail(?! bank)|e-commerce|online marketplace|automotive|automobile|car brand|motorcycle|"
            r"home appliance|clothing|textile|fashion|apparel|footwear|sporting goods|luxury|hotel|"
            r"tourism|travel|hospitality|restaurant|fast food|food service|food delivery|amusement park|"
            r"leisure|big-box|hardware store|department store|casino|gambling|cruise|toy|furniture|"
            r"homebuilder|home improvement|ridesharing|online taxi|booking|education"
        ),
        "cons_disc",
    ),
    # consumer staples
    (
        (
            r"food|beverage|brewing|brewery|alcohol|tobacco|dairy|fast-moving consumer goods|"
            r"personal care|cosmetic|perfum|soap|detergent|supermarket|hypermarket|warehouse club|"
            r"grocery|drugstore|household products|agribusiness|coffee"
        ),
        "cons_staples",
    ),
    # materials
    (
        (
            r"chemical|mining|metal|steel|alumin|zinc|copper|gold|silver|iron|construction material|"
            r"building material|cement|industrial gas|paint|coating|paper|packaging|fertili|glass|lithium"
        ),
        "materials",
    ),
    # industrials
    (
        (
            r"aerospace|aircraft|aviation|arms industry|defen[cs]e|machinery|mechanical engineering|"
            r"industrial manufacturing|electrical engineering|electrical equipment|electrical industry|"
            r"electrical distribution|construction|engineering|logistics|transport|rail|airline|shipping|"
            r"shipbuilding|shipyard|waste management|professional services|human resource|staffing|"
            r"management consulting|accounting|conglomerate|sōgō shōsha|trading company|heating, ventilation|"
            r"robotics|automation|delivery|postal|space industry|spaceflight|launch service|heavy industry|"
            r"occupational safety|security industry|industrial engineering|elevator|trucking|"
            r"commercial vehicle|wholesale|distribution|outsourcing"
        ),
        "industrials",
    ),
]
_COMPILED = [(re.compile(p), s) for p, s in _RULES]

# Labels that are decisive on their own: they outweigh generic co-labels
# (a REIT is also "investment"; Qualcomm is also "telecommunications").
_BOOST: list[tuple[re.Pattern[str], str, int]] = [
    (re.compile(r"real estate investment trust|\breit\b"), "real_estate", 4),
    (re.compile(r"semiconductor"), "tech", 3),
    (re.compile(r"health insurance"), "health", 2),
]

# Labels too generic to say anything.
_IGNORE = {
    "public company",
    "business",
    "enterprise",
    "organization",
    "corporation",
    "company",
    "multinational corporation",
    "holding company",
    "supplier",
    "commercial organization",
    "concern",
    "brand",
    "trademark",
    "subsidiary company",
    "kabushiki gaisha",
    "manufacturer",
    "manufacturing company",
    "industry",
    "international standard industrial classification",
    "activities of head offices",
    "tertiary sector of the economy",
    "dual-listed company",
    "state-owned enterprise",
    "chinese state-owned enterprise",
    "data controller",
    "website",
    "very large online platform",
    "online service provider",
    "technology industry",
    "trade",
    "product distribution",
    "industrial chemistry",
}

_NAME_RULES: list[tuple[str, str]] = [
    (r"\bREIT\b|REAL ESTATE|PROPERT(Y|IES)|LAND\b|REALTY|INMOBILIARIA", "real_estate"),
    (
        (
            r"\bBANK|BANCO|BANCA|BANQUE|BANCORP|FINANCIAL|FINANCE|CAPITAL\b|INSURANCE|ASSURANCE|"
            r"\bLIFE\b|SECURITIES|INVESTMENT|HOLDINGS? BHD|KREDIT|SAVINGS"
        ),
        "fin",
    ),
    (
        r"PHARMA|THERAPEUTICS|BIO(TECH|LOGICS|SCIENCE)?\b|MEDICAL|HEALTH|HOSPITAL|DIAGNOSTIC|LIFE ?SCIENCES",
        "health",
    ),
    (
        r"SEMICONDUCTOR|SOFTWARE|ELECTRONIC|TECHNOLOG|MICRO|SYSTEMS\b|COMPUTER|DIGITAL|DATA\b",
        "tech",
    ),
    (r"TELECOM|TELEKOM|COMMUNICATION|MOBILE|MEDIA|ENTERTAINMENT|BROADCAST", "comm"),
    (r"ELECTRIC|POWER|ENERG(Y|IA)\b|UTILIT|WATER|GAS DISTRIBUTION", "utilities"),
    (r"\bOIL\b|PETRO|GAS\b|ENERGY", "energy"),
    (
        r"STEEL|MINING|MINERALS|METAL|CHEMICAL|CEMENT|GOLD|COPPER|ALUMIN|PAPER|PACKAGING",
        "materials",
    ),
    (r"FOOD|BEVERAGE|BREW|TOBACCO|DAIRY|SUPERMARKET|AGRO", "cons_staples"),
    (
        r"MOTOR|AUTO|RETAIL|HOTEL|RESORT|STORES|FASHION|APPAREL|HOME\b|TRAVEL",
        "cons_disc",
    ),
    (
        (
            r"AIRLINE|AIRPORT|LOGISTICS|RAIL|SHIPPING|MACHINERY|INDUSTR|ENGINEERING|CONSTRUCTION|"
            r"AEROSPACE|DEFEN[CS]E|TRANSPORT|PORT\b|HEAVY"
        ),
        "industrials",
    ),
]
_NAME_COMPILED = [(re.compile(p), s) for p, s in _NAME_RULES]


def load_overrides(path: Path = OVERRIDES_FILE) -> dict[str, str]:
    """CSV columns: key (lei:..., name:... or an ISIN), sector, name (for humans)."""
    if not path.exists():
        return {}
    out: dict[str, str] = {}
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(line for line in f if not line.startswith("#")):
            key, sector = row["key"].strip(), row["sector"].strip()
            if sector not in SECTORS and sector != "other":
                raise ValueError(f"{path.name}: unknown sector {sector!r} for {key}")
            out[key] = sector
            if row.get("name"):
                # Fallback when the id changes (a new LEI, a merged identity).
                out.setdefault(name_key(row["name"]), sector)
    return out


def override_rows(path: Path = OVERRIDES_FILE) -> list[tuple[str, str, str]]:
    """(key, sector, name) of every row of the overrides file."""
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return [
            (r["key"].strip(), r["sector"].strip(), (r.get("name") or "").strip())
            for r in csv.DictReader(line for line in f if not line.startswith("#"))
        ]


def name_key(name: str) -> str:
    return "name~" + re.sub(r"[^A-Z0-9]", "", name.upper())


def score_labels(info: WikiInfo) -> Counter[str]:
    votes: Counter[str] = Counter()
    for kind, weight in (("industry", 2), ("instance", 1)):
        for label in info.get(kind, []):
            low = label.lower()
            if low in _IGNORE or re.fullmatch(r"q\d+", low):
                continue
            for rx, sector in _COMPILED:
                if rx.search(low):
                    votes[sector] += weight
            for rx, sector, bonus in _BOOST:
                if rx.search(low):
                    votes[sector] += bonus
    return votes


def from_name(name: str) -> str | None:
    up = name.upper()
    for rx, sector in _NAME_COMPILED:
        if rx.search(up):
            return sector
    return None


def classify(
    company_id: str,
    name: str,
    isin: str | None,
    info: WikiInfo | None,
    overrides: dict[str, str],
) -> tuple[str, str]:
    """Return (sector, source) where source is override|wikidata|name|none."""
    for key in (company_id, isin, name_key(name)):
        if key and key in overrides:
            return overrides[key], "override"
    if info:
        votes = score_labels(info)
        if votes:
            # Highest vote; ties broken by the order of SECTORS (stable, explicit).
            best = max(votes.items(), key=lambda kv: (kv[1], -SECTORS.index(kv[0])))
            return best[0], "wikidata"
    by_name = from_name(name)
    if by_name:
        return by_name, "name"
    return "other", "none"


def merge_info(*infos: WikiInfo | None) -> WikiInfo | None:
    merged: WikiInfo = {"industry": [], "instance": []}
    for info in infos:
        if not info:
            continue
        for k in ("industry", "instance"):
            for v in info.get(k, []):
                if v not in merged[k]:
                    merged[k].append(v)
    return merged if merged["industry"] or merged["instance"] else None
