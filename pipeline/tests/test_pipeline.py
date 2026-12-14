from pathlib import Path

import pytest

from indexlens_pipeline.build import build_panel, company_returns, snapshot
from indexlens_pipeline.config import FUNDS
from indexlens_pipeline.countries import classify
from indexlens_pipeline.parse import Holding, Report, parse_report

FIXTURE = Path(__file__).parent / "fixtures" / "urth_2026-08-31.xml"


@pytest.fixture(scope="module")
def report() -> Report:
    return parse_report(FIXTURE.read_bytes())


def test_parse_basic(report: Report) -> None:
    assert report.series_id == "S000035395"
    assert report.period.isoformat() == "2026-08-31"
    assert len(report.holdings) > 1000
    assert report.monthly_returns["C000108746"] == (-0.59, 0.43, 2.51)
    # non-USD lines carry their currency via currencyConditional
    assert any(h.currency == "JPY" for h in report.holdings)


def test_snapshot_weights_and_grouping(report: Report) -> None:
    snap = snapshot(report, "dm")
    # ~zero-valued positions are dropped, so the sum is 100 minus a negligible residual
    assert sum(c.weight for c in snap) == pytest.approx(100, abs=1e-3)
    alphabet = [c for c in snap if c.name.upper().startswith("ALPHABET")]
    assert len(alphabet) == 1 and len(alphabet[0].lines) == 2
    us = sum(c.weight for c in snap if c.country == "US")
    assert 70 < us < 75


def test_classify_country() -> None:
    assert classify("IE", "USD", "dm") == "US"  # Accenture, Linde
    assert classify("KY", "HKD", "em") == "CN"  # Tencent
    assert classify("KY", "HKD", "dm") == "HK"  # CK Hutchison
    assert classify("JE", "GBP", "dm") == "GB"  # Glencore
    assert classify("IL", "USD", "dm") == "IL"
    assert classify("DE", "EUR", "dm") == "DE"
    assert classify("US", "USD", "em", "US84265V1052") == "PE"  # Southern Copper
    assert classify("NL", "EUR", "em") == "GR"


def _h(isin: str, value: float, balance: float) -> Holding:
    return Holding(
        name=isin,
        title=isin,
        lei=None,
        isin=isin,
        cusip=None,
        balance=balance,
        units="NS",
        currency="USD",
        value_usd=value,
        pct_nav=0,
        asset_cat="EC",
        country="US",
    )


def _report(holdings: list[Holding]) -> Report:
    from datetime import date

    return Report(
        series_id="S",
        period=date(2026, 1, 31),
        net_assets=1,
        monthly_returns={},
        holdings=holdings,
    )


def test_split_is_adjusted() -> None:
    # B does a 4:1 split and gains 10%; balances of A, C unchanged.
    prev = snapshot(
        _report([_h("A", 100, 10), _h("B", 100, 10), _h("C", 100, 10)]), "dm"
    )
    cur = snapshot(_report([_h("A", 110, 10), _h("B", 110, 40), _h("C", 90, 10)]), "dm")
    r = company_returns(prev, cur)
    assert r["name:B"] == pytest.approx(0.10)
    assert r["name:A"] == pytest.approx(0.10)
    assert r["name:C"] == pytest.approx(-0.10)


def test_build_panel_shape(report: Report) -> None:
    p = build_panel(FUNDS[0], [report], "dm")
    assert p["periods"] == ["2026-08-31"]
    assert len(p["companies"]) == len(p["w"])  # type: ignore[arg-type]
    assert [m["m"] for m in p["monthly"]] == ["2026-06", "2026-07", "2026-08"]  # type: ignore[index, union-attr]


def test_sector_rules() -> None:
    from indexlens_pipeline.sectors import classify as sector

    reit = {
        "industry": ["real estate investment trust"],
        "instance": ["public company"],
    }
    assert sector("x", "WELLTOWER INC.", None, reit, {}) == ("real_estate", "wikidata")
    qcom = {
        "industry": ["telecommunications", "radio", "semiconductor industry"],
        "instance": [],
    }
    assert sector("x", "QUALCOMM", None, qcom, {})[0] == "tech"
    assert sector("x", "SOME BANK BHD", None, None, {}) == ("fin", "name")
    assert sector("lei:X", "ANY", None, reit, {"lei:X": "comm"}) == ("comm", "override")
    assert sector("x", "ZZZ", None, None, {}) == ("other", "none")


