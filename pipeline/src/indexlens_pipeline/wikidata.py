"""Look up companies on Wikidata (by ISIN and LEI) for industry information.

Returns, per lookup key (ISIN or LEI), the English labels of:
  - P452 "industry"
  - P31  "instance of" (e.g. "bank", "real estate investment trust")
Wikidata is CC0. Results are cached on disk; pass refresh=True to refetch.
"""

from __future__ import annotations

import json
import os
import sys
import time
from datetime import date, timedelta
import urllib.parse
import urllib.request
from collections.abc import Iterable
from pathlib import Path

from .config import RAW_DIR
from .sec import offline

_ENDPOINT = "https://query.wikidata.org/sparql"
CACHE = RAW_DIR / "wikidata" / "industries.json"
_BATCH = 150
# Codes Wikidata did not know are asked again after this many days.
RETRY_DAYS = 180

WikiInfo = dict[str, list[str]]  # {"industry": [...], "instance": [...]}


def _user_agent() -> str:
    contact = os.environ.get("SEC_USER_AGENT", "").strip()
    if "@" not in contact:
        sys.exit(
            "Set SEC_USER_AGENT (contact is also required by the Wikidata query service)"
        )
    email = contact.split()[-1]
    return f"indexlens-pipeline/0.1 ({email})"


def _query(sparql: str) -> list[dict[str, dict[str, str]]]:
    # POST: batched VALUES lists are too long for a GET URL.
    body = urllib.parse.urlencode({"query": sparql, "format": "json"}).encode()
    req = urllib.request.Request(
        _ENDPOINT,
        data=body,
        headers={
            "User-Agent": _user_agent(),
            "Accept": "application/sparql-results+json",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.load(resp)["results"]["bindings"]
        except Exception:
            if attempt == 3:
                raise
            time.sleep(5 * (attempt + 1))
    return []


def _batch_query(isins: list[str], leis: list[str]) -> dict[str, WikiInfo]:
    def values(xs: list[str]) -> str:
        return " ".join(f'"{x}"' for x in xs) or '"__none__"'

    sparql = f"""
SELECT ?key ?prop ?valLabel WHERE {{
  {{ VALUES ?key {{ {values(isins)} }} ?item wdt:P946 ?key . }}
  UNION
  {{ VALUES ?key {{ {values(leis)} }} ?item wdt:P1278 ?key . }}
  {{ ?item wdt:P452 ?val . BIND("industry" AS ?prop) }}
  UNION
  {{ ?item wdt:P31 ?val . BIND("instance" AS ?prop) }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en". }}
}}"""
    out: dict[str, WikiInfo] = {}
    for b in _query(sparql):
        key = b["key"]["value"]
        prop = b["prop"]["value"]
        label = b["valLabel"]["value"]
        info = out.setdefault(key, {"industry": [], "instance": []})
        if label not in info[prop]:
            info[prop].append(label)
    return out


def lookup(
    keys: Iterable[tuple[str | None, str | None]], refresh: bool = False
) -> dict[str, WikiInfo]:
    """keys: (isin, lei) pairs. Returns info keyed by ISIN and/or LEI."""
    cache: dict[str, WikiInfo] = {}
    asked: dict[str, str] = {}  # code -> date asked
    if CACHE.exists() and not refresh:
        data = json.loads(CACHE.read_text())
        cache = data["found"]
        # first cache format: a plain list, from the first run (December 2026)
        asked = data["asked"] if isinstance(data["asked"], dict) else dict.fromkeys(data["asked"], "2026-12-13")
    today = date.today().isoformat()
    stale = (date.today() - timedelta(days=RETRY_DAYS)).isoformat()

    def due(code: str) -> bool:
        return code not in asked or (code not in cache and asked[code] < stale)

    todo_isin: list[str] = []
    todo_lei: list[str] = []
    if not offline():
        for isin, lei in keys:
            if isin and due(isin):
                todo_isin.append(isin)
                asked[isin] = today
            if lei and due(lei):
                todo_lei.append(lei)
                asked[lei] = today

    total = max(len(todo_isin), len(todo_lei))
    for k in range(0, total, _BATCH):
        cache.update(_batch_query(todo_isin[k : k + _BATCH], todo_lei[k : k + _BATCH]))
        time.sleep(1)
    if total:
        print(f"[wikidata] queried {len(todo_isin)} ISINs, {len(todo_lei)} LEIs")

    Path(CACHE).parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps({"found": cache, "asked": dict(sorted(asked.items()))}))
    return cache
