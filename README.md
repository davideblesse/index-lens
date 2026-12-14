# Index Lens

**Inside the indexes, company by company.** · *Dentro gli indici, azienda per azienda.*

A free, open-source website that opens up three of the most widely held global
stock indexes (MSCI World, MSCI Emerging Markets and MSCI ACWI) and shows
**every company inside them**, how their weights changed **quarter by quarter
since 2006**, and how any slice of the index you can think of ("no US", "only the
top 10", "Taiwan tech") would have performed.

Everything is rebuilt from **public SEC filings** of the iShares ETFs that track
those indexes. There is no paid data, no scraping of market-data vendors and no
server: it is a static site.

**→ [davideblesse.github.io/index-lens](https://davideblesse.github.io/index-lens/)** (Italian and English)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/explorer-dark.png">
  <img src="docs/screenshots/explorer.png" alt="Index Lens: the MSCI World map with Nvidia's panel open">
</picture>

---

## What you can do

### Explore every company, then click one
A zoomable treemap of the whole index, grouped by country or by sector. Click a
company and a resizable side panel opens with its weight, rank, price history,
a short Wikipedia introduction (quoted with attribution) and links to its
website, its **SEC financial statements** on EDGAR, Wikipedia and Wikidata.
Drag the time slider to see the index as it was in any quarter since 2006.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/company-panel-dark.png">
  <img src="docs/screenshots/company-panel.png" alt="Company panel with Wikipedia quote, facts and links">
</picture>

### Build your own aggregate
Pick countries, sectors or the top N companies and compare that group with the
whole index: weight over time, annualised price return, and how much of the
index's return it contributed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/aggregates-dark.png">
  <img src="docs/screenshots/aggregates.png" alt="Custom aggregate compared with the whole index">
</picture>

### Search, filter and export all the companies
Every constituent in one table: search by name or ISIN, filter by country,
sector and size, see new entries and companies that left the index, sort by
weight or price change, and download the filtered list as CSV.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/table-dark.png">
  <img src="docs/screenshots/table.png" alt="Searchable table of all companies">
</picture>

### Light and dark, desktop and mobile

The site follows your system theme (or pick one), and works down to phone size.
The screenshots in this README follow your GitHub theme too.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/sectors-dark.png">
    <img src="docs/screenshots/sectors.png" alt="MSCI ACWI map grouped by sector, then country" width="64%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/mobile-dark.png">
    <img src="docs/screenshots/mobile.png" alt="Mobile layout" width="30%">
  </picture>
</p>

---

## Where the data comes from

| | Index | Fund tracked | History |
|---|---|---|---|
| 🌍 | MSCI World | iShares MSCI World ETF (URTH) | since 2012 |
| 🌏 | MSCI Emerging Markets | iShares MSCI Emerging Markets ETF (EEM) | since 2006 |
| 🌐 | MSCI ACWI | iShares MSCI ACWI ETF (ACWI) | since 2008 |

The official index composition is a paid product. U.S. funds, however, must file
their **complete holdings** with the SEC every quarter, and those filings are
public on [EDGAR](https://www.sec.gov/edgar):

- **Form N-PORT** (late 2019 → today): structured XML with ISIN, LEI, shares,
  value and the fund's **monthly total returns**.
- **Form N-Q and N-CSR** (2006 → 2019): HTML schedules of investments, parsed
  line by line. Every quarter is checked: the parsed lines must add up to the
  total stated in the filing.

On top of that:

- **Wikidata** (CC0) for company descriptions, founding year, headquarters,
  employees, website, stock listings and SEC CIK, and as one of the inputs of the
  sector classification;
- **Wikipedia** (CC BY-SA 4.0) for the short introductions in the company panel,
  always quoted with the article title, a link and the license.

### How the numbers are built

- **Weights:** equities only (no cash, futures or FX), rescaled to 100%. Share
  classes of the same company (Alphabet A + C, Samsung common + preferred) are
  merged by **LEI** (an ISIN filed under different LEIs keeps the one it is
  seen with most). ISIN, name and Wikidata aliases connect companies across
  renames, new holding companies and the 2019 switch from HTML filings to
  N-PORT. ADRs, depositary receipts and listed units count as shares.
- **Countries:** the filing gives the *legal domicile* (Cayman Islands, Bermuda,
  Netherlands…). Index Lens infers the market country from the listing currency,
  plus a short list of manual fixes. For example Nu Holdings is counted in
  Brazil, not the Cayman Islands. The country is kept quarter by quarter
  (Linde: Germany, then Ireland, then the US).
- **Sectors:** GICS is proprietary, so Index Lens uses its own 11-sector
  classification derived from Wikidata industries, name rules and about 650
  manual overrides ([`pipeline/sector_overrides.csv`](pipeline/sector_overrides.csv)).
- **Index performance:** the monthly total returns each fund reports on N-PORT
  (dividends reinvested, net of fees, USD), from late 2019.
- **Company and aggregate price changes:** rebuilt from quarter-end holdings
  (position value ÷ shares), with automatic **split detection** (a split seen
  clearly in one fund is applied to the others). They cover the whole history
  but are price-only (no dividends). Quarters where a split cannot be told from
  a crash are left unknown rather than guessed.

### Known limits

- An ETF tracks its index but is not the index. Small weight differences and
  sampling are possible, especially for ACWI.
- Holdings are quarterly and published about 60 days after quarter end, so the
  site is always a little behind.
- Pre-2019 filings carry only company names. A few links across years may be
  missing or imprecise.
- Sectors and countries are Index Lens's own approximations, not MSCI's.
- A company's return in the quarter it leaves the index is unknown (the fund
  no longer holds it), so rebuilt returns of small-company groups can be
  slightly optimistic.

The [Method page](https://davideblesse.github.io/index-lens/en/method/) explains
all of this in detail.

---

## Project layout

```
pipeline/   Python: downloads SEC filings, builds the JSON the site reads
site/       Next.js static site (TypeScript, React, d3)
  public/data/   generated data (committed, so the site builds without the pipeline)
.github/workflows/pages.yml   builds site/ and deploys it to GitHub Pages
```

## Run it locally

**Site** (Node 20+):

```bash
cd site
npm ci
npm run dev        # http://localhost:3000
npm run build      # static export in site/out/
```

**Pipeline** (Python 3.12+, [uv](https://docs.astral.sh/uv/)):

```bash
cd pipeline
# The SEC asks automated clients to identify themselves with a contact email.
export SEC_USER_AGENT="your-project-name you@example.com"
uv run python -m indexlens_pipeline.update   # refreshes site/public/data/
INDEXLENS_OFFLINE=1 uv run python -m indexlens_pipeline.update   # rebuild from the local cache only
uv run pytest
```

The first run downloads every quarterly filing since 2006 (a few hundred MB,
cached in `data/raw/`, which is gitignored). Later runs only fetch what is new.
Please keep within the [SEC's fair-access policy](https://www.sec.gov/os/accessing-edgar-data)
(the pipeline already rate-limits itself).

## Deploying your own copy

Fork the repo, enable **Settings → Pages → Source: GitHub Actions**, and push to
`main`. The workflow sets the base path to `/<repo-name>` automatically.

---

## License, data and trademarks

- **Code:** [MIT](LICENSE).
- **Data:** SEC filings are public records. Wikidata facts are CC0. Wikipedia
  excerpts are CC BY-SA 4.0. Flags come from flag-icons (MIT) and the Inter
  font is under the SIL OFL. Details are in [NOTICE.md](NOTICE.md).
- **Trademarks:** MSCI, MSCI World, MSCI Emerging Markets and MSCI ACWI are
  trademarks of MSCI Inc. iShares is a trademark of BlackRock, Inc. They are
  used only to identify the indexes and funds the data refers to.

Index Lens is an **independent project**. It is not affiliated with, sponsored
or endorsed by MSCI Inc., BlackRock or iShares, and it uses no data licensed
from MSCI. All figures are reconstructed from public filings and may differ
from the official index. **Nothing here is financial advice.**