# ---------------------------------------------------------------- pre-2019 schedules

LEGACY_HTML = """
<p>Schedule of Investments (Unaudited)</p>
<p>iSHARES&reg; MSCI EMERGING MARKETS INDEX FUND</p>
<p>November 30, 2006</p>
<table>
<tr><td><p>Security</p></td><td>Shares</td><td>Value</td></tr>
<tr><td>COMMON STOCKS&#151;97.54%</td></tr>
<tr><td>BRAZIL&#151;8.83%</td></tr>
<tr><td><p>Banco Bradesco SA ADR(a)</p></td><td>5,137,197</td><td>$</td><td>193,723,699</td></tr>
<tr><td>Companhia Vale do Rio Doce</td></tr>
<tr><td>Sponsored ADR</td><td>7,686,079</td><td>181,007,160</td></tr>
<tr><td>374,730,859</td></tr>
<tr><td>FRANCE&#151;1.00%</td></tr>
<tr><td>Total SA</td><td>10</td><td>1,000</td></tr>
<tr><td>TOTAL COMMON STOCKS</td></tr>
<tr><td>(Cost: $1)</td><td>374,731,859</td></tr>
<tr><td>SHORT-TERM INVESTMENTS&#151;7.14%</td></tr>
<tr><td>Money Market Fund</td><td>5,000</td><td>5,000</td></tr>
</table>
<p>Schedule of Investments (Unaudited)</p>
<p>iSHARES&reg; CORE</p>
<p>MSCI EMERGING MARKETS ETF</p>
<p>November 30, 2006</p>
<table><tr><td>Other Fund Co.</td><td>1</td><td>999</td></tr></table>
"""


def test_legacy_schedule_parsing() -> None:
    from indexlens_pipeline.legacy import parse_schedules, to_lines

    names = {"MSCI EMERGING MARKETS INDEX FUND", "MSCI EMERGING MARKETS ETF"}
    sections = parse_schedules(to_lines(LEGACY_HTML), names)
    assert list(sections) == [__import__("datetime").date(2006, 11, 30)]
    sec = next(iter(sections.values()))
    got = [(h.name, h.country, h.balance, h.value_usd) for h in sec.holdings]
    assert got == [
        ("Banco Bradesco SA", "BR", 5137197, 193723699),
        # name wrapped over two lines; "Sponsored ADR" is not part of the issuer name
        ("Companhia Vale do Rio Doce", "BR", 7686079, 181007160),
        # an issuer called "Total" is not a total line
        ("Total SA", "FR", 10, 1000),
    ]
    # cash and the "iShares Core" fund that follows are not picked up
    assert sec.reported_equity == sum(h.value_usd for h in sec.holdings)


def test_legacy_name_cleaning() -> None:
    from indexlens_pipeline.legacy import clean_name

    assert clean_name("America Movil SA de CV Series L 2") == "America Movil SA de CV"
    assert clean_name("Roche Holding AG Genusschein") == "Roche Holding AG"
    assert clean_name("Kasikornbank PCL, Foreign") == "Kasikornbank PCL"
    assert (
        clean_name("Bank of East Asia Ltd. (The) b") == "Bank of East Asia Ltd. (The)"
    )
    assert clean_name("3M Co.") == "3M Co."
    # spaces lost in the filing
    assert clean_name("Petroleo Brasileiro SA SPADR") == "Petroleo Brasileiro SA"
    assert (
        clean_name("PTTelekomunikasi Indonesia Tbk")
        == "PT Telekomunikasi Indonesia Tbk"
    )


def test_loose_aliases_link_old_names() -> None:
    from indexlens_pipeline.build import company_key, lei_aliases

    def h(name: str, lei: str | None = None, isin: str | None = None) -> Holding:
        return Holding(name, "", lei, isin, None, 1, "NS", None, 1, 0, "EC", "TH")

    nport = Report(
        "S",
        __import__("datetime").date(2020, 1, 1),
        0,
        {},
        [
            h("CP ALL PCL", isin="TH0737010Y16"),
            h("SMC Corp/Japan", lei="5299000JRT9LU1VZ6X52", isin="JP3162600005"),
        ],
    )
    aliases = lei_aliases([nport])
    assert company_key(h("CPALL PCL"), aliases) == "name:CP ALL PCL"
    assert company_key(h("SMC Corp."), aliases) == "lei:5299000JRT9LU1VZ6X52"


