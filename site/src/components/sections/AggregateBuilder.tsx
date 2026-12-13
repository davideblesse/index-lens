"use client";

import { useMemo, useState } from "react";
import { annualized, compare, EMPTY_RULE, levels, members, type AggregateRule } from "@/lib/aggregate";
import { prettyName } from "@/lib/format";
import { useI18n, type I18n } from "@/lib/i18n";
import type { Lang } from "@/lib/lang";
import type { Panel } from "@/lib/types";
import { LineChart } from "../LineChart";

const EUROPE = new Set([
  "GB", "FR", "DE", "CH", "NL", "SE", "DK", "IT", "ES", "FI", "BE", "NO", "IE", "AT", "PT", "LU",
  "PL", "GR", "CZ", "HU",
]);
// MSCI emerging markets (current and past members), for the ACWI.
const EMERGING = new Set([
  "CN", "TW", "IN", "KR", "BR", "SA", "ZA", "MX", "AE", "ID", "MY", "TH", "PL", "QA", "KW", "TR",
  "PH", "CL", "GR", "HU", "PE", "CZ", "CO", "EG", "RU", "PK", "AR", "MA", "IL",
]);

type Group = "size" | "area" | "sector";
interface Preset {
  key: string;
  group: Group;
  label: (i: I18n) => string;
  rule: () => AggregateRule;
  when?: (p: Panel) => boolean;
}

const GROUPS: { key: Group; label: Record<Lang, string> }[] = [
  { key: "size", label: { it: "Dimensione", en: "Size" } },
  { key: "area", label: { it: "Area", en: "Region" } },
  { key: "sector", label: { it: "Settore", en: "Sector" } },
];

const hasCountry = (c: string) => (p: Panel) => (p.metrics.at(-1)?.countries[c] ?? 0) > 1;
const countries = (cs: string[] | Set<string>, exclude = false) => () => ({
  ...EMPTY_RULE,
  countries: new Set(cs),
  excludeCountries: exclude,
});

// Every rule is evaluated at each date ("top 10" = the ten largest *then*),
// so nothing here depends on knowing today's winners.
const STATIC_PRESETS: Preset[] = [
  { key: "top10", group: "size", label: (i) => i.tx("Prime 10", "Top 10"), rule: () => ({ ...EMPTY_RULE, topN: 10 }) },
  { key: "top50", group: "size", label: (i) => i.tx("Prime 50", "Top 50"), rule: () => ({ ...EMPTY_RULE, topN: 50 }) },
  { key: "extop10", group: "size", label: (i) => i.tx("Tutte tranne le prime 10", "All but the top 10"), rule: () => ({ ...EMPTY_RULE, skipTop: 10 }) },
  { key: "beyond100", group: "size", label: (i) => i.tx("Oltre le prime 100", "Beyond the top 100"), rule: () => ({ ...EMPTY_RULE, skipTop: 100 }) },
  { key: "us", group: "area", label: (i) => i.tx("Stati Uniti", "United States"), rule: countries(["US"]), when: hasCountry("US") },
  { key: "exus", group: "area", label: (i) => i.tx("Senza Stati Uniti", "Without the US"), rule: countries(["US"], true), when: hasCountry("US") },
  { key: "europe", group: "area", label: (i) => i.tx("Europa", "Europe"), rule: countries(EUROPE), when: hasCountry("GB") },
  { key: "jp", group: "area", label: (i) => i.tx("Giappone", "Japan"), rule: countries(["JP"]), when: hasCountry("JP") },
  { key: "em", group: "area", label: (i) => i.tx("Emergenti", "Emerging"), rule: countries(EMERGING), when: (p) => hasCountry("US")(p) && hasCountry("CN")(p) },
  { key: "cn", group: "area", label: (i) => i.tx("Cina", "China"), rule: countries(["CN"]), when: (p) => hasCountry("CN")(p) && !hasCountry("US")(p) },
  { key: "excn", group: "area", label: (i) => i.tx("Senza Cina", "Without China"), rule: countries(["CN"], true), when: (p) => hasCountry("CN")(p) && !hasCountry("US")(p) },
  { key: "tw", group: "area", label: (i) => i.tx("Taiwan", "Taiwan"), rule: countries(["TW"]), when: (p) => hasCountry("TW")(p) && !hasCountry("US")(p) },
  { key: "in", group: "area", label: (i) => i.tx("India", "India"), rule: countries(["IN"]), when: (p) => hasCountry("IN")(p) && !hasCountry("US")(p) },
];

