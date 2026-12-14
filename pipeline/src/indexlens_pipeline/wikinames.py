"""Find companies on Wikidata by name, for holdings that have no ISIN or LEI.

Pre-2019 schedules of investments only print the issuer name. To give those
companies a sector we search Wikidata's full-text index for an item with an
"industry" (P452) statement, preferably in the country the schedule lists the
holding under. A hit without the country filter is accepted only when its
label (or alias) matches the name closely. Results, misses included, are
cached on disk.
"""

from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from collections.abc import Iterable, Mapping
from pathlib import Path

from .config import RAW_DIR
from .sec import offline
from .wikidata import WikiInfo, _query, _user_agent

_API = "https://www.wikidata.org/w/api.php"
CACHE = RAW_DIR / "wikidata" / "names.json"

# Legal forms and filler words that only add noise to a full-text search.
_DROP = re.compile(
    r"(?i)\b(inc|corp|corporation|co|company|ltd|limited|plc|ag|sa|s\.a|se|nv|n\.v|"
    r"spa|s\.p\.a|ab|asa|oyj|as|a/s|bhd|berhad|tbk|pt|pcl|public|jsc|pjsc|oao|ojsc|"
    r"pao|sab|de cv|kgaa|holdings?|group|the|rt|nyrt|tas|as|llc|lp|reit)\b\.?"
)


def search_text(name: str) -> str:
    s = re.sub(r"\(the\)", " ", name, flags=re.IGNORECASE)
    s = _DROP.sub(" ", s)
    s = re.sub(r"[^\w&'.-]+", " ", s)
    return re.sub(r"\s+", " ", s).strip(" .-")


