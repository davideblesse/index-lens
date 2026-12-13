# Data and third-party notices

The **code** in this repository is released under the MIT License (see `LICENSE`).
The **data** shipped with the site (`site/public/data/`) comes from the sources
below, each under its own terms.

| Data | Source | Terms |
|---|---|---|
| Fund holdings, weights, monthly fund returns (`world.json`, `em.json`, `acwi.json`, `meta.json`) | Forms N-PORT, N-Q and N-CSR filed by the iShares MSCI World (URTH), MSCI Emerging Markets (EEM) and MSCI ACWI (ACWI) ETFs on [SEC EDGAR](https://www.sec.gov/edgar) | Public filings of the U.S. Securities and Exchange Commission. Derived figures (company grouping, price changes, aggregates) are our own computations and may contain errors. |
| Company descriptions, founding year, headquarters, employees, website, listings (`about/*.json`) | [Wikidata](https://www.wikidata.org) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Company introductions quoted in the detail panel (`about/*.json`, fields `it.x` / `en.x`) | Italian and English [Wikipedia](https://www.wikipedia.org); each quote shows the article title and links to it | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The text is shortened (first sentences of the article introduction) and cleaned of pronunciations and footnote markers. Those excerpts are shared under the same license. |
| Sector classification | Our own mapping of Wikidata industries to 11 sectors, plus manual fixes (`pipeline/sector_overrides.csv`) | MIT, like the code |
| Country flags (`site/public/flags/`, copied at build time) | [flag-icons](https://github.com/lipis/flag-icons) | MIT |
| Inter typeface | [Inter](https://rsms.me/inter/), self-hosted via `next/font` | SIL Open Font License 1.1 |

## Trademarks and affiliation

MSCI, MSCI World, MSCI Emerging Markets and MSCI ACWI are trademarks of MSCI Inc.
iShares is a trademark of BlackRock, Inc. These names are used only to identify
the indexes and the funds the data refers to.

Index Lens is an independent project. It is **not** affiliated with, sponsored or
endorsed by MSCI Inc., BlackRock, Inc. or iShares, and does not use any data
licensed from MSCI. Every figure is rebuilt from the funds' public SEC filings
and may differ from the official index.

Nothing on the site or in this repository is financial advice.
