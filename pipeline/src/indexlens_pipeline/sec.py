"""Minimal, polite HTTP client for SEC EDGAR with an on-disk cache.

SEC fair-access rules: declare a User-Agent with a contact, stay under
10 requests/second. Set the contact via the SEC_USER_AGENT env variable,
e.g. ``SEC_USER_AGENT="Your Name you@example.com"``.
"""

from __future__ import annotations

import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

_MIN_INTERVAL_S = 0.15  # ~6-7 req/s, comfortably below the SEC limit
_last_request_at = 0.0


def _user_agent() -> str:
    ua = os.environ.get("SEC_USER_AGENT", "").strip()
    if "@" not in ua:
        sys.exit(
            "SEC_USER_AGENT is not set (or has no email). SEC rejects anonymous "
            'clients: export SEC_USER_AGENT="Your Name you@example.com"'
        )
    return ua


def fetch(url: str, retries: int = 3) -> bytes:
    """GET a URL from SEC, rate-limited, with simple retry/backoff."""
    global _last_request_at
    for attempt in range(retries):
        wait = _MIN_INTERVAL_S - (time.monotonic() - _last_request_at)
        if wait > 0:
            time.sleep(wait)
        _last_request_at = time.monotonic()
        req = urllib.request.Request(
            url,
            headers={"User-Agent": _user_agent(), "Accept-Encoding": "identity"},
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            raise
        except urllib.error.URLError:
            if attempt < retries - 1:
                time.sleep(2 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"unreachable: {url}")


def fetch_cached(url: str, path: Path) -> bytes:
    """Return cached bytes if present, otherwise download and store them.

    Filings on EDGAR are immutable once published, so caching forever is safe.
    """
    if path.exists():
        return path.read_bytes()
    data = fetch(url)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(data)
    tmp.replace(path)
    return data