def _squash(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", search_text(s).lower())


def _get(params: dict[str, str]) -> dict[str, object]:
    url = _API + "?" + urllib.parse.urlencode({**params, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": _user_agent()})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data: dict[str, object] = json.load(resp)
                return data
        except Exception:
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))
    return {}


def _search(text: str, country_qid: str | None) -> list[str]:
    q = f"{text} haswbstatement:P452"
    if country_qid:
        q += f" haswbstatement:P17={country_qid}"
    data = _get({"action": "query", "list": "search", "srsearch": q, "srlimit": "3"})
    hits = data.get("query", {})
    assert isinstance(hits, dict)
    return [h["title"] for h in hits.get("search", [])]


def _country_qids() -> dict[str, str]:
    rows = _query("SELECT ?c ?code WHERE { ?c wdt:P297 ?code . ?c wdt:P31 wd:Q6256 . }")
    out = {r["code"]["value"]: r["c"]["value"].rsplit("/", 1)[1] for r in rows}
    out.setdefault("HK", "Q8646")
    out.setdefault("TW", "Q865")
    out.setdefault("MO", "Q14773")
    return out


def _details(qids: list[str]) -> dict[str, dict[str, object]]:
    """Label, aliases, ISINs, industry and instance-of labels per item."""
    values = " ".join(f"wd:{q}" for q in qids)
    rows = _query(f"""
SELECT ?item ?prop ?val ?valLabel WHERE {{
  VALUES ?item {{ {values} }}
  {{ ?item wdt:P452 ?val . BIND("industry" AS ?prop) }}
  UNION {{ ?item wdt:P31 ?val . BIND("instance" AS ?prop) }}
  UNION {{ ?item wdt:P946 ?val . BIND("isin" AS ?prop) }}
  UNION {{ ?item rdfs:label ?val . FILTER(LANG(?val) = "en") BIND("label" AS ?prop) }}
  UNION {{ ?item skos:altLabel ?val . FILTER(LANG(?val) = "en") BIND("alias" AS ?prop) }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
}}""")
    out: dict[str, dict[str, list[str]]] = {}
    for r in rows:
        q = r["item"]["value"].rsplit("/", 1)[1]
        prop = r["prop"]["value"]
        v = (
            r["valLabel"]["value"]
            if prop in ("industry", "instance")
            else r["val"]["value"]
        )
        d = out.setdefault(
            q, {"industry": [], "instance": [], "isin": [], "label": [], "alias": []}
        )
        if v not in d[prop]:
            d[prop].append(v)
    return {q: dict(d) for q, d in out.items()}


# ISIN prefixes that fit a company of each market: its own, plus offshore
# holding domiciles and US-listed ADRs.
_OFFSHORE = {"US", "KY", "BM", "VG", "JE", "GG", "IM", "IE", "LU", "NL", "GB", "CY", "MU", "PA"}


def plausible(name: str, cc: str, hit: Mapping[str, object], same_name: bool = False) -> bool:
    """Reject a search hit that names another company (or no company).

    - its ISINs, if any, must fit the country the holding is listed under
      (South Africa's PPC is not Greece's Public Power Corporation);
    - with `same_name`, its label or an alias must also carry the name: all
      the distinctive words of one inside the other, short names (KT&G, LG)
      exactly. Not for old names, whose item is often under the new name.
    """
    isins = [str(x) for x in hit.get("isin", []) or []]  # type: ignore[union-attr]
    if isins and cc not in ("", "XX"):
        ok = {cc, *_OFFSHORE} | ({"HK", "CN"} if cc in ("HK", "CN") else set())
        if not any(i[:2] in ok for i in isins):
            return False
    if not same_name:
        return True
    labels = [str(x) for x in [*(hit.get("label") or []), *(hit.get("alias") or [])]]  # type: ignore[misc]
    if not labels:
        return True
    own = _squash(name)
    words = set(re.findall(r"[a-z0-9]+", search_text(name).lower()))
    for label in labels:
        theirs = _squash(label)
        if not own or not theirs:
            continue
        if own == theirs:
            return True
        if len(own) <= 4 or len(theirs) <= 4:
            continue  # short names must match exactly
        lw = set(re.findall(r"[a-z0-9]+", search_text(label).lower()))
        if words and lw and (words <= lw or lw <= words):
            return True
    return False


def _cache_key(name: str, cc: str) -> str:
    return f"{cc}|{name}"


def lookup(names: Iterable[tuple[str, str]]) -> dict[str, WikiInfo]:
    """(name, ISO country) pairs -> industry info keyed by "country|name".

    The returned info also carries "isin" (ISINs of the matched item) and
    "qid", so callers can link a renamed company to its current identity.
    """
    names = list(dict.fromkeys(names))
    cache: dict[str, dict[str, object] | None] = {}
    if CACHE.exists():
        cache = json.loads(CACHE.read_text())
    todo = [(n, c) for n, c in names if _cache_key(n, c) not in cache]
    if todo and offline():
        print(f"[wikinames] offline: {len(todo)} names not searched")
        todo = []
    if todo:
        countries = _country_qids()
        found: dict[str, list[str]] = {}
        for k, (name, cc) in enumerate(todo):
            text = search_text(name)
            if len(text) < 2:
                cache[_cache_key(name, cc)] = None
                continue
            hits = _search(text, countries.get(cc))
            strict = False
            if not hits:
                hits, strict = _search(text, None), True
            found[_cache_key(name, cc)] = hits[:1] + (["strict"] if strict else [])
            time.sleep(0.1)
            if k % 200 == 199:
                print(f"[wikinames] searched {k + 1}/{len(todo)}")
        qids = sorted({h[0] for h in found.values() if h})
        details: dict[str, dict[str, object]] = {}
        for i in range(0, len(qids), 100):
            details.update(_details(qids[i : i + 100]))
            time.sleep(1)
        for key, hits in found.items():
            if not hits or hits[0] not in details:
                cache[key] = None
                continue
            d = details[hits[0]]
            if "strict" in hits:
                cc = key.split("|", 1)[0]
                # Found without the country filter: only with an ISIN that
                # fits the market, never on the name alone.
                if not any(str(i)[:2] in {cc, *_OFFSHORE} for i in d.get("isin", [])):  # type: ignore[union-attr]
                    cache[key] = None
                    continue
            cache[key] = {"qid": hits[0], **d}
        Path(CACHE).parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_text(json.dumps(cache))
        print(f"[wikinames] looked up {len(todo)} names")

    out: dict[str, WikiInfo] = {}
    rejected = 0
    for name, cc in names:
        hit = cache.get(_cache_key(name, cc))
        if not hit:
            continue
        if not plausible(name, cc, hit):
            rejected += 1
            continue
        out[_cache_key(name, cc)] = {
            "industry": list(hit.get("industry", [])),  # type: ignore[arg-type]
            "instance": list(hit.get("instance", [])),  # type: ignore[arg-type]
            "isin": list(hit.get("isin", [])),  # type: ignore[arg-type]
            "qid": [str(hit["qid"])],
            "label": [str(x) for x in hit.get("label", []) or []],  # type: ignore[union-attr]
            "alias": [str(x) for x in hit.get("alias", []) or []],  # type: ignore[union-attr]
        }
    if rejected:
        print(f"[wikinames] {rejected} search hits rejected: another company or country")
    return out
