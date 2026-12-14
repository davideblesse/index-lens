"""Short company descriptions for the site: Wikipedia intro + a few Wikidata facts.

Each company in the published panels is matched to a Wikidata item (by ISIN,
then LEI, then the name search cached by `wikinames`). For that item we keep:
  - the Italian and English Wikipedia titles and the first sentences of the
    article (Wikipedia text is CC BY-SA: the site shows it with a link back);
  - the Wikidata short description, inception year, headquarters, website and
    the latest employee count (Wikidata is CC0).

Output: site/public/data/about/NN.json, sharded by a hash of the company id
(the site loads only the shard of the company being looked at).

Run on its own with `python -m indexlens_pipeline.about` (uses the panels already
in site/public/data), or as the last step of `indexlens_pipeline.update`.
"""

from __future__ import annotations

import json
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from . import wikinames
from .config import FUNDS, OUT_DIR, RAW_DIR
from .sec import offline
from .wikidata import _query, _user_agent

SHARDS = 32
_CACHE_DIR = RAW_DIR / "wikidata"
_KEYS = _CACHE_DIR / "about_keys.json"  # "isin:X" / "lei:X" -> qid | None
_ITEMS = _CACHE_DIR / "about_items.json"  # qid -> facts
_LANGS = ("it", "en")
_SENTENCES = 3
_VERSION = 2  # bump when _item_facts collects new fields
_MAX_CHARS = 600


def shard_of(company_id: str) -> int:
    """Same hash as the site (aboutShard in site/src/lib/data.ts)."""
    h = 0
    for ch in company_id:
        for unit in _utf16_units(ch):
            h = (h * 31 + unit) & 0xFFFFFFFF
    return h % SHARDS


def _utf16_units(ch: str) -> list[int]:
    b = ch.encode("utf-16-le")
    return [int.from_bytes(b[k : k + 2], "little") for k in range(0, len(b), 2)]


def _load(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text()) if path.exists() else {}


def _save(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False))


def _resolve_keys(keys: list[str], cache: dict[str, str | None]) -> None:
    """ISIN / LEI -> Wikidata item, 150 at a time."""
    todo = [] if offline() else [k for k in keys if k not in cache]
    for i in range(0, len(todo), 150):
        batch = todo[i : i + 150]
        isins = " ".join(f'"{k[5:]}"' for k in batch if k.startswith("isin:"))
        leis = " ".join(f'"{k[4:]}"' for k in batch if k.startswith("lei:"))
        sparql = f"""
SELECT ?key ?item WHERE {{
  {{ VALUES ?v {{ {isins or '"__none__"'} }} ?item wdt:P946 ?v . BIND(CONCAT("isin:", ?v) AS ?key) }}
  UNION
  {{ VALUES ?v {{ {leis or '"__none__"'} }} ?item wdt:P1278 ?v . BIND(CONCAT("lei:", ?v) AS ?key) }}
}}"""
        found: dict[str, set[str]] = {}
        for b in _query(sparql):
            found.setdefault(b["key"]["value"], set()).add(
                b["item"]["value"].rsplit("/", 1)[-1]
            )
        for k in batch:
            items = found.get(k, set())
            # Several items for one code: ambiguous, better nothing than wrong.
            cache[k] = items.pop() if len(items) == 1 else None
        time.sleep(1)
    if todo:
        print(f"[about] looked up {len(todo)} ISIN/LEI codes on Wikidata")


