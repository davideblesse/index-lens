"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useMeta, usePanel } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { indexById } from "@/lib/indices";
import { nearestPeriod } from "@/lib/periods";
import { countryAt, type FundId, type Panel } from "@/lib/types";
import { setUrlParams, urlParam, useUrlParams } from "@/lib/url";
import { CompanyDetail } from "./explorer/CompanyDetail";
import { Explorer, type ExplorerFocus } from "./explorer/Explorer";
import { leavesAt } from "./explorer/tree";
import { AggregateBuilder } from "./sections/AggregateBuilder";
import { CompanyTable } from "./sections/CompanyTable";
import { Composition } from "./sections/Composition";
import { Concentration } from "./sections/Concentration";
import { IndexIntro } from "./sections/IndexIntro";
import { Performance } from "./sections/Performance";

/** Snapshot named by ?d=YYYY-MM-DD (the closest one), or null for the latest. */
function periodFromUrl(periods: string[], d: string | null): number | null {
  if (!d || Number.isNaN(Date.parse(d))) return null;
  return nearestPeriod(periods, d);
}

export function IndexPage({ id }: { id: FundId }) {
  const { tx } = useI18n();
  const info = indexById(id);
  const meta = useMeta();
  const panel = usePanel(id);
  const data = panel.data;
  const params = useUrlParams();
  const [focus, setFocus] = useState<ExplorerFocus>({ country: null, sector: null });

  // Selected snapshot: ?d=… in the URL (absent = the latest). While the
  // timeline is being dragged the URL is written only once it settles.
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const last = data ? data.periods.length - 1 : 0;
  const urlJ = data ? periodFromUrl(data.periods, params.get("d")) : null;
  const jNow = Math.min(draft ?? urlJ ?? last, last);
  // The map, tables and charts follow a step behind, so dragging stays smooth.
  const j = useDeferredValue(jNow);

  const onPeriod = useCallback(
    (k: number) => {
      if (!data) return;
      setDraft(k);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setUrlParams({ d: k === data.periods.length - 1 ? null : data.periods[k] });
        setDraft(null);
      }, 300);
    },
    [data],
  );

  // Company shown in the right panel: ?c=… (opened from the map, the tables…).
  // Opening it adds a history entry, so Back closes it.
  const ids = useMemo(() => new Set(data?.companies.map((c) => c.id)), [data]);
  const selParam = params.get("c");
  const selected = selParam && ids.has(selParam) ? selParam : null;
  const pushed = useRef(false);
  const setSelected = useCallback((next: string | null) => {
    const cur = urlParam("c");
    if (next === cur) return;
    if (next && !cur) {
      setUrlParams({ c: next }, "push");
      pushed.current = true;
    } else if (!next && pushed.current) {
      pushed.current = false;
      window.history.back();
    } else setUrlParams({ c: next });
  }, []);
  const closeSelected = useCallback(() => setSelected(null), [setSelected]);

  // Back / Forward: the URL is the truth again.
  useEffect(() => {
    const onPop = () => {
      clearTimeout(timer.current);
      setDraft(null);
      pushed.current = false;
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      clearTimeout(timer.current);
    };
  }, []);

  if (meta.error || panel.error) {
    return (
      <main className="page">
        <p className="notice">
          {tx("Dati non disponibili", "Data not available")} ({meta.error ?? panel.error}).{" "}
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (meta.error) meta.retry();
              if (panel.error) panel.retry();
            }}
          >
            {tx("Riprova", "Try again")}
          </button>
        </p>
      </main>
    );
  }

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
              jNow={jNow}
              onPeriod={onPeriod}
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
          <SelectedCompany panel={data} j={j} id={selected} onClose={closeSelected} />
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
    leaf = { idx, id, name: c.name, country: countryAt(c, j), sector: c.sector ?? "other", w: 0, ret: null, dw: null, isNew: false };
  }
  if (!leaf) return null;
  return <CompanyDetail panel={panel} j={j} leaf={leaf} onClose={onClose} />;
}
