"use client";

import { memo, useMemo } from "react";
import { prettyName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { countryAt, type Panel } from "@/lib/types";
import { BarList, type BarItem } from "../BarList";
import type { ExplorerFocus } from "../explorer/Explorer";

interface Props {
  panel: Panel;
  j: number;
  focus: ExplorerFocus;
}

const MAX = 10;

function ranked(map: Map<string, number>, label: (k: string) => string, others: (n: number) => string): BarItem[] {
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
  const head: BarItem[] = entries.slice(0, MAX).map(([k, v]) => ({ key: k, label: label(k), value: v }));
  const rest = entries.slice(MAX);
  if (rest.length) {
    head.push({ key: "__rest", label: others(rest.length), value: rest.reduce((s, [, v]) => s + v, 0), muted: true });
  }
  return head;
}

/** Breakdowns of whatever the explorer is focused on. */
export const Composition = memo(function Composition({ panel, j, focus }: Props) {
  const { tx, f } = useI18n();
  const others = useMemo(() => (n: number) => tx(`Altri ${n}`, `${n} others`), [tx]);
  const { countries, sectors, companies, total } = useMemo(() => {
    const countries = new Map<string, number>();
    const sectors = new Map<string, number>();
    const list: { name: string; id: string; w: number }[] = [];
    let total = 0;
    panel.companies.forEach((c, i) => {
      const w = panel.w[i][j];
      if (!(w > 0)) return;
      const country = countryAt(c, j);
      if (focus.country && country !== focus.country) return;
      if (focus.sector && (c.sector ?? "other") !== focus.sector) return;
      total += w;
      countries.set(country, (countries.get(country) ?? 0) + w);
      sectors.set(c.sector ?? "other", (sectors.get(c.sector ?? "other") ?? 0) + w);
      list.push({ name: c.name, id: c.id, w });
    });
    list.sort((a, b) => b.w - a.w);
    return {
      countries: ranked(countries, f.country, others),
      sectors: ranked(sectors, f.sector, others),
      companies: list.slice(0, MAX + 2).map((x) => ({ key: x.id, label: prettyName(x.name), value: x.w })),
      total,
    };
  }, [panel, j, focus, f, others]);

  const scope = [focus.country && f.country(focus.country), focus.sector && f.sector(focus.sector)]
    .filter(Boolean)
    .join(" · ");
  const hasSectors = panel.companies.some((c) => c.sector);

  return (
    <section className="section" aria-labelledby="rip-h">
      <h2 id="rip-h">{tx("Paesi, settori, aziende", "Countries, sectors, companies")}</h2>
      <p className="lede">
        {scope ? (
          <>
            <strong>{scope}</strong>:{" "}
            {tx(
              `${f.pct(total, 1)} dell'indice. Valori in % dell'indice intero.`,
              `${f.pct(total, 1)} of the index. Values in % of the whole index.`,
            )}
          </>
        ) : (
          tx(
            "Le classifiche dell'indice intero. Entra in un paese o in un settore nella mappa per filtrarle, insieme alla tabella in fondo.",
            "Rankings for the whole index. Zoom into a country or sector on the map to filter them, together with the table below.",
          )
        )}
      </p>
      <div className={hasSectors ? "grid-3" : "grid-2-even"}>
        <div className="card">
          <h3>{tx("Per paese", "By country")}</h3>
          <p className="sub">{tx("Paese di quotazione principale (approssimato)", "Main listing country (approximate)")}</p>
          <BarList items={countries} />
        </div>
        {hasSectors && (
          <div className="card">
            <h3>{tx("Per settore", "By sector")}</h3>
            <p className="sub">{tx("Classificazione nostra da dati aperti (Wikidata)", "Our own classification from open data (Wikidata)")}</p>
            <BarList items={sectors} />
          </div>
        )}
        <div className="card">
          <h3>{tx("Le aziende più grandi", "Largest companies")}</h3>
          <p className="sub">{scope || tx("Tutto l'indice", "Whole index")}</p>
          <BarList items={companies} />
        </div>
      </div>
    </section>
  );
});