def test_about_shard_matches_site_hash() -> None:
    from indexlens_pipeline.about import shard_of

    # Values computed with aboutShard() in site/src/lib/data.ts.
    assert shard_of("lei:549300V62YJ9HTLRI486") == 20
    assert shard_of("name:NESTLÉ SA") == 10
    assert shard_of("isin:\U0001d538x") == 10


def test_split_detected_when_fund_also_trades() -> None:
    from indexlens_pipeline.build import Line, _price_ratio

    # Astellas, Feb -> May 2014: 5:1 split while the fund also sold ~30%.
    # On its own the position cannot tell this from a crash; with the split
    # seen clearly in another fund it can.
    before = Line("astellas", value_usd=258424, balance=4000)
    after = Line("astellas", value_usd=188400, balance=14700)
    assert _price_ratio(before, after, scale=1.05) is None
    ratio = _price_ratio(before, after, scale=1.05, forced=5)
    assert ratio is not None and abs(ratio - 0.99) < 0.02
    # Apple, May -> Aug 2014: 7:1 split, shares x6.7 -> factor 7 (+13%), not 6.
    ratio = _price_ratio(
        Line("aapl", 633_000.0, 1000), Line("aapl", 6718 * 102.5, 6718), scale=1.0
    )
    assert ratio is not None and abs(ratio - 1.133) < 0.01
    # A real fall with an unchanged position stays a fall.
    crash = Line("x", value_usd=100000 * 0.4, balance=1000)
    assert (
        _price_ratio(Line("x", value_usd=100000, balance=1000), crash, scale=1.0) == 0.4
    )


def test_about_text_cleaning_and_name_check() -> None:
    from indexlens_pipeline.about import _clean_extract, _same_company

    assert _clean_extract("Nvidia Corporation (, en-VID-ee-ə) is a company.") == (
        "Nvidia Corporation is a company."
    )
    assert (
        _clean_extract("TSMC (Chinese: 台灣積體電路; or TSMC) is Taiwanese.")
        == "TSMC is Taiwanese."
    )
    assert _clean_extract("Alibaba (), a company (founded 1999).") == (
        "Alibaba, a company (founded 1999)."
    )
    assert _clean_extract("NVIDIA Corporation [ɛnˈvɪdiə] è un'azienda.") == (
        "NVIDIA Corporation è un'azienda."
    )
    assert _same_company("Nestle S.A.", "Nestlé")
    assert _same_company("Oersted A/S", "Ørsted (company)")
    assert not _same_company(
        "China Petroleum & Chemical Corp", "China Overseas Land and Investment"
    )


def test_legacy_title_key_ignores_punctuation() -> None:
    from indexlens_pipeline.build import _title_key

    assert _title_key("Alphabet Inc. Class C") == _title_key(
        "Alphabet Inc., Class C, NVS"
    )
    assert _title_key("Alphabet Inc. Class A") != _title_key("Alphabet Inc. Class C")


def test_numeric_footnotes_do_not_split_lines() -> None:
    from indexlens_pipeline.build import _title_key
    from indexlens_pipeline.legacy import clean_name

    assert clean_name("Kookmin Bank ADR(1)") == "Kookmin Bank"
    assert clean_name("America Movil SA de CV Series L(2)") == "America Movil SA de CV"
    assert _title_key("SAMSUNG ELECTRONICS CO LTD GDR 4") == _title_key(
        "SAMSUNG ELECTRONICS CO LTD GDR"
    )


def test_legacy_wrapped_names_and_page_furniture() -> None:
    from datetime import date

    from indexlens_pipeline.legacy import parse_schedules

    lines = [
        ["iShares MSCI Emerging Markets Index Fund"],
        ["Schedule of Investments (Unaudited)"],
        ["February 28, 2007"],
        ["COMMON STOCKS – 97.79%"],
        ["HONG KONG – 4.00%"],
        # a long name wrapped over two rows, second row capitalised
        ["China Resources Power"],
        ["Holdings Co. Ltd.", "5,064,000", "7,130,295"],
        # page furniture right above a row is not part of its name
        ["May 31, 2012"],
        ["voestalpine AG", "100", "1,000"],
        # a percentage without a leading zero is still a country heading
        ["SWEDEN — .16%"],
        ["Atlas Copco AB Class A", "10", "500"],
    ]
    sections = parse_schedules(lines, {"MSCI EMERGING MARKETS INDEX FUND"})
    sec = sections[date(2007, 2, 28)]
    assert [(h.name, h.country) for h in sec.holdings] == [
        ("China Resources Power Holdings Co. Ltd.", "HK"),
        ("voestalpine AG", "HK"),
        ("Atlas Copco AB", "SE"),
    ]
    # the join was a guess: the short name is kept as an alternative
    assert sec.alternatives == {0: "Holdings Co. Ltd."}