/** The index's largest sectors today, one preset each. */
function sectorPresets(panel: Panel): Preset[] {
  const sectors = Object.entries(panel.metrics.at(-1)?.sectors ?? {})
    .filter(([k]) => k !== "other")
    .slice(0, 6)
    .map(([k]) => k);
  return sectors.map((code) => ({
    key: `sector:${code}`,
    group: "sector",
    label: (i: I18n) => i.f.sector(code),
    rule: () => ({ ...EMPTY_RULE, sectors: new Set([code]) }),
  }));
}

const RANGES: { key: string; label: Record<Lang, string>; years: number }[] = [
  { key: "all", label: { it: "Tutto", en: "All" }, years: Infinity },
  { key: "10y", label: { it: "10 anni", en: "10 years" }, years: 10 },
  { key: "5y", label: { it: "5 anni", en: "5 years" }, years: 5 },
  { key: "3y", label: { it: "3 anni", en: "3 years" }, years: 3 },
  { key: "1y", label: { it: "1 anno", en: "1 year" }, years: 1 },
];

const TOPN = [null, 5, 10, 20, 50, 100, 250] as const;
const YEAR_MS = 365.25 * 24 * 3600 * 1000;

interface Props {
  panel: Panel;
  j: number;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

export function AggregateBuilder({ panel, j, selected, onSelect }: Props) {
  const i18n = useI18n();
  const { lang, tx, f } = i18n;
  const presets = useMemo(
    () => [...STATIC_PRESETS.filter((p) => !p.when || p.when(panel)), ...sectorPresets(panel)],
    [panel],
  );
  const [presetKey, setPresetKey] = useState<string>("top10");
  const [custom, setCustom] = useState<AggregateRule | null>(null);
  const [query, setQuery] = useState("");
  const [range, setRange] = useState("all");

  const activePreset = presets.find((p) => p.key === presetKey) ?? presets[0];
  const rule: AggregateRule = useMemo(() => custom ?? activePreset?.rule() ?? EMPTY_RULE, [custom, activePreset]);
  const ruleKey = custom ? "custom" : activePreset?.key;

  const cmp = useMemo(() => compare(panel, rule), [panel, rule]);
  const current = useMemo(() => members(panel, rule, j), [panel, rule, j]);

  // Analysis window: [s, e] over the snapshots.
  const dates = useMemo(() => panel.periods.map((p) => new Date(p)), [panel]);
  const e = dates.length - 1;
  const span = RANGES.find((r) => r.key === range)!.years;
  const s = Number.isFinite(span)
    ? Math.max(0, dates.findIndex((d) => d.getTime() >= dates[e].getTime() - span * YEAR_MS - 20 * 864e5))
    : 0;
  const years = (dates[e].getTime() - dates[s].getTime()) / YEAR_MS;
  const aggLevel = levels(cmp.agg, s, e);
  const idxLevel = levels(cmp.index, s, e);
  const annAgg = annualized(100, aggLevel.at(-1)!, years);
  const annIdx = annualized(100, idxLevel.at(-1)!, years);
  // Points of index growth produced by the aggregate: sum of level x contribution.
  let pointsAgg = 0;
  for (let k = s; k < e; k++) pointsAgg += idxLevel[k - s] * cmp.contrib[k];
  const pointsIdx = idxLevel.at(-1)! - 100;
  let worstCov = 1;
  let worstAt = -1;
  for (let k = s; k < e; k++) {
    if (cmp.weight[k] > 0 && cmp.coverage[k] < worstCov) {
      worstCov = cmp.coverage[k];
      worstAt = k;
    }
  }

  const label = custom ? tx("Il tuo aggregato", "Your aggregate") : (activePreset?.label(i18n) ?? tx("Aggregato", "Aggregate"));
  const topCountries = Object.keys(panel.metrics[j].countries).slice(0, 16);

  const edit = (patch: Partial<AggregateRule>) => setCustom({ ...(custom ?? rule), ...patch, include: null });
  const sectorCodes = Object.keys(panel.metrics.at(-1)?.sectors ?? {}).filter((k) => k !== "other");
  const toggleSector = (c: string) => {
    const next = new Set(rule.sectors ?? []);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    edit({ sectors: next.size ? next : null });
  };

  const toggleCountry = (c: string) => {
    const base = custom ?? { ...rule, include: null };
    const next = new Set(base.countries ?? []);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    edit({ countries: next.size ? next : null });
  };

  const matches = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (q.length < 2) return [];
    return panel.companies
      .map((c, i) => ({ c, i }))
      .filter(({ c, i }) => panel.w[i][j] > 0 && c.name.toUpperCase().includes(q))
      .slice(0, 6);
  }, [query, panel, j]);

  return (
    <section className="section" aria-labelledby="agg-h">
      <h2 id="agg-h">{tx("Costruisci un aggregato", "Build an aggregate")}</h2>
      <p className="lede">
        {tx(
          "Scegli un gruppo di aziende e confrontalo con l'indice: quanto pesa, come è andato e quanta parte della crescita dell'indice ha prodotto. Ogni regola è applicata a ogni data: «Prime 10» sono le dieci più grandi in quel trimestre, non quelle di oggi portate indietro.",
          "Pick a group of companies and compare it with the index: how much it weighs, how it performed and how much of the index's growth it produced. Every rule is applied at each date: “Top 10” means the ten largest in that quarter, not today's ten projected backwards.",
        )}
      </p>

      <div className="card stack">
        <div className="agg-groups">
          {GROUPS.map((g) => {
            const items = presets.filter((p) => p.group === g.key);
            if (!items.length) return null;
            return (
              <div key={g.key} className="agg-group">
                <span className="agg-group-label">{g.label[lang]}</span>
                <div className="chips" role="group" aria-label={g.label[lang]}>
                  {items.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      className="chip"
                      aria-pressed={ruleKey === p.key}
                      onClick={() => {
                        setCustom(null);
                        setPresetKey(p.key);
                      }}
                    >
                      {p.label(i18n)}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <details>
          <summary className="small" style={{ cursor: "pointer" }}>
            {tx("Personalizza (paesi, settori, prime N, escludi aziende)", "Customise (countries, sectors, top N, exclude companies)")}
          </summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <div className="row small">
              <span className="muted">{tx("Paesi:", "Countries:")}</span>
              <div className="segmented" role="group" aria-label={tx("Modalità paesi", "Country mode")}>
                <button type="button" aria-pressed={!rule.excludeCountries} onClick={() => edit({ excludeCountries: false })}>
                  {tx("solo questi", "only these")}
                </button>
                <button type="button" aria-pressed={rule.excludeCountries} onClick={() => edit({ excludeCountries: true })}>
                  {tx("escludi questi", "exclude these")}
                </button>
              </div>
            </div>
            <div className="chips">
              {topCountries.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="chip"
                  aria-pressed={!!rule.countries?.has(c)}
                  onClick={() => toggleCountry(c)}
                >
                  {f.country(c)}
                </button>
              ))}
            </div>
            <div className="row small">
              <span className="muted">{tx("Settori (solo questi):", "Sectors (only these):")}</span>
            </div>
            <div className="chips">
              {sectorCodes.map((c) => (
                <button key={c} type="button" className="chip" aria-pressed={!!rule.sectors?.has(c)} onClick={() => toggleSector(c)}>
                  {f.sector(c)}
                </button>
              ))}
            </div>
            <div className="row small">
              <label className="control-label">
                {tx("Tieni solo le prime", "Keep only the top")}
                <select
                  className="select"
                  value={rule.topN ?? ""}
                  onChange={(e) => edit({ topN: e.target.value ? Number(e.target.value) : null })}
                >
                  {TOPN.map((n) => (
                    <option key={n ?? "all"} value={n ?? ""}>
                      {n ?? tx("tutte", "all")}
                    </option>
                  ))}
                </select>
                {tx("aziende", "companies")}
              </label>
            </div>
            <div className="stack">
              <input
                className="input"
                placeholder={tx("Escludi un'azienda: cerca per nome…", "Exclude a company: search by name…")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {matches.length > 0 && (
                <div className="chips">
                  {matches.map(({ c }) => (
                    <button
                      key={c.id}
                      type="button"
                      className="chip"
                      onClick={() => {
                        edit({ exclude: new Set([...rule.exclude, c.id]) });
                        setQuery("");
                      }}
                    >
                      − {prettyName(c.name)}
                    </button>
                  ))}
                </div>
              )}
              {rule.exclude.size > 0 && (
                <div className="chips">
                  <span className="small muted">{tx("Escluse:", "Excluded:")}</span>
                  {[...rule.exclude].map((id) => {
                    const c = panel.companies.find((x) => x.id === id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className="chip"
                        aria-pressed
                        title={tx("Rimuovi esclusione", "Remove exclusion")}
                        onClick={() => {
                          const next = new Set(rule.exclude);
                          next.delete(id);
                          edit({ exclude: next });
                        }}
                      >
                        {c ? prettyName(c.name) : id} ×
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {custom && (
              <button type="button" className="btn" onClick={() => setCustom(null)}>
                {tx("Torna agli aggregati pronti", "Back to ready-made aggregates")}
              </button>
            )}
          </div>
        </details>
      </div>

      <div className="row agg-range">
        <span className="small muted">{tx("Periodo di analisi", "Analysis period")}</span>
        <div className="segmented" role="group" aria-label={tx("Periodo di analisi", "Analysis period")}>
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>
              {r.label[lang]}
            </button>
          ))}
        </div>
        <span className="small muted">
          {f.month(panel.periods[s])} – {f.month(panel.periods[e])}
        </span>
      </div>

      <div className="tiles" style={{ marginTop: 12 }}>
        <div className="tile">
          <div className="label">{tx("Peso nell'indice", "Weight in the index")}</div>
          <div className="value">{f.pct(cmp.weight[j], 1)}</div>
          <div className="note">
            {tx(
              `${f.int(cmp.count[j])} aziende al ${f.dayShort(panel.periods[j])}; ${f.pct(cmp.weight[s], 1)} a ${f.month(panel.periods[s])}`,
              `${f.int(cmp.count[j])} companies on ${f.dayShort(panel.periods[j])}; ${f.pct(cmp.weight[s], 1)} in ${f.month(panel.periods[s])}`,
            )}
          </div>
        </div>
        <div className="tile">
          <div className="label">{tx("Rendimento annuo del gruppo", "Group annual return")}</div>
          <div className="value">{f.signedPct(annAgg)}</div>
          <div className="note">{tx("solo prezzo, dividendi esclusi", "price only, dividends excluded")}</div>
        </div>
        <div className="tile">
          <div className="label">{tx("Rendimento annuo dell'indice", "Index annual return")}</div>
          <div className="value">{f.signedPct(annIdx)}</div>
          <div className="note">
            {tx("il gruppo fa", "the group does")} {f.signedPct(annAgg - annIdx).replace("%", "")} {tx("punti percentuali l'anno", "percentage points a year")}
          </div>
        </div>
        <div className="tile">
          <div className="label">{tx("Contributo alla crescita", "Share of the index's growth")}</div>
          <div className="value">{pointsIdx > 5 ? f.pct((pointsAgg / pointsIdx) * 100, 1) : `${f.signedPct(pointsAgg).replace("%", "")}`}</div>
          <div className="note">
            {tx(
              `${f.signedPct(pointsAgg).replace("%", "")} punti dei ${f.signedPct(pointsIdx).replace("%", "")} guadagnati dall'indice`,
              `${f.signedPct(pointsAgg).replace("%", "")} of the ${f.signedPct(pointsIdx).replace("%", "")} points gained by the index`,
            )}
          </div>
        </div>
      </div>

      <div className="grid-2-even" style={{ marginTop: 12 }}>
        <div className="card">
          <h3>{tx("Peso nell'indice", "Weight in the index")}</h3>
          <p className="sub">{tx("% dell'indice a ogni fotografia trimestrale", "% of the index at each quarterly snapshot")}</p>
          <LineChart
            ariaLabel={tx(`Peso di ${label} nell'indice nel tempo`, `Weight of ${label} in the index over time`)}
            series={[
              {
                id: "w",
                label,
                color: "var(--series-1)",
                points: cmp.weight.slice(s, e + 1).map((v, k) => ({ x: dates[s + k], y: v })),
              },
            ]}
            baseline={0}
            yFormat={(v) => (Number.isInteger(v) ? `${f.int(v)}%` : f.pct(v, 1))}
            xFormat={(d) => String(d.getUTCFullYear())}
          />
        </div>
        <div className="card">
          <h3>{tx("Andamento: il gruppo e l'indice", "Performance: the group and the index")}</h3>
          <p className="sub">
            {tx(
              "Solo prezzo, trimestrale, base 100; scala logaritmica: distanze uguali sono variazioni percentuali uguali",
              "Price only, quarterly, base 100; log scale: equal distances are equal percentage changes",
            )}
          </p>
          <LineChart
            ariaLabel={tx(`Andamento di ${label} rispetto all'indice`, `Performance of ${label} against the index`)}
            series={[
              { id: "agg", label, color: "var(--series-1)", points: aggLevel.map((v, k) => ({ x: dates[s + k], y: v })) },
              {
                id: "index",
                label: tx("Indice", "Index"),
                color: "var(--series-2)",
                points: idxLevel.map((v, k) => ({ x: dates[s + k], y: v })),
              },
            ]}
            baseline={100}
            log
            yFormat={(v) => String(Math.round(v))}
            xFormat={(d) => String(d.getUTCFullYear())}
          />
          {worstAt >= 0 && worstCov < 0.9 && (
            <p className="small muted">
              {tx(
                `Nota: tra ${f.month(panel.periods[worstAt])} e ${f.month(panel.periods[worstAt + 1])} il prezzo è ricostruibile solo per il ${f.pct(worstCov * 100, 1)} del peso del gruppo; in quel trimestre l'andamento è meno affidabile.`,
                `Note: between ${f.month(panel.periods[worstAt])} and ${f.month(panel.periods[worstAt + 1])} the price can be rebuilt for only ${f.pct(worstCov * 100, 1)} of the group's weight; that quarter is less reliable.`,
              )}
            </p>
          )}
        </div>
      </div>

      <details className="card" style={{ marginTop: 12 }}>
        <summary className="small" style={{ cursor: "pointer" }}>
          {tx(
            `Le ${f.int(Math.min(current.length, 25))} aziende più grandi dell'aggregato`,
            `The ${f.int(Math.min(current.length, 25))} largest companies in the aggregate`,
          )}
        </summary>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="data">
            <thead>
              <tr>
                <th>{tx("Azienda", "Company")}</th>
                <th>{tx("Paese", "Country")}</th>
                <th className="num">{tx("Peso nell'indice", "Weight in index")}</th>
              </tr>
            </thead>
            <tbody>
              {current
                .slice()
                .sort((a, b) => panel.w[b][j] - panel.w[a][j])
                .slice(0, 25)
                .map((i) => (
                  <tr
                    key={panel.companies[i].id}
                    className="ct-link"
                    aria-selected={panel.companies[i].id === selected}
                    tabIndex={0}
                    onClick={() => onSelect(panel.companies[i].id === selected ? null : panel.companies[i].id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onSelect(panel.companies[i].id);
                    }}
                  >
                    <td className="name">{prettyName(panel.companies[i].name)}</td>
                    <td>{f.country(panel.companies[i].country)}</td>
                    <td className="num">{f.pct(panel.w[i][j], 2)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
