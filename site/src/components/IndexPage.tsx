"use client";

import { useMemo, useState } from "react";
import { useMeta, usePanel } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { indexById } from "@/lib/indices";
import type { FundId, Panel } from "@/lib/types";
import { CompanyDetail } from "./explorer/CompanyDetail";
import { Explorer, type ExplorerFocus } from "./explorer/Explorer";
import { leavesAt } from "./explorer/tree";
import { AggregateBuilder } from "./sections/AggregateBuilder";
import { CompanyTable } from "./sections/CompanyTable";
import { Composition } from "./sections/Composition";
import { Concentration } from "./sections/Concentration";
import { IndexIntro } from "./sections/IndexIntro";
import { Performance } from "./sections/Performance";

export function IndexPage({ id }: { id: FundId }) {
  const { tx } = useI18n();
  const info = indexById(id);
  const meta = useMeta();
  const panel = usePanel(id);
  // Selected snapshot; null = the latest one.
  const [period, setPeriod] = useState<number | null>(null);
  const [focus, setFocus] = useState<ExplorerFocus>({ country: null, sector: null });
  // Company shown in the right panel (opened from the map, the tables…).
  const [selected, setSelected] = useState<string | null>(null);

  const data = panel.data;
  if (meta.error || panel.error) {
    return (
      <main className="page">
        <p className="notice">
          {tx("Dati non disponibili", "Data not available")} ({meta.error ?? panel.error}).
        </p>
      </main>
    );
  }

  const last = data ? data.periods.length - 1 : 0;
  const j = period == null ? last : Math.min(period, last);

  return (
    <main className="page">
      <IndexIntro info={info} panel={data} />
      {!data ? (
        <p className="muted">{tx("Caricamento dei dati…", "Loading data…")}</p>
      ) : (
        <>
          <div id="composition" className="anchor">
            <Explorer
              panel={data}
              j={j}
              onPeriod={(k) => setPeriod(k === last ? null : k)}
              onFocus={setFocus}
              selected={selected}
              onSelect={setSelected}
            />
          </div>
          <div id="breakdown" className="anchor">
            <Composition panel={data} j={j} focus={focus} />
          </div>
          <div id="concentration" className="anchor">
            <Concentration panel={data} />
          </div>
          <div id="performance" className="anchor">
            {meta.data && <Performance meta={meta.data} current={id} />}
          </div>
          <div id="aggregates" className="anchor">
            <AggregateBuilder panel={data} j={j} selected={selected} onSelect={setSelected} />
          </div>
          <div id="companies" className="anchor">
            <CompanyTable panel={data} j={j} focus={focus} selected={selected} onSelect={setSelected} />
          </div>
          <SelectedCompany panel={data} j={j} id={selected} onClose={() => setSelected(null)} />
        </>
      )}
    </main>
  );
}

function SelectedCompany({ panel, j, id, onClose }: { panel: Panel; j: number; id: string | null; onClose: () => void }) {
  const leaves = useMemo(() => leavesAt(panel, j), [panel, j]);
  let leaf = id ? leaves.find((l) => l.id === id) : undefined;
  if (!leaf && id) {
    // Not in this snapshot (e.g. a company removed from the index): still show its history.
    const idx = panel.companies.findIndex((c) => c.id === id);
    if (idx < 0) return null;
    const c = panel.companies[idx];
    leaf = { idx, id, name: c.name, country: c.country, sector: c.sector ?? "other", w: 0, ret: null, dw: null, isNew: false };
  }
  if (!leaf) return null;
  return <CompanyDetail panel={panel} j={j} leaf={leaf} onClose={onClose} />;
}