def _item_facts(qids: list[str], cache: dict[str, Any]) -> None:
    # Entries from an older version of this query are fetched again.
    todo = [q for q in qids if cache.get(q, {}).get("v") != _VERSION]
    if offline():
        todo = []
    for i in range(0, len(todo), 80):
        batch = todo[i : i + 80]
        values = " ".join(f"wd:{q}" for q in batch)
        rows = _query(f"""
SELECT ?item ?itT ?enT ?dIt ?dEn (MIN(YEAR(?inc)) AS ?founded)
       (SAMPLE(?hqIt) AS ?hqit) (SAMPLE(?hqEn) AS ?hqen) (GROUP_CONCAT(DISTINCT STR(?web); separator=" ") AS ?w) WHERE {{
  VALUES ?item {{ {values} }}
  OPTIONAL {{ ?a1 schema:about ?item; schema:isPartOf <https://it.wikipedia.org/>; schema:name ?itT }}
  OPTIONAL {{ ?a2 schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?enT }}
  OPTIONAL {{ ?item schema:description ?dIt FILTER(LANG(?dIt) = "it") }}
  OPTIONAL {{ ?item schema:description ?dEn FILTER(LANG(?dEn) = "en") }}
  OPTIONAL {{ ?item wdt:P571 ?inc }}
  OPTIONAL {{ ?item wdt:P159 ?hq .
             OPTIONAL {{ ?hq rdfs:label ?hqIt FILTER(LANG(?hqIt) = "it") }}
             OPTIONAL {{ ?hq rdfs:label ?hqEn FILTER(LANG(?hqEn) = "en") }} }}
  OPTIONAL {{ ?item wdt:P856 ?web }}
}} GROUP BY ?item ?itT ?enT ?dIt ?dEn""")
        for b in rows:
            q = b["item"]["value"].rsplit("/", 1)[-1]
            v = {k: x["value"] for k, x in b.items()}
            facts: dict[str, Any] = {}
            for lang in _LANGS:
                if f"{lang}T" in v:
                    facts[f"title_{lang}"] = v[f"{lang}T"]
                if f"d{lang.capitalize()}" in v:
                    facts[f"desc_{lang}"] = v[f"d{lang.capitalize()}"]
                if f"hq{lang}" in v:
                    facts[f"hq_{lang}"] = v[f"hq{lang}"]
            if "founded" in v and v["founded"].lstrip("-").isdigit():
                facts["founded"] = int(v["founded"])
            if v.get("w"):
                facts["web"] = _main_site(v["w"].split())
            cache.setdefault(q, {}).update(facts)
        # Latest employee count (the statement with the most recent date).
        for b in _query(f"""
SELECT ?item ?n ?date WHERE {{
  VALUES ?item {{ {values} }}
  ?item p:P1128 ?st . ?st ps:P1128 ?n . OPTIONAL {{ ?st pq:P585 ?date }}
}}"""):
            q = b["item"]["value"].rsplit("/", 1)[-1]
            date = b.get("date", {}).get("value", "")
            if not re.match(r"\d{4}-", date):
                date = ""  # missing or "unknown value" (a blank node, not a date)
            try:
                n = int(float(b["n"]["value"]))
            except ValueError:
                continue
            facts = cache.setdefault(q, {})
            if n > 0 and date >= facts.get("employees_date", ""):
                facts["employees"], facts["employees_date"] = n, date
        # SEC filer id (links to the annual reports) and current listings.
        for b in _query(f"""
SELECT ?item ?cik ?exLabel ?ticker WHERE {{
  VALUES ?item {{ {values} }}
  {{ ?item wdt:P5531 ?cik }}
  UNION
  {{ ?item p:P414 ?st . ?st ps:P414 ?ex ; pq:P249 ?ticker .
     FILTER NOT EXISTS {{ ?st pq:P582 ?end }}
     ?ex rdfs:label ?exLabel FILTER(LANG(?exLabel) = "en") }}
}}"""):
            q = b["item"]["value"].rsplit("/", 1)[-1]
            facts = cache.setdefault(q, {})
            if "cik" in b:
                facts.setdefault("cik", b["cik"]["value"].lstrip("0"))
            elif "ticker" in b:
                listing = [b["exLabel"]["value"], b["ticker"]["value"]]
                listings = facts.setdefault("listings", [])
                if listing not in listings:
                    listings.append(listing)
        for q in batch:
            cache.setdefault(q, {})["v"] = _VERSION
        time.sleep(1)
        if (i // 80) % 10 == 9:
            print(f"[about] Wikidata facts {i + len(batch)}/{len(todo)}")


# Words too common in company names to tell two companies apart.
_GENERIC = {
    "china",
    "chinese",
    "group",
    "holding",
    "holdings",
    "company",
    "companies",
    "co",
    "corp",
    "corporation",
    "limited",
    "ltd",
    "inc",
    "plc",
    "international",
    "national",
    "industries",
    "industrial",
    "bank",
    "banco",
    "the",
    "and",
    "of",
    "de",
    "del",
    "la",
    "le",
    "les",
    "sa",
    "ag",
    "nv",
    "se",
    "spa",
    "ab",
    "asa",
    "tbk",
    "bhd",
    "berhad",
    "pcl",
    "public",
    "first",
    "new",
    "global",
    "investment",
    "investments",
    "development",
    "technology",
    "technologies",
    "energy",
    "power",
    "financial",
    "services",
    "hong",
    "kong",
}


# Letters that NFKD does not split into a base letter and an accent; ø/æ are
# written either way in English ("Orsted" / "Oersted"), so both are kept.
_LETTERS = [
    str.maketrans(
        {"ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "ß": "ss", "ł": "l", "Ł": "L"}
    ),
    str.maketrans(
        {"ø": "oe", "Ø": "OE", "æ": "a", "Æ": "A", "ß": "ss", "ł": "l", "Ł": "L"}
    ),
]


def _words(s: str) -> set[str]:
    # Fold accents first: "Nestlé" and "NESTLE" are the same word.
    plain = " ".join(
        unicodedata.normalize("NFKD", s.translate(t))
        .encode("ascii", "ignore")
        .decode()
        .lower()
        for t in _LETTERS
    )
    return {w for w in re.findall(r"[a-z0-9]{3,}", plain) if w not in _GENERIC}


# Nationality adjectives in Wikidata descriptions ("Japanese video game
# developer"), to catch a name search that landed in the wrong country.
_NATIONALITY = {
    "american": "US", "argentine": "AR", "australian": "AU", "austrian": "AT",
    "belgian": "BE", "brazilian": "BR", "british": "GB", "canadian": "CA",
    "chilean": "CL", "chinese": "CN", "colombian": "CO", "czech": "CZ",
    "danish": "DK", "dutch": "NL", "egyptian": "EG", "emirati": "AE",
    "finnish": "FI", "french": "FR", "german": "DE", "greek": "GR",
    "hungarian": "HU", "indian": "IN", "indonesian": "ID", "irish": "IE",
    "israeli": "IL", "italian": "IT", "japanese": "JP", "korean": "KR",
    "kuwaiti": "KW", "malaysian": "MY", "mexican": "MX", "norwegian": "NO",
    "peruvian": "PE", "philippine": "PH", "filipino": "PH", "polish": "PL",
    "portuguese": "PT", "qatari": "QA", "russian": "RU", "saudi": "SA",
    "singaporean": "SG", "spanish": "ES", "swedish": "SE", "swiss": "CH",
    "taiwanese": "TW", "thai": "TH", "turkish": "TR", "hong kong": "HK",
    "new zealand": "NZ", "south african": "ZA",
}
_SAME_MARKET = {"CN": {"HK"}, "HK": {"CN"}}


def _right_country(cc: str, desc: str) -> bool:
    """False when the description names only other countries' nationalities."""
    low = desc.lower()
    found = {
        code
        for adj, code in _NATIONALITY.items()
        if re.search(rf"\b{adj}\b", low)
    }
    if "south korean" in low:
        found.add("KR")
    return not found or cc in found or bool(found & _SAME_MARKET.get(cc, set()))


# Wikidata "instance of" an organisation that is not a listed company.
_NOT_A_COMPANY = re.compile(
    r"(?i)institut|universit|research|think tank|non-?profit|foundation|"
    r"government|ministry|political|museum|school|charity|health network"
)


def _same_company(name: str, seen: str) -> bool:
    """False when the article clearly names something else (a wrong ISIN on
    Wikidata, a bad name search). Names with only generic words pass."""
    own = _words(name)
    return not own or bool(own & _words(seen))


def _main_site(urls: list[str]) -> str:
    """The company's main site among several (e.g. apple.com over apple.com/tw/)."""

    def rank(u: str) -> tuple[int, int, int]:
        parts = urllib.parse.urlsplit(u)
        return (parts.scheme != "https", len(parts.path.strip("/")), len(u))

    return min(urls, key=rank)


_NON_LATIN = (
    "\u0370-\u03ff\u0400-\u04ff\u0590-\u06ff\u0900-\u0dff"
    "\u0e00-\u0e7f\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff"
)
# Parentheses to drop from an intro: pronunciations, native-script names,
# and what is left of them once Wikipedia's markup is stripped ("(, en-VID-ee-ə)", "()").
_DROP_PARENS = re.compile(
    r"\s*\((?:"
    r"[^()]*\b(?:pronuncia|pronunciation|IPA|listen|ascolta)\b[^()]*"
    rf"|[^()]*[{_NON_LATIN}][^()]*"
    r"|\s*[,;:][^()]*"
    r"|[\s\W]*"
    r")\)"
)


def _clean_extract(text: str) -> str:
    # Square brackets in a plain-text intro are pronunciations ("[ɛnˈvɪdiə]").
    text = re.sub(r"\s*\[[^\[\]]{0,60}\]", "", text)
    while True:
        cleaned = _DROP_PARENS.sub("", text)
        if cleaned == text:
            break
        text = cleaned
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > _MAX_CHARS:
        cut = text[:_MAX_CHARS]
        text = cut[: cut.rfind(". ") + 1] or cut.rstrip() + "…"
    return text


def _extracts(lang: str, titles: list[str], cache: dict[str, str | None]) -> None:
    """First sentences of Wikipedia articles, 20 titles per request."""
    todo = [] if offline() else [t for t in titles if t not in cache]
    api = f"https://{lang}.wikipedia.org/w/api.php"
    for i in range(0, len(todo), 20):
        batch = todo[i : i + 20]
        params = {
            "action": "query",
            "prop": "extracts",
            "exintro": "1",
            "explaintext": "1",
            "exsentences": str(_SENTENCES),
            "exlimit": "20",
            "redirects": "1",
            "titles": "|".join(batch),
            "format": "json",
            "formatversion": "2",
        }
        req = urllib.request.Request(
            api + "?" + urllib.parse.urlencode(params),
            headers={"User-Agent": _user_agent()},
        )
        data: dict[str, Any] = {}
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    data = json.load(resp)
                break
            except Exception:
                if attempt == 3:
                    raise
                time.sleep(3 * (attempt + 1))
        query = data.get("query", {})
        # Map normalized / redirected titles back to what we asked for.
        back: dict[str, str] = {t: t for t in batch}
        for step in ("normalized", "redirects"):
            for m in query.get(step, []):
                back[str(m["to"])] = back.get(str(m["from"])) or str(m["from"])
        for page in query.get("pages", []):
            asked = back.get(page.get("title", ""))
            if asked:
                text = _clean_extract(page.get("extract") or "")
                cache[asked] = text or None
        for t in batch:
            cache.setdefault(t, None)
        time.sleep(0.5)
        if (i // 20) % 25 == 24:
            print(f"[about] {lang}.wikipedia {i + len(batch)}/{len(todo)}")


def build(out_dir: Path = OUT_DIR) -> None:
    companies: dict[str, dict[str, Any]] = {}
    for fund in FUNDS:
        path = out_dir / f"{fund.id}.json"
        if path.exists():
            for c in json.loads(path.read_text())["companies"]:
                companies.setdefault(c["id"], c)
    if not companies:
        print("[about] no panels found: nothing to do")
        return

    keys_cache: dict[str, str | None] = _load(_KEYS)
    codes: dict[str, list[str]] = {}
    for cid, c in companies.items():
        codes[cid] = [f"isin:{c['isin']}"] if c.get("isin") else []
        if cid.startswith("lei:") and len(cid) == 24:
            codes[cid].append(cid)
    _resolve_keys(sorted({k for ks in codes.values() for k in ks}), keys_cache)
    _save(_KEYS, keys_cache)

    qid_of: dict[str, str] = {}
    for cid in companies:
        qid = next((q for k in codes[cid] if (q := keys_cache.get(k))), None)
        if qid:
            qid_of[cid] = qid
    # The rest (many emerging-market companies have no ISIN on Wikidata):
    # full-text search by name and country, the same used for old names.
    missing = {
        cid: (c["name"], c["country"])
        for cid, c in companies.items()
        if cid not in qid_of
    }
    found = wikinames.lookup(sorted(set(missing.values())))
    by_name = 0
    searched: set[str] = set()  # matched by name: checked harder below
    for cid, (name, cc) in missing.items():
        hit = found.get(f"{cc}|{name}")
        # The item may list another ISIN of the same company (its ADR, or the
        # code before a rename), so it is checked by name, not by ISIN.
        if not hit or not wikinames.plausible(name, cc, dict(hit), same_name=True):
            continue
        if any(_NOT_A_COMPANY.search(x) for x in hit.get("instance", [])):
            continue
        qid_of[cid] = hit["qid"][0]
        searched.add(cid)
        by_name += 1
    print(f"[about] {by_name} companies matched by name search")

    items: dict[str, Any] = _load(_ITEMS)
    qids = sorted(set(qid_of.values()))
    for i in range(0, len(qids), 400):  # save as we go: the whole run is long
        _item_facts(qids[i : i + 400], items)
        _save(_ITEMS, items)

    extracts: dict[str, dict[str, str | None]] = {}
    for lang in _LANGS:
        path = _CACHE_DIR / f"wikipedia_{lang}.json"
        cache: dict[str, str | None] = _load(path)
        titles = sorted(
            {
                items[q][f"title_{lang}"]
                for q in qid_of.values()
                if f"title_{lang}" in items.get(q, {})
            }
        )
        for i in range(0, len(titles), 400):
            _extracts(lang, titles[i : i + 400], cache)
            _save(path, cache)
        extracts[lang] = cache

    shards: list[dict[str, Any]] = [{} for _ in range(SHARDS)]
    with_text = rejected = 0
    for cid, qid in qid_of.items():
        it = items.get(qid, {})
        # Only an article about something else is a wrong match; an item with
        # no article (just a short description and facts) is kept.
        has_article = any(it.get(f"title_{lang}") for lang in _LANGS)
        seen = " ".join(
            [str(it.get(f"title_{lang}", "")) for lang in _LANGS]
            + [
                str(extracts[lang].get(it.get(f"title_{lang}", "")) or "")[:300]
                for lang in _LANGS
            ]
            + [str(it.get(f"desc_{lang}", "")) for lang in _LANGS]
        )
        if has_article and not _same_company(companies[cid]["name"], seen):
            rejected += 1
            continue
        if cid in searched and not _right_country(
            companies[cid]["country"], str(it.get("desc_en", ""))
        ):
            rejected += 1
            continue
        entry: dict[str, Any] = {"qid": qid}
        for lang in _LANGS:
            title = it.get(f"title_{lang}")
            raw = extracts[lang].get(title) if title else None
            text = _clean_extract(raw) if raw else None
            if title and text:
                entry[lang] = {"t": title, "x": text}
        desc = {lang: it[f"desc_{lang}"] for lang in _LANGS if f"desc_{lang}" in it}
        hq = {lang: it[f"hq_{lang}"] for lang in _LANGS if f"hq_{lang}" in it}
        if desc:
            entry["d"] = desc
        if hq:
            entry["hq"] = hq
        for k in ("founded", "web", "cik"):
            if k in it:
                entry[k] = it[k]
        # A head count below 50 is a data error for an index company (Telstra
        # "3"); one older than ten years says little about the company today.
        emp_year = it.get("employees_date", "")[:4]
        if it.get("employees", 0) >= 50 and (not emp_year or emp_year >= "2016"):
            entry["employees"] = it["employees"]
        if it.get("listings"):
            entry["listings"] = it["listings"][:3]
        if "employees" in entry and re.match(r"\d{4}-", it.get("employees_date", "")):
            entry["employeesYear"] = int(it["employees_date"][:4])
        if len(entry) == 1:
            continue
        with_text += any(lang in entry for lang in _LANGS)
        shards[shard_of(cid)][cid] = entry

    target = out_dir / "about"
    target.mkdir(parents=True, exist_ok=True)
    for n, shard in enumerate(shards):
        (target / f"{n:02d}.json").write_text(
            json.dumps(shard, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        )
    total = sum(len(s) for s in shards)
    print(f"[about] {rejected} matches dropped: the article names another company")
    print(
        f"[about] {len(companies)} companies: {len(qid_of)} on Wikidata, "
        f"{total} with a description ({with_text} with Wikipedia text)"
    )


if __name__ == "__main__":
    build()
