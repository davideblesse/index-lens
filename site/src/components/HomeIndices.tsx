"use client";

import Link from "next/link";
import { annualized } from "@/lib/aggregate";
import { useMeta } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { INDICES } from "@/lib/indices";

/** The three indexes side by side, from the small summary in meta.json. */
export function HomeIndices() {
  const { lang, tx, f, href } = useI18n();
  const meta = useMeta();
  // Same window for every index: the months all three funds have, [since, until].
  const funds = meta.data?.funds ?? [];
  const since = funds.length ? funds.map((x) => x.monthly[0]?.m ?? "").sort().at(-1) : undefined;
  const until = funds.length ? funds.map((x) => x.monthly.at(-1)?.m ?? "").sort()[0] : undefined;

  return (
    <div className="home-table-wrap">
      <table className="home-table">
        <thead>
          <tr>
            <th>{tx("Indice", "Index")}</th>
            <th className="num">{tx("Aziende", "Companies")}</th>
            <th className="num hide-sm">{tx("Prime 10", "Top 10")}</th>
            <th className="hide-sm">{tx("Primo paese", "Largest country")}</th>
            <th className="num">
              {tx("Rendimento annuo", "Annual return")}
              {since ? ` ${tx("dal", "since")} ${since.slice(0, 4)}` : ""}
            </th>
          </tr>
        </thead>
        <tbody>
          {INDICES.map((ix) => {
            const fm = meta.data?.funds.find((x) => x.id === ix.id);
            const s = fm?.summary.latest;
            const months = fm && since && until ? fm.monthly.filter((x) => x.m >= since && x.m <= until) : [];
            const growth = months.length ? months.reduce((v, x) => v * (1 + x.r / 100), 100) : null;
            const ann = growth != null ? annualized(100, growth, months.length / 12) : null;
            return (
              <tr key={ix.id}>
                <td>
                  <Link href={href(`/${ix.slug}/`)} className="row-link">
                    {ix.name}
                  </Link>
                  <span className="home-blurb">{ix.blurb[lang]}</span>
                </td>
                <td className="num">{s ? f.int(s.n) : "—"}</td>
                <td className="num hide-sm">{s ? f.pct(s.top10, 1) : "—"}</td>
                <td className="hide-sm">
                  {s?.topCountry ? `${f.country(s.topCountry[0])} ${f.pct(s.topCountry[1], 1)}` : "—"}
                </td>
                <td className="num">{ann != null ? f.signedPct(ann) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {meta.data && (
        <p className="home-table-note">
          {tx(
            `Rendimento totale dell'ETF in dollari, dividendi reinvestiti e al netto dei costi, come dichiarato alla SEC${until ? ` fino a ${f.month(`${until}-01`)}` : ""}.`,
            `ETF total return in US dollars, dividends reinvested and net of fees, as reported to the SEC${until ? ` through ${f.month(`${until}-01`)}` : ""}.`,
          )}
        </p>
      )}
    </div>
  );
}
