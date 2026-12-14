"use client";

import { Fragment, useEffect, useRef } from "react";
import { RIGHT_PANEL_TITLE_ID, RightPanel } from "../shell/RightPanel";
import { useAbout } from "@/lib/data";
import { prettyName } from "@/lib/format";
import { useI18n, type I18n } from "@/lib/i18n";
import type { About } from "@/lib/data";
import type { Lang } from "@/lib/lang";
import { stepPhrase, stepTo } from "@/lib/periods";
import type { Panel } from "@/lib/types";
import { LineChart } from "../LineChart";
import type { Leaf } from "./tree";

interface Props {
  panel: Panel;
  j: number;
  leaf: Leaf;
  onClose: () => void;
}

export function CompanyDetail({ panel, j, leaf, onClose }: Props) {
  const i18n = useI18n();
  const { lang, tx, f } = i18n;
  const about = useAbout(leaf.id);
  const ref = useRef<HTMLDivElement>(null);
  // A new company starts from the top of the panel.
  useEffect(() => {
    const bar = ref.current?.closest(".rb-slot");
    if (bar) bar.scrollTop = 0;
  }, [leaf.id]);
  const i = leaf.idx;
  const c = panel.companies[i];
  const dates = panel.periods.map((p) => new Date(p));

  const weightPts = panel.w[i]
    .map((w, k) => ({ x: dates[k], y: w }))
    .filter((p) => p.y > 0);

  // Price index from the returns between snapshots, over the latest unbroken
  // stay in the index (a company that left and came back starts again from
  // its return). Steps without a price are left out, not counted as 0%.
  let start = Math.max(0, panel.w[i].findLastIndex((w, k) => k <= j && !(w > 0)) + 1);
  if (!(panel.w[i][start] > 0)) start = panel.w[i].findIndex((w) => w > 0);
  const pricePts: { x: Date; y: number }[] = [];
  let level = 100;
  let missing = 0;
  let lastKnown = start; // last snapshot the compounded price reaches
  for (let k = start; k < panel.periods.length && panel.w[i][k] > 0; k++) {
    if (k > start) {
      const r = panel.r[i][k - 1];
      if (r != null) {
        level *= 1 + r;
        lastKnown = k;
      } else missing++;
    }
    pricePts.push({ x: dates[k], y: level });
  }
  const lastPt = pricePts.length - 1 + start; // last snapshot of the stay
  // trailing steps without a price: the figure stops earlier
  const trailing = lastPt - lastKnown;
  const step = stepTo(panel.periods, j);
  const span = stepPhrase(i18n, step);

  const rank =
    panel.companies.reduce((n, _, k) => (panel.w[k][j] > leaf.w ? n + 1 : n), 0) + 1;
  const first = weightPts[0];
  // Log scale when the price moved a lot (otherwise the early years are a flat line).
  const ys = pricePts.map((p) => p.y);
  const logPrice = ys.length > 1 && Math.max(...ys) / Math.min(...ys) > 5;
  const priceChange = lastKnown > start ? level - 100 : null;
  const priceNote = [
    pricePts[0] ? tx(`dal ${pricePts[0].x.getUTCFullYear()}`, `since ${pricePts[0].x.getUTCFullYear()}`) : "",
    priceChange != null && trailing > 0
      ? tx(`fino al ${f.dayShort(panel.periods[lastKnown])}`, `up to ${f.dayShort(panel.periods[lastKnown])}`)
      : "",
    missing - trailing > 0
      ? tx(
          `${f.int(missing - trailing)} ${missing - trailing === 1 ? "periodo" : "periodi"} senza prezzo esclus${missing - trailing === 1 ? "o" : "i"}`,
          `${f.int(missing - trailing)} ${missing - trailing === 1 ? "period" : "periods"} without a price left out`,
        )
      : "",
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <RightPanel onClose={onClose} focusKey={leaf.id}>
    <div ref={ref} className="rb-content stack">
      <div className="rb-head">
        <div>
          <h3 id={RIGHT_PANEL_TITLE_ID} tabIndex={-1}>
            {prettyName(c.name)}
          </h3>
          <p className="sub">
            {f.country(leaf.country)} · {f.sector(c.sector)} ·{" "}
            {leaf.w > 0
              ? `#${rank} ${tx("nell'indice", "in the index")}`
              : tx(`non nell'indice al ${f.dayShort(panel.periods[j])}`, `not in the index on ${f.dayShort(panel.periods[j])}`)}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={tx("Chiudi il pannello", "Close the panel")} title={tx("Chiudi (Esc)", "Close (Esc)")}>
          ×
        </button>
      </div>
      <AboutBlock about={about} lang={lang} tx={tx} f={f} />
      <div className="tiles rb-tiles">
        <div className="tile">
          <div className="label">{tx("Peso", "Weight")}</div>
          <div className="value">{f.pct(leaf.w, 2)}</div>
          <div className="note">
            {first ? tx(`${f.pct(first.y, 2)} nel ${first.x.getUTCFullYear()}`, `${f.pct(first.y, 2)} in ${first.x.getUTCFullYear()}`) : ""}
          </div>
        </div>
        <div className="tile">
          <div className="label">
            {tx("Prezzo", "Price")} {span}
          </div>
          <div className="value">{leaf.ret == null ? "—" : f.signedPct(leaf.ret)}</div>
          <div className="note">
            {tx("in dollari, dividendi esclusi", "in US dollars, excluding dividends")}
            {!step.quarterly && step.prev != null && tx(`; dal ${f.dayShort(panel.periods[step.prev])}`, `; since ${f.dayShort(panel.periods[step.prev])}`)}
          </div>
        </div>
        <div className="tile">
          <div className="label">
            {tx("Variazione relativa del peso", "Relative weight change")} {span}
          </div>
          <div className="value">{leaf.dw == null ? (leaf.isNew ? tx("nuova", "new") : "—") : f.signedPct(leaf.dw)}</div>
          <div className="note">
            {step.prev == null
              ? tx("rispetto al peso precedente", "against the previous weight")
              : tx(
                  `rispetto al peso del ${f.dayShort(panel.periods[step.prev])} (non in punti percentuali)`,
                  `against the weight on ${f.dayShort(panel.periods[step.prev])} (not percentage points)`,
                )}
          </div>
        </div>
        <div className="tile">
          <div className="label">{tx("Prezzo da quando è nell'indice", "Price since it joined the index")}</div>
          <div className="value">{priceChange == null ? "—" : f.signedPct(priceChange)}</div>
          <div className="note">{priceNote}</div>
        </div>
      </div>
      <div className="stack">
        <div>
          <h3>{tx("Peso nell'indice", "Weight in the index")}</h3>
          <LineChart
            ariaLabel={tx(`Peso di ${prettyName(c.name)} nell'indice nel tempo`, `Weight of ${prettyName(c.name)} in the index over time`)}
            series={[{ id: "w", label: tx("Peso", "Weight"), color: "var(--series-1)", points: weightPts }]}
            baseline={0}
            height={150}
            yFormat={(v) => f.pct(v, v < 1 ? 2 : 1)}
            xFormat={(d) => String(d.getUTCFullYear())}
          />
        </div>
        <div>
          <h3>
            {tx("Prezzo (base 100)", "Price (base 100)")}
            {logPrice && <span className="muted small"> · {tx("scala logaritmica", "log scale")}</span>}
          </h3>
          <LineChart
            ariaLabel={tx(`Andamento del prezzo di ${prettyName(c.name)}`, `Price of ${prettyName(c.name)} over time`)}
            series={[{ id: "p", label: tx("Prezzo", "Price"), color: "var(--series-1)", points: pricePts }]}
            baseline={100}
            log={logPrice}
            height={150}
            yFormat={(v) => f.int(Math.round(v))}
            xFormat={(d) => String(d.getUTCFullYear())}
          />
        </div>
      </div>
      {c.isin && <p className="small muted">ISIN {c.isin}</p>}
    </div>
    </RightPanel>
  );
}