def test_guessed_joins_prefer_names_known_elsewhere() -> None:
    from datetime import date

    from indexlens_pipeline.legacy import (
        LegacyFiling,
        LegacyReport,
        _resolve_guessed_names,
    )
    from indexlens_pipeline.parse import Holding, Report

    def h(name: str) -> Holding:
        return Holding(
            name, name, None, None, None, 1, "NS", None, 1.0, 0.0, "EC", "CN"
        )

    def rep(d: date, *names: str) -> LegacyReport:
        f = LegacyFiling(form="N-Q", cik=1, accession="x", filed="2008-01-01")
        report = Report(
            series_id="S",
            period=d,
            net_assets=0.0,
            monthly_returns={},
            holdings=[h(n) for n in names],
        )
        return LegacyReport(report, f, 0.0, 0.0, ())

    a, b = date(2007, 8, 31), date(2007, 11, 30)
    by_period = {
        a: rep(
            a, "Angang New Steel Co. Ltd.", "China Resources Power Holdings Co. Ltd."
        ),
        b: rep(
            b,
            "BBVA Banco Angang New Steel Co. Ltd.",
            "China Resources Power Holdings Co. Ltd.",
        ),
    }
    # stray fragment above Angang; a genuine wrap for China Resources Power
    alternatives = {b: {0: "Angang New Steel Co. Ltd. Class H", 1: "Holdings Co. Ltd."}}
    _resolve_guessed_names(by_period, alternatives)
    assert [x.name for x in by_period[b].report.holdings] == [
        "Angang New Steel Co. Ltd.",
        "China Resources Power Holdings Co. Ltd.",
    ]


def test_split_lookalikes_are_not_splits() -> None:
    from indexlens_pipeline.build import Line, _price_ratio

    # Kinder Morgan, Nov 2014: shares x2.8 from a merger, price +3%: no 3:1 split.
    ratio = _price_ratio(
        Line("kmi", 3243 * 40.26, 3243), Line("kmi", 9775 * 41.35, 9775), scale=1.087
    )
    assert ratio is not None and abs(ratio - 1.027) < 0.01
    # Carnival, Feb -> May 2020: capital raise (+40% shares) and a -53% price.
    # Reading it as a 2:1 split would show -6%: unknown instead.
    assert _price_ratio(Line("ccl", 100 * 40.0, 100), Line("ccl", 140 * 18.8, 140), 1.0) is None
    # Sberbank, Feb 2022: same shares, -90%. A real crash, kept.
    assert _price_ratio(Line("s", 1000.0, 10), Line("s", 100.0, 10), 1.0) == pytest.approx(0.1)


def test_split_seen_in_another_fund() -> None:
    from datetime import date

    from indexlens_pipeline.build import _forced_split, split_events

    def rep(day: date, tsla: tuple[float, float]) -> Report:
        hs = [_h(f"X{k:02d}", 100, 10) for k in range(25)]
        return Report("S", day, 1, {}, [*hs, _h("US88160R1014", *tsla)])

    # ACWI, Jul -> Oct 2020: 5x the shares, price x0.27 -> a clear 5:1 split.
    events = split_events(
        [rep(date(2020, 7, 31), (1000.0, 1)), rep(date(2020, 10, 31), (5 * 271.0, 5))]
    )
    assert events["US88160R1014"] == [("2020-07-31", "2020-10-31", 5)]
    # World, May -> Aug 2020 overlaps it: the split applies there too.
    assert _forced_split(events, "US88160R1014", "2020-05-31", "2020-08-31") == 5
    assert _forced_split(events, "US88160R1014", "2020-10-31", "2021-01-31") is None


