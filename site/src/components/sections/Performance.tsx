"use client";

import { useMemo, useState } from "react";
import { annualized, maxDrawdown } from "@/lib/aggregate";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/lib/lang";
import type { FundId, Meta } from "@/lib/types";
import { LineChart, type LineSeries } from "../LineChart";

const COLORS: Record<FundId, string> = {
  world: "var(--series-1)",
  em: "var(--series-2)",
  acwi: "var(--series-3)",
};
const SHORT: Record<FundId, string> = { world: "World", em: "Emerging", acwi: "ACWI" };

const RANGES: { key: "all" | "5y" | "3y" | "1y"; label: Record<Lang, string>; months: number }[] = [
  { key: "all", label: { it: "Tutto", en: "All" }, months: Infinity },
  { key: "5y", label: { it: "5 anni", en: "5 years" }, months: 60 },
  { key: "3y", label: { it: "3 anni", en: "3 years" }, months: 36 },
  { key: "1y", label: { it: "1 anno", en: "1 year" }, months: 12 },
];

const monthDate = (m: string) => new Date(`${m}-01T00:00:00Z`);

export function Performance({ meta, current }: { meta: Meta; current: FundId }) {
  const { lang, tx, f } = useI18n();
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("all");

  const { series, stats, startLabel, endLabel } = useMemo(() => {
    // Common window: months available for every fund.
    const sets = meta.funds.map((f) => new Set(f.monthly.map((x) => x.m)));
    const common = meta.funds[0].monthly.map((x) => x.m).filter((m) => sets.every((s) => s.has(m)));
    const months = RANGES.find((r) => r.key === range)!.months;
    const window = common.slice(Math.max(0, common.length - (Number.isFinite(months) ? months : common.length)));
    const inWindow = new Set(window);

    const series: LineSeries[] = [];
    const stats: Record<string, { cum: number; ann: number; mdd: number; worst: { m: string; r: number } }> = {};
    for (const f of meta.funds) {
      const rets = f.monthly.filter((x) => inWindow.has(x.m));
      let v = 100;
      const pts = [{ x: monthDate(rets[0]?.m ?? "2020-01"), y: 100 }];
      // Plot each month's value at the start of the *next* month so the base
      // point (100) sits at the start of the window.
      for (const { m, r } of rets) {
        v *= 1 + r / 100;
        const d = monthDate(m);
        pts.push({ x: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)), y: v });
      }
      series.push({ id: f.id, label: SHORT[f.id], color: COLORS[f.id], points: pts });
      const levels = pts.map((p) => p.y);
      const worst = rets.reduce((a, b) => (b.r < a.r ? b : a), rets[0] ?? { m: "", r: 0 });
      stats[f.id] = {
        cum: v - 100,
        ann: annualized(100, v, rets.length / 12),
        mdd: maxDrawdown(levels),
        worst,
      };
    }
    return {
      series,
      stats,
      startLabel: window.length ? f.month(`${window[0]}-01`) : "",
      endLabel: window.length ? f.month(`${window[window.length - 1]}-01`) : "",
    };
  }, [meta, range, f]);

  const s = stats[current];
  const name = SHORT[current];

  return (
    <section className="section" aria-labelledby="perf-h">
      <h2 id="perf-h">Performance</h2>
      <p className="lede">
        {tx(
          `Rendimento totale mensile (dividendi reinvestiti, al netto dei costi dell'ETF) in dollari, da ${startLabel} a ${endLabel}. Base 100 all'inizio del periodo.`,
          `Monthly total return (dividends reinvested, net of ETF fees) in US dollars, from ${startLabel} to ${endLabel}. Base 100 at the start of the period.`,
        )}
      </p>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="segmented" role="group" aria-label={tx("Periodo", "Period")}>
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>
              {r.label[lang]}
            </button>
          ))}
        </div>
      </div>
      <div className="grid-2">
        <div className="card">
          <LineChart
            ariaLabel={tx("Crescita di 100 dollari investiti nei tre indici", "Growth of 100 dollars invested in the three indexes")}
            series={series}
            baseline={100}
            height={300}
            yFormat={(v) => String(Math.round(v))}
            xFormat={(d) => String(d.getUTCFullYear())}
          />
        </div>
        <div className="card stack">
          <h3>{tx(`${name}: i numeri del periodo`, `${name}: key figures for the period`)}</h3>
          {s && (
            <table className="data kv">
              <tbody>
                <tr>
                  <td>{tx("Rendimento totale", "Total return")}</td>
                  <td className={`num ${s.cum >= 0 ? "pos" : "neg"}`}>{f.signedPct(s.cum)}</td>
                </tr>
                <tr>
                  <td>{tx("Rendimento annuo composto", "Annualised return")}</td>
                  <td className={`num ${s.ann >= 0 ? "pos" : "neg"}`}>{f.signedPct(s.ann)}</td>
                </tr>
                <tr>
                  <td>{tx("Massimo ribasso (drawdown)", "Maximum drawdown")}</td>
                  <td className="num neg">{f.signedPct(s.mdd)}</td>
                </tr>
                <tr>
                  <td>{tx("Mese peggiore", "Worst month")}</td>
                  <td className="num">
                    {s.worst.m ? `${f.signedPct(s.worst.r)} (${f.month(`${s.worst.m}-01`)})` : "—"}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          <p className="small muted">
            {tx(
              "Rendimenti mensili dichiarati dall'ETF alla SEC nel modulo N-PORT, disponibili da fine 2019 e pubblicati con circa due mesi di ritardo. È l'indice meno i costi del fondo (≈0,2–0,7% l'anno). Valori in USD: per un investitore in euro conta anche il cambio. Per gli anni precedenti, la sezione Aggregati mostra l'andamento dei prezzi ricostruito dalle partecipazioni.",
              "Monthly returns the ETF reports to the SEC on Form N-PORT, available from late 2019 and published about two months late. It is the index minus fund fees (≈0.2–0.7% a year). Values in USD: for a euro-based investor the exchange rate matters too. For earlier years, the Aggregates section shows the price trend rebuilt from the holdings.",
            )}
          </p>
        </div>
      </div>
    </section>
  );
}