const LICENSE = {
  it: "https://creativecommons.org/licenses/by-sa/4.0/deed.it",
  en: "https://creativecommons.org/licenses/by-sa/4.0/",
};

/** Wikipedia intro (quoted, with its licence), a few Wikidata facts and outbound links. */
function AboutBlock({ about, lang, tx, f }: { about: About | null | undefined; lang: Lang; tx: I18n["tx"]; f: I18n["f"] }) {
  if (about === undefined) return <p className="small muted">{tx("Carico la descrizione…", "Loading the description…")}</p>;
  if (!about) return null;
  // Prefer the reader's language, fall back to the other one.
  const wikiLang: Lang | null = about[lang] ? lang : about.it ? "it" : about.en ? "en" : null;
  const wiki = wikiLang ? about[wikiLang] : undefined;
  const wikiUrl = wiki && wikiLang ? `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(wiki.t.replaceAll(" ", "_"))}` : null;
  // Texts missing in the reader's language fall back to English (marked as such).
  const desc = about.d?.[lang] ?? about.d?.en;
  const descLang = about.d?.[lang] ? undefined : "en";
  const hq = about.hq?.[lang] ?? about.hq?.en;
  const hqLang = about.hq?.[lang] ? undefined : "en";
  const facts = [
    about.founded ? tx(`Fondata nel ${about.founded}`, `Founded in ${about.founded}`) : null,
    hq ? (
      <>
        {tx("sede a ", "based in ")}
        <span lang={hqLang}>{hq}</span>
      </>
    ) : null,
    about.employees
      ? tx(`${f.int(about.employees)} dipendenti`, `${f.int(about.employees)} employees`) +
        (about.employeesYear ? ` (${about.employeesYear})` : "")
      : null,
  ].filter(Boolean);
  let host: string | null = null;
  try {
    host = about.web ? new URL(about.web).hostname.replace(/^www\./, "") : null;
  } catch {
    host = null;
  }
  const links = [
    host && about.web ? { href: about.web, label: tx("Sito ufficiale", "Official site"), note: host } : null,
    about.cik
      ? {
          href: `https://www.sec.gov/edgar/browse/?CIK=${about.cik}`,
          label: tx("Bilanci (SEC)", "Annual reports (SEC)"),
          note: "EDGAR",
        }
      : null,
    wikiUrl ? { href: wikiUrl, label: "Wikipedia", note: wikiLang !== lang ? wikiLang : null } : null,
    { href: `https://www.wikidata.org/wiki/${about.qid}`, label: "Wikidata", note: null },
  ].filter((x) => x != null);

  return (
    <div className="about stack">
      {wiki && wikiUrl ? (
        <figure className="about-quote">
          <blockquote cite={wikiUrl} lang={wikiLang ?? undefined}>
            <p>{wiki.x}</p>
          </blockquote>
          <figcaption className="small muted">
            {tx("Da ", "From ")}
            <a href={wikiUrl} target="_blank" rel="noopener noreferrer">
              Wikipedia, «{wiki.t}»
            </a>
            {", "}
            <a href={LICENSE[lang]} target="_blank" rel="license noopener noreferrer">
              CC BY-SA 4.0
            </a>
          </figcaption>
        </figure>
      ) : desc ? (
        <p lang={descLang}>{desc[0].toUpperCase() + desc.slice(1)}.</p>
      ) : null}
      {(facts.length > 0 || about.listings?.length) && (
        <p className="small muted">
          {facts.map((x, k) => (
            <Fragment key={k}>
              {k > 0 && ", "}
              {x}
            </Fragment>
          ))}
          {facts.length > 0 && about.listings?.length ? ". " : ""}
          {about.listings?.length
            ? tx("Quotata: ", "Listed: ") + about.listings.map(([ex, t]) => `${ex} ${t}`).join(", ")
            : ""}
        </p>
      )}
      <div className="about-links">
        {links.map((l) => (
          <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="chip">
            {l.label}
            {l.note && <span className="muted"> · {l.note}</span>} ↗
          </a>
        ))}
      </div>
    </div>
  );
}
