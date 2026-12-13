# indexlens-pipeline

Builds the JSON files that the [Index Lens](../README.md) site reads, starting
from the iShares ETFs' public filings on SEC EDGAR (N-PORT, N-Q, N-CSR), plus
Wikidata and Wikipedia for company facts.

```bash
export SEC_USER_AGENT="your-project-name you@example.com"   # required by the SEC
uv run python -m indexlens_pipeline.update   # writes ../site/public/data/
uv run pytest
```

| Module | Role |
|---|---|
| `discover.py`, `fetch.py`, `sec.py` | find and download the filings (rate-limited, cached in `../data/raw/`) |
| `parse.py` | N-PORT XML → holdings |
| `legacy.py` | pre-2019 N-Q / N-CSR HTML schedules → holdings |
| `build.py` | company identity (LEI, ISIN, names), weights, splits, returns |
| `countries.py`, `sectors.py` | market country and 11-sector classification |
| `wikidata.py`, `wikinames.py`, `about.py` | renames, sectors and company panels from Wikidata / Wikipedia |
| `update.py` | runs everything and writes the site data |
