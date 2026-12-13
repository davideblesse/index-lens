"use client";

import { useI18n } from "@/lib/i18n";
import type { IndexInfo } from "@/lib/indices";
import type { Panel } from "@/lib/types";

/** Page opening: what the index is, then a few numbers about today. */
export function IndexIntro({ info, panel }: { info: IndexInfo; panel: Panel | null }) {
  const { lang } = useI18n();
  return (
    <header className="intro">
      <p className="eyebrow">{info.region[lang]}</p>
      <h1>{info.name}</h1>
      <p className="intro-text">{info.intro[lang]}</p>
      {panel ? <Facts panel={panel} /> : <div className="facts facts-skeleton" aria-hidden="true" />}
    </header>
  );
}

function Facts({ panel }: { panel: Panel }) {
  const { tx, f } = useI18n();
  const last = panel.metrics.length - 1;
  const m = panel.metrics[last];
  const m0 = panel.metrics[0];
  const [country, countryW] = Object.entries(m.countries)[0] ?? ["", 0];
  const [sector, sectorW] = Object.entries(m.sectors ?? {}).find(([k]) => k !== "other") ?? ["", 0];
  const y0 = new Date(m0.period).getUTCFullYear();
  const was = (v: string) => tx(`${v} nel ${y0}`, `${v} in ${y0}`);

  return (
    <>
      <dl className="facts">
        <div>
          <dt>{tx("Aziende", "Companies")}</dt>
          <dd>{f.int(m.n)}</dd>
          <p>{m0.n === m.n ? "" : was(f.int(m0.n))}</p>
        </div>
        <div>
          <dt>{tx("Le prime dieci", "Top ten")}</dt>
          <dd>{f.pct(m.top10, 1)}</dd>
          <p>{was(f.pct(m0.top10, 1))}</p>
        </div>
        <div>
          <dt>{f.country(country)}</dt>
          <dd>{f.pct(countryW, 1)}</dd>
          <p>{tx("il primo paese", "largest country")}</p>
        </div>
        {sector && (
          <div>
            <dt>{f.sector(sector)}</dt>
            <dd>{f.pct(sectorW, 1)}</dd>
            <p>{tx("il primo settore", "largest sector")}</p>
          </div>
        )}
      </dl>
      <p className="intro-note">
        {tx(
          `Fotografia al ${f.day(m.period)} dal portafoglio dell'ETF ${panel.fund.etf} (${panel.fund.issuer}), che replica l'indice. Nel complesso l'indice è diversificato quanto ${f.int(m.effN)} aziende di pari peso (${f.int(m0.effN)} nel ${y0}).`,
          `Snapshot of ${f.day(m.period)} from the holdings of the ${panel.fund.etf} ETF (${panel.fund.issuer}), which tracks the index. Overall the index is as diversified as ${f.int(m.effN)} equally weighted companies (${f.int(m0.effN)} in ${y0}).`,
        )}
      </p>
    </>
  );
}
