"use client";

import { itPrep } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Panel } from "@/lib/types";
import { LineChart } from "../LineChart";

const yearFmt = (d: Date) => String(d.getUTCFullYear());

export function Concentration({ panel }: { panel: Panel }) {
  const { tx, f } = useI18n();
  const last = panel.metrics[panel.metrics.length - 1];
  const topCountry = Object.keys(last.countries)[0] ?? "US";
  const dates = panel.periods.map((p) => new Date(p));
  const first = panel.metrics[0];

  return (
    <section className="section" aria-labelledby="conc-h">
      <h2 id="conc-h">{tx("Concentrazione nel tempo", "Concentration over time")}</h2>
      <p className="lede">
        {tx(
          `Dal ${yearFmt(dates[0])} a oggi il peso delle prime 10 aziende è passato ${itPrep("da", f.pct(first.top10, 1))} ${itPrep("a", f.pct(last.top10, 1))}; il numero «effettivo» di aziende da ${f.int(first.effN)} a ${f.int(last.effN)}.`,
          `Since ${yearFmt(dates[0])} the weight of the top 10 companies went from ${f.pct(first.top10, 1)} to ${f.pct(last.top10, 1)}; the “effective” number of companies from ${f.int(first.effN)} to ${f.int(last.effN)}.`,
        )}
      </p>
      <div className="grid-2-even">
        <div className="card">
          <h3>{tx("Peso delle prime 10 aziende e del primo paese", "Weight of the top 10 companies and the largest country")}</h3>
          <p className="sub">{tx("% dell'indice, fotografie trimestrali", "% of the index, quarterly snapshots")}</p>
          <LineChart
            ariaLabel={tx("Peso delle prime 10 aziende e del primo paese nel tempo", "Weight of the top 10 companies and the largest country over time")}
            series={[
              {
                id: "top10",
                label: tx("Prime 10", "Top 10"),
                color: "var(--series-1)",
                points: panel.metrics.map((m, i) => ({ x: dates[i], y: m.top10 })),
              },
              {
                id: "country",
                label: f.country(topCountry),
                color: "var(--series-2)",
                points: panel.metrics.map((m, i) => ({ x: dates[i], y: m.countries[topCountry] ?? 0 })),
              },
            ]}
            baseline={0}
            yFormat={(v) => `${Math.round(v)}%`}
            xFormat={yearFmt}
          />
        </div>
        <div className="card">
          <h3>{tx("Numero «effettivo» di aziende", "“Effective” number of companies")}</h3>
          <p className="sub">
            {tx(
              "Quante aziende a peso uguale darebbero la stessa diversificazione (1 / somma dei pesi al quadrato). Più basso = più concentrato.",
              "How many equally weighted companies would give the same diversification (1 / sum of squared weights). Lower = more concentrated.",
            )}
          </p>
          <LineChart
            ariaLabel={tx("Numero effettivo di aziende nel tempo", "Effective number of companies over time")}
            series={[
              {
                id: "effN",
                label: tx("Aziende effettive", "Effective companies"),
                color: "var(--series-1)",
                points: panel.metrics.map((m, i) => ({ x: dates[i], y: m.effN })),
              },
            ]}
            baseline={0}
            yFormat={(v) => f.int(v)}
            xFormat={yearFmt}
          />
        </div>
      </div>
    </section>
  );
}
