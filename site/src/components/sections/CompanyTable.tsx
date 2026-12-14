"use client";

import { memo, useMemo, useState } from "react";
import { prettyName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { periodBefore, stepTo } from "@/lib/periods";
import { countryAt, type Panel } from "@/lib/types";
import type { ExplorerFocus } from "../explorer/Explorer";
import { Flag } from "../Flag";

interface Props {
  panel: Panel;
  j: number;
  focus: ExplorerFocus;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

type SortKey = "rank" | "name" | "w" | "dw" | "ret" | "ret1y";
type Status = "all" | "new" | "gone";
const PAGE = 50;
const SIZES = [null, 10, 50, 100, 250, 500] as const;

interface Row {
  i: number;
  rank: number | null; // null = no longer in the index
  w: number; // weight now; for removed companies, the weight they had
  cum: number | null; // cumulative weight down to this rank
  dw: number | null; // change in weight, percentage points
  ret: number | null; // price change since the previous snapshot, %
  ret1y: number | null; // price change since the snapshot a year earlier, %
  isNew: boolean;
  gone: boolean;
}

export const CompanyTable = memo(function CompanyTable({ panel, j, focus, selected, onSelect }: Props) {
  const { lang, tx, f } = useI18n();
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState<string | null>(focus.country);
  const [sector, setSector] = useState<string | null>(focus.sector);
  const [size, setSize] = useState<number | null>(null);
  const [statusRaw, setStatus] = useState<Status>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "w", desc: true });
  const [limit, setLimit] = useState(PAGE);
  const step = stepTo(panel.periods, j);
  const prev = step.prev;
  // New entries and removals need a previous snapshot: without one, show the index.
  const status: Status = prev == null ? "all" : statusRaw;
  if (prev == null && statusRaw !== "all") setStatus("all");
  // The snapshot about a year earlier, found by date (snapshots are not always a quarter apart).
  const yearAgo = periodBefore(panel.periods, j, 12);

  // Zooming the map into a country / sector also filters the table
  // (the filters stay editable here).
  const [seenFocus, setSeenFocus] = useState(focus);
  if (seenFocus !== focus) {
    setSeenFocus(focus);
    setCountry(focus.country);
    setSector(focus.sector);
    setLimit(PAGE);
  }

  // Every company in this snapshot or the previous one, with its figures.
  const all = useMemo(() => {
    const present = panel.companies.map((_, i) => i).filter((i) => panel.w[i][j] > 0);
    present.sort((a, b) => panel.w[b][j] - panel.w[a][j]);
    const ret1y = (i: number) => {
      if (yearAgo == null) return null;
      let g = 1;
      for (let k = yearAgo; k < j; k++) {
        const r = panel.r[i][k];
        if (r == null || !(panel.w[i][k] > 0)) return null;
        g *= 1 + r;
      }
      return (g - 1) * 100;
    };
    const out: Row[] = [];
    let cum = 0;
    present.forEach((i, k) => {
      const w = panel.w[i][j];
      cum += w;
      const wPrev = prev != null ? panel.w[i][prev] : 0;
      const r = prev != null ? panel.r[i][prev] : null;
      out.push({
        i,
        rank: k + 1,
        w,
        cum,
        dw: prev != null ? w - (wPrev > 0 ? wPrev : 0) : null,
        ret: r != null && wPrev > 0 ? r * 100 : null,
        ret1y: ret1y(i),
        isNew: prev != null && !(wPrev > 0),
        gone: false,
      });
    });
    if (prev != null) {
      panel.companies.forEach((_, i) => {
        const wPrev = panel.w[i][prev];
        if (wPrev > 0 && !(panel.w[i][j] > 0)) {
          const r = panel.r[i][prev];
          out.push({
            i,
            rank: null,
            w: wPrev,
            cum: null,
            dw: -wPrev,
            ret: r != null ? r * 100 : null,
            ret1y: null,
            isNew: false,
            gone: true,
          });
        }
      });
    }
    return out;
  }, [panel, j, prev, yearAgo]);

  const countries = useMemo(() => Object.entries(panel.metrics[j].countries), [panel, j]);
  const sectors = useMemo(() => Object.entries(panel.metrics[j].sectors ?? {}), [panel, j]);

  const rows = useMemo(() => {
    const q = query.trim().toUpperCase();
    const out = all.filter((r) => {
      const c = panel.companies[r.i];
      if (status === "new" ? !r.isNew : status === "gone" ? !r.gone : r.gone) return false;
      if (size != null && (r.rank == null || r.rank > size)) return false;
      if (country && countryAt(c, j) !== country) return false;
      if (sector && (c.sector ?? "other") !== sector) return false;
      if (q && !c.name.toUpperCase().includes(q) && !(c.isin ?? "").includes(q)) return false;
      return true;
    });
    const dir = sort.desc ? -1 : 1;
    const val = (r: Row): number | null => (sort.key === "rank" || sort.key === "name" ? r.rank : r[sort.key]);
    out.sort((a, b) => {
      if (sort.key === "name") return dir * panel.companies[a.i].name.localeCompare(panel.companies[b.i].name);
      const va = val(a);
      const vb = val(b);
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1; // blanks last
      return dir * (va - vb);
    });
    return out;
  }, [all, panel, j, query, status, size, country, sector, sort]);

  const total = rows.reduce((s, r) => s + r.w, 0);
  const nNew = all.filter((r) => r.isNew).length;
  const nGone = all.filter((r) => r.gone).length;
  const filtered = !!(query || country || sector || size || status !== "all");

  const reset = () => {
    setQuery("");
    setCountry(null);
    setSector(null);
    setSize(null);
    setStatus("all");
    setLimit(PAGE);
  };

  // Price columns: their span depends on the dates of the snapshots compared.
  const retLabel = step.quarterly ? tx("Prezzo 3 mesi", "Price 3m") : tx(`Prezzo ${step.months} mesi`, `Price ${step.months}m`);
  const retTitle =
    prev == null
      ? tx("Nessuna fotografia precedente", "No previous snapshot")
      : tx(
          `Variazione del prezzo dalla fotografia del ${f.day(panel.periods[prev])}, in dollari`,
          `Price change since the snapshot of ${f.day(panel.periods[prev])}, in US dollars`,
        );
  const ret1yTitle =
    yearAgo == null
      ? tx("Nessuna fotografia di circa un anno prima", "No snapshot from about a year earlier")
      : tx(
          `Variazione del prezzo dalla fotografia del ${f.day(panel.periods[yearAgo])}, in dollari`,
          `Price change since the snapshot of ${f.day(panel.periods[yearAgo])}, in US dollars`,
        );

  const exportCsv = () => {
    // Italian spreadsheets expect ";" between fields and "," for decimals.
    const it = lang === "it";
    const sep = it ? ";" : ",";
    const head = [
      tx("Posizione", "Rank"),
      tx("Azienda", "Company"),
      "ISIN",
      tx("Paese", "Country"),
      tx("Settore", "Sector"),
      tx("Peso %", "Weight %"),
      tx("Peso cumulato %", "Cumulative weight %"),
      tx("Variazione del peso (pp)", "Weight change (pp)"),
      `${retLabel} %`,
      `${tx("Prezzo 1 anno", "Price 1y")} %`,
    ];
    const num = (v: number | null, d: number) => (v == null ? "" : it ? v.toFixed(d).replace(".", ",") : v.toFixed(d));
    const esc = (s: string) => (s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
    const lines = rows.map((r) => {
      const c = panel.companies[r.i];
      return [
        r.rank == null ? "" : String(r.rank),
        prettyName(c.name),
        c.isin ?? "",
        f.country(countryAt(c, j)),
        f.sector(c.sector),
        num(r.w, 4),
        num(r.cum, 4),
        num(r.dw, 4),
        num(r.ret, 2),
        num(r.ret1y, 2),
      ]
        .map(esc)
        .join(sep);
    });
    // BOM: Excel reads the file as UTF-8 (accents, non-Latin names)
    const text = "\uFEFF" + [head.map(esc).join(sep), ...lines].join("\r\n") + "\r\n";
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tx("aziende", "companies")}-${panel.periods[j]}${status === "gone" ? tx("-uscite", "-removed") : status === "new" ? tx("-nuove", "-added") : ""}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // revoking right away can cancel the download in some browsers
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const header = (key: SortKey, label: string, num = true, title?: string, cls = "") => (
    <th
      className={[num ? "num" : "", cls].join(" ").trim() || undefined}
      aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}
      title={title}
    >
      <button
        type="button"
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "name" && key !== "rank" }))}
      >
        {label}
        {sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );

  const signed = (v: number | null, digits: 1 | 2 = 1, cls = "", pts = false) => {
    const text = v == null ? "—" : pts ? f.signedPts(v, digits) : f.signedPct(v, digits);
    const tone = v == null ? "muted" : text.startsWith("+") ? "pos" : text.startsWith("−") ? "neg" : "";
    return <td className={`num ${cls} ${tone}`}>{text}</td>;
  };

  const pick = (v: string, set: (x: string | null) => void) => {
    set(v || null);
    setLimit(PAGE);
  };

  return (
    <section className="section" aria-labelledby="tab-h">
      <h2 id="tab-h">{tx("Tutte le aziende", "All companies")}</h2>
      <p className="lede">
        {tx(
          `Cerca, filtra e ordina le aziende dell'indice al ${f.day(panel.periods[j])}; clicca una riga per aprire i dettagli. Le variazioni sono rispetto alla fotografia precedente${prev != null ? ` (${f.day(panel.periods[prev])}${step.quarterly ? "" : `, ${step.months} mesi prima`})` : ""}; quelle del peso sono in punti percentuali (pp).`,
          `Search, filter and sort the index's companies on ${f.day(panel.periods[j])}; click a row to open its details. Changes are against the previous snapshot${prev != null ? ` (${f.day(panel.periods[prev])}${step.quarterly ? "" : `, ${step.months} months earlier`})` : ""}; weight changes are in percentage points (pp).`,
        )}
      </p>

      <div className="card stack ct-filters">
        <div className="row ct-controls">
          <input
            className="input ct-search"
            type="search"
            placeholder={tx("Cerca per nome o ISIN…", "Search by name or ISIN…")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            aria-label={tx("Cerca un'azienda", "Search a company")}
          />
          <select
            className="select"
            value={country ?? ""}
            onChange={(e) => pick(e.target.value, setCountry)}
            aria-label={tx("Paese", "Country")}
          >
            <option value="">{tx("Tutti i paesi", "All countries")}</option>
            {countries.map(([c, w]) => (
              <option key={c} value={c}>
                {f.country(c)} · {f.pct(w, 1)}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={sector ?? ""}
            onChange={(e) => pick(e.target.value, setSector)}
            aria-label={tx("Settore", "Sector")}
          >
            <option value="">{tx("Tutti i settori", "All sectors")}</option>
            {sectors.map(([s, w]) => (
              <option key={s} value={s}>
                {f.sector(s)} · {f.pct(w, 1)}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={size ?? ""}
            onChange={(e) => {
              setSize(e.target.value ? Number(e.target.value) : null);
              setLimit(PAGE);
            }}
            aria-label={tx("Dimensione", "Size")}
          >
            {SIZES.map((n) => (
              <option key={n ?? "all"} value={n ?? ""}>
                {n == null ? tx("Tutte le dimensioni", "Any size") : tx(`Prime ${n}`, `Top ${n}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="row ct-controls" style={{ justifyContent: "space-between" }}>
          <div className="segmented" role="group" aria-label={tx("Stato", "Status")}>
            <button type="button" aria-pressed={status === "all"} onClick={() => setStatus("all")}>
              {tx("Nell'indice", "In the index")}
            </button>
            <button type="button" aria-pressed={status === "new"} disabled={prev == null} onClick={() => setStatus("new")}>
              {tx("Nuove entrate", "Added")} <span className="muted">{f.int(nNew)}</span>
            </button>
            <button type="button" aria-pressed={status === "gone"} disabled={prev == null} onClick={() => setStatus("gone")}>
              {tx("Uscite", "Removed")} <span className="muted">{f.int(nGone)}</span>
            </button>
          </div>
          <div className="row">
            {filtered && (
              <button type="button" className="btn" onClick={reset}>
                {tx("Azzera filtri", "Clear filters")}
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={exportCsv}
              title={tx("Scarica le righe filtrate in CSV", "Download the filtered rows as CSV")}
            >
              {tx("Scarica CSV", "Download CSV")}
            </button>
          </div>
        </div>
      </div>

      <p className="small muted ct-summary" aria-live="polite">
        {status === "gone"
          ? tx(
              `${f.int(rows.length)} aziende uscite dopo il ${f.day(panel.periods[prev ?? j])}; il peso è quello che avevano allora.`,
              `${f.int(rows.length)} companies removed after ${f.day(panel.periods[prev ?? j])}; the weight is the one they had then.`,
            )
          : status === "new"
            ? tx(
                `${f.int(rows.length)} aziende entrate dopo il ${f.day(panel.periods[prev ?? j])}, ${f.pct(total, 1)} dell'indice.`,
                `${f.int(rows.length)} companies added after ${f.day(panel.periods[prev ?? j])}, ${f.pct(total, 1)} of the index.`,
              )
            : tx(
                `${f.int(rows.length)} aziende, ${f.pct(total, 1)} dell'indice.`,
                `${f.int(rows.length)} companies, ${f.pct(total, 1)} of the index.`,
              )}
      </p>

      <div className="card table-wrap ct-wrap" style={{ padding: 0 }}>
        <table className="data ct">
          <thead>
            <tr>
              {header("rank", "#")}
              {header("name", tx("Azienda", "Company"), false)}
              <th className="ct-hide-sm">{tx("Paese", "Country")}</th>
              <th className="ct-hide-md">{tx("Settore", "Sector")}</th>
              {header("w", tx("Peso", "Weight"))}
              <th
                className="num ct-hide-md"
                title={tx("Peso di questa azienda e di tutte quelle più grandi", "Weight of this company and of all the larger ones")}
              >
                {tx("Cumulato", "Cumulative")}
              </th>
              {header(
                "dw",
                tx("Δ peso (pp)", "Δ weight (pp)"),
                true,
                tx("Variazione del peso in punti percentuali (pp): peso di oggi meno peso precedente", "Change in weight in percentage points (pp): current weight minus previous weight"),
                "ct-hide-sm",
              )}
              {header("ret", retLabel, true, retTitle)}
              {header("ret1y", tx("Prezzo 1 anno", "Price 1y"), true, ret1yTitle, "ct-hide-sm")}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r) => {
              const c = panel.companies[r.i];
              const open = () => onSelect(c.id === selected ? null : c.id);
              return (
                <tr
                  key={c.id}
                  className="ct-link"
                  aria-selected={c.id === selected}
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      open();
                    }
                  }}
                >
                  <td className="num muted">{r.rank ?? "—"}</td>
                  <td className="name">
                    <span className="ct-name">
                      <Flag code={countryAt(c, j)} />
                      <span>
                        {prettyName(c.name)}
                        {r.isNew && <span className="badge">{tx("nuova", "new")}</span>}
                        {r.gone && <span className="badge">{tx("uscita", "removed")}</span>}
                      </span>
                    </span>
                  </td>
                  <td className="ct-hide-sm">{f.country(countryAt(c, j))}</td>
                  <td className="ct-hide-md">{f.sector(c.sector)}</td>
                  <td className={`num${r.gone ? " muted" : ""}`}>{f.pct(r.w, 2)}</td>
                  <td className="num muted ct-hide-md">{r.cum == null ? "—" : f.pct(r.cum, 1)}</td>
                  {signed(r.dw, 2, "ct-hide-sm", true)}
                  {signed(r.ret)}
                  {signed(r.ret1y, 1, "ct-hide-sm")}
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="muted" style={{ textAlign: "center", padding: 24 }}>
                  {tx("Nessuna azienda con questi filtri.", "No company matches these filters.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE * 4)}>
            {tx(`Mostra altre (${f.int(rows.length - limit)} rimanenti)`, `Show more (${f.int(rows.length - limit)} left)`)}
          </button>
          <button type="button" className="btn" onClick={() => setLimit(rows.length)}>
            {tx("Mostra tutte", "Show all")}
          </button>
        </div>
      )}
    </section>
  );
});