def test_shuffled_leis_do_not_merge_companies() -> None:
    from dataclasses import replace
    from datetime import date

    from indexlens_pipeline.build import company_key, lei_aliases

    lennar = replace(_h("US5260571048", 100, 10), name="LENNAR CORP", lei="L" * 20)
    paychex = replace(_h("US7043261079", 100, 10), name="PAYCHEX INC", lei="P" * 20)
    # The first report files Lennar under Paychex's LEI; later ones are right.
    wrong = replace(lennar, lei="P" * 20)
    reports = [Report("S", date(2019, 11, 30), 1, {}, [wrong, paychex])]
    reports += [Report("S", date(2020, m, 28), 1, {}, [lennar, paychex]) for m in (2, 5, 8)]
    aliases = lei_aliases(reports)
    assert company_key(wrong, aliases) == "lei:" + "L" * 20
    assert company_key(paychex, aliases) == "lei:" + "P" * 20


def test_conditional_equity_lines_are_equity(report: Report) -> None:
    # ADRs, NVDRs and units come as <assetConditional desc=".."/>; currency
    # lines use the same tag and stay out.
    names = {h.name for h in report.holdings if h.asset_cat == "EC"}
    assert "GOODMAN GROUP" in {n.upper() for n in names}
    assert not any(h.asset_cat == "EC" and h.title.upper().endswith("CURRENCY") for h in report.holdings)


def test_country_headings_and_country_funds() -> None:
    from dataclasses import replace

    from indexlens_pipeline.build import fund_country, is_equity
    from indexlens_pipeline.legacy import country_of_heading

    assert country_of_heading("ISREAL") == "IL"
    assert country_of_heading("UNITED KINGDOM") == "GB"
    assert country_of_heading("COMMON STOCKS") is None
    india = replace(_h("US46429B5984", 100, 10), name="iShares MSCI India ETF", asset_cat="RF")
    cash = replace(india, name="BlackRock Cash Funds: Treasury")
    assert fund_country(india) == "IN" and is_equity(india)
    assert not is_equity(cash)


def test_names_with_dotted_legal_forms() -> None:
    from indexlens_pipeline.build import _loose_name, _norm_name, display_name

    assert _norm_name("RUMO S.A.") == _norm_name("Rumo SA")
    assert _loose_name("Fibra Uno Administracion S.A. de C.V.") == _loose_name(
        "FIBRA UNO ADMINISTRACION SA DE CV"
    )
    assert _loose_name("VIA VAREJO S/A") == "VIAVAREJO"
    assert display_name("IBERDROLA SA COMMON STOCK") == "IBERDROLA SA"
    assert display_name("BEIJING SINNET TECHNOLOGY A COMMON STOCK CNY1.0") == "BEIJING SINNET TECHNOLOGY A"


def test_name_search_hits_are_checked() -> None:
    from indexlens_pipeline.wikinames import plausible

    ppc = {"label": ["Public Power Corporation SA"], "isin": ["GRS434003000"]}
    assert not plausible("PPC Ltd.", "ZA", ppc)
    ktg = {"label": ["KT Genie Music"], "alias": []}
    assert not plausible("KT&G Corporation", "KR", ktg, same_name=True)
    lg = {"label": ["LG Electronics"], "alias": []}
    assert not plausible("LG Corp.", "KR", lg, same_name=True)
    tcs = {"label": ["Tata Consultancy Services"], "isin": ["INE467B01029"]}
    assert plausible("Tata Consultancy Services Ltd.", "IN", tcs, same_name=True)


def test_successor_links_new_holding_company() -> None:
    from indexlens_pipeline.build import CompanySnap, _successors

    def snap(key: str, name: str, w: float) -> CompanySnap:
        return CompanySnap(key, name, "US", None, w, w)

    snaps = [
        [snap("lei:OLD", "LINDE PLC", 1.0), snap("lei:X", "OTHER CO", 1.0)],
        [snap("lei:NEW", "LINDE PUBLIC LIMITED COMPANY", 1.1), snap("lei:X", "OTHER CO", 1.0)],
        [snap("name:GOOGLE", "Google Inc.", 2.0)],
        [snap("lei:ALPHA", "ALPHABET INC.", 2.1)],
    ]
    out = _successors(snaps)
    assert out["lei:OLD"] == "lei:NEW"
    assert out["name:GOOGLE"] == "lei:ALPHA"
    assert "lei:X" not in out


def test_split_from_another_fund_needs_the_shares_to_move() -> None:
    from indexlens_pipeline.build import Line, _price_ratio

    # The quarter before Nvidia's 2021 split overlaps the other fund's split
    # window too, but the shares did not move: no adjustment there.
    ratio = _price_ratio(Line("n", 1000.0, 10), Line("n", 1200.0, 10), 1.0, forced=4)
    assert ratio == pytest.approx(1.2)
