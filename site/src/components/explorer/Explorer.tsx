"use client";

import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from "d3-hierarchy";
import { useEffect, useMemo, useState } from "react";
import { computeAggregate, EMPTY_RULE } from "@/lib/aggregate";
import { prettyName } from "@/lib/format";
import { useI18n, type I18n } from "@/lib/i18n";
import type { Lang } from "@/lib/lang";
import type { Panel } from "@/lib/types";
import { useWidth } from "../useWidth";
import { Flag } from "../Flag";
import { Timeline } from "./Timeline";
import { legendStops, RANGE, textOn, tileColor } from "./color";
import {
  aggregateLeaf,
  buildTree,
  collapse,
  leavesAt,
  pathToCompany,
  resolveFocus,
  restLabel,
  sortedChildren,
  type ColorMode,
  type Dim,
  type Leaf,
  type TNode,
} from "./tree";

export interface ExplorerFocus {
  country: string | null;
  sector: string | null;
}

interface Props {
  panel: Panel;
  j: number;
  onPeriod: (j: number) => void;
  onFocus: (f: ExplorerFocus) => void;
  /** company whose details are open (shared with the rest of the page) */
  selected: string | null;
  onSelect: (id: string | null) => void;
}

const GROUPINGS: { key: string; label: Record<Lang, string>; dims: Dim[] }[] = [
  { key: "c", label: { it: "Paese", en: "Country" }, dims: ["country"] },
  { key: "s", label: { it: "Settore", en: "Sector" }, dims: ["sector"] },
  { key: "cs", label: { it: "Paese › Settore", en: "Country › Sector" }, dims: ["country", "sector"] },
  { key: "sc", label: { it: "Settore › Paese", en: "Sector › Country" }, dims: ["sector", "country"] },
];

const COLORS: { key: ColorMode; label: Record<Lang, string> }[] = [
  { key: "weight", label: { it: "Peso", en: "Weight" } },
  { key: "ret", label: { it: "Prezzo nel trimestre", en: "Quarterly price change" } },
  { key: "dw", label: { it: "Variazione di peso", en: "Weight change" } },
];

const HEAD1 = 20;
const HEAD2 = 15;

/**
 * Below these areas (px²) a tile is too small for its name: the tail of each
 * group goes into an "Altre N" zone, drawn as a gapless mosaic (one cell per
 * company, no labels) that zooms in when clicked.
 */
const MIN_TILE_AREA = 1800;
const MIN_GROUP_AREA = 2600;

type RNode = HierarchyRectangularNode<TNode>;

const squarify = treemapSquarify.ratio(1.25);

/**
 * Squarified tiling, except that a "rest" child takes a full-height band on
 * the right (or a full-width band at the bottom, in tall groups), so the
 * named tiles keep good proportions and the aggregate never takes the
 * top-left spot of the biggest companies.
 */
function tileWithRest(parent: RNode, x0: number, y0: number, x1: number, y1: number) {
  const kids = parent.children ?? [];
  const rest = kids.find((k) => k.data.rest);
  if (!rest || kids.length === 1) return squarify(parent, x0, y0, x1, y1);
  const share = (rest.value ?? 0) / (parent.value || 1);
  const kept = { children: kids.filter((k) => k !== rest), value: (parent.value ?? 0) - (rest.value ?? 0) };
  if (bandOnRight(x1 - x0, y1 - y0, share)) {
    const xs = x1 - (x1 - x0) * share;
    Object.assign(rest, { x0: xs, y0, x1, y1 });
    squarify(kept as unknown as RNode, x0, y0, xs, y1);
  } else {
    const ys = y1 - (y1 - y0) * share;
    Object.assign(rest, { x0, y0: ys, x1, y1 });
    squarify(kept as unknown as RNode, x0, y0, x1, ys);
  }
}

/** Put the band where it leaves the named tiles the thicker rectangle. */
function bandOnRight(w: number, h: number, share: number): boolean {
  return Math.min(w * (1 - share), h) >= Math.min(w, h * (1 - share));
}

/** Thinnest side of the rectangle left to the named tiles once the band is placed. */
function keptThickness(w: number, h: number, share: number): number {
  return Math.max(Math.min(w * (1 - share), h), Math.min(w, h * (1 - share)));
}

const MIN_KEPT_SIDE = 36;

interface Cell {
  node: TNode; // company node
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** the "Altre N" zone the cell belongs to, if any */
  zone?: RNode;
}

/** Lay the companies of an "Altre N" zone out inside it, without gaps. */
function mosaic(zone: RNode): Cell[] {
  const r = zone.data.rest!;
  const h = hierarchy<TNode>({ path: "", dim: "root", code: "", label: "", children: r.items }, (d) => d.children)
    .sum((d) => d.leaf?.w ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  treemap<TNode>()
    .tile(squarify)
    .size([zone.x1 - zone.x0, zone.y1 - zone.y0])
    // a hairline between merged countries / sectors, none between companies
    .paddingInner((d) => (d.depth === 0 && r.kind !== "company" ? 2 : 0))
    // whole pixels, or sub-pixel seams show through as white lines
    .round(true)(h);
  return (h as RNode).leaves().map((c) => ({
    node: c.data,
    x0: zone.x0 + c.x0,
    y0: zone.y0 + c.y0,
    x1: zone.x0 + c.x1,
    y1: zone.y0 + c.y1,
    zone,
  }));
}

function runLayout(node: TNode, width: number, height: number): RNode {
  const h = hierarchy<TNode>(node, (d) => d.children)
    .sum((d) => d.leaf?.w ?? d.rest?.w ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return treemap<TNode>()
    .tile(tileWithRest)
    .size([width, height])
    // paddingOuter sets all four sides, so it must come before paddingTop.
    .paddingOuter((d) => (d.depth === 0 ? 0 : 1))
    .paddingTop((d) => (d.depth === 1 && d.children ? HEAD1 : d.depth === 2 && d.children ? HEAD2 : 0))
    .paddingInner((d) => (d.depth === 0 ? 3 : 1))
    .round(true)(h);
}

/** Two passes: lay everything out, then merge each group's unreadable tail and lay out again. */
function layoutWithRest(node: TNode, width: number, height: number, lang: Lang): RNode {
  const first = runLayout(node, width, height);
  const tiny = new Set<string>();
  for (const parent of first.descendants()) {
    const kids = parent.children;
    if (!kids) continue;
    let cut = kids.findIndex((k) => {
      const area = (k.x1 - k.x0) * (k.y1 - k.y0);
      return area < (k.children ? MIN_GROUP_AREA : MIN_TILE_AREA);
    });
    if (cut < 0 || kids.length - cut < 2) continue;
    // If the named tiles would end up in a sliver next to the band, merge
    // the whole group: one clear "N aziende" block that zooms in on click.
    const restShare = kids.slice(cut).reduce((s, k) => s + (k.value ?? 0), 0) / (parent.value || 1);
    const w = parent.x1 - parent.x0;
    const h = parent.y1 - parent.y0 - (parent.depth === 0 ? 0 : parent.depth === 1 ? HEAD1 : HEAD2);
    if (parent.depth > 0 && keptThickness(w, h, restShare) < MIN_KEPT_SIDE) cut = 0;
    for (const k of kids.slice(cut)) tiny.add(k.data.path);
  }
  return tiny.size ? runLayout(collapse(node, tiny, lang), width, height) : first;
}

export function Explorer({ panel, j, onPeriod, onFocus, selected, onSelect: setSelected }: Props) {
  const i18n = useI18n();
  const { lang, tx, f } = i18n;
  const [ref, width] = useWidth<HTMLDivElement>(900);
  const height = width < 700 ? 440 : 580;
  const [grouping, setGrouping] = useState("c");
  const [color, setColor] = useState<ColorMode>("weight");
  const [focus, setFocusRaw] = useState<string[]>([]);
  // Drill-down into "Altre N" at the top level: start offsets into the sorted children.
  const [tail, setTail] = useState<number[]>([]);
  const [hover, setHover] = useState<Hover | null>(null);
  const [query, setQuery] = useState("");

  const dims = GROUPINGS.find((g) => g.key === grouping)!.dims;
  const hasSectors = panel.companies.some((c) => c.sector);
  const leaves = useMemo(() => leavesAt(panel, j), [panel, j]);
  const indexLevel = useMemo(() => computeAggregate(panel, EMPTY_RULE).level, [panel]);
  const root = useMemo(() => buildTree(leaves, dims, f, tx("Tutto l'indice", "Whole index")), [leaves, dims, f, tx]);
  const chain = useMemo(() => resolveFocus(root, focus), [root, focus]);
  const node = chain[chain.length - 1];

  // Tell the rest of the page which country / sector is in focus.
  const focusCountry = chain.find((n) => n.dim === "country")?.code ?? null;
  const focusSector = chain.find((n) => n.dim === "sector")?.code ?? null;
  useEffect(() => {
    onFocus({ country: focusCountry, sector: focusSector });
  }, [focusCountry, focusSector, onFocus]);

  const setFocus = (f: string[]) => {
    setFocusRaw(f);
    setTail([]);
    setHover(null);
  };

  const sorted = useMemo(() => sortedChildren(node), [node]);
  const tailStart = tail.length ? tail[tail.length - 1] : 0;
  const viewNode = useMemo(
    () => (tailStart ? { ...node, children: sorted.slice(tailStart) } : node),
    [node, sorted, tailStart],
  );
  const restKind = (node.children?.[0]?.dim ?? "company") as "country" | "sector" | "company";

  const layout = useMemo(() => layoutWithRest(viewNode, width, height, lang), [viewNode, width, height, lang]);

  const groups = layout.descendants().filter((d) => d.depth >= 1 && d.children);
  const zones = layout.leaves().filter((d) => d.data.rest);
  const cells = useMemo<Cell[]>(
    () =>
      layout.leaves().flatMap((d) => (d.data.rest ? mosaic(d) : d.data.leaf ? [{ node: d.data, x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 }] : [])),
    [layout],
  );
  const total = node === root && !tail.length ? 100 : (layout.value ?? 0);
  const leafLevel = !node.children?.some((c) => c.children);
  const nInView = cells.length;
  const nNamed = cells.filter((c) => !c.zone).length;

  const zoomTo = (n: RNode) => {
    const extra = n
      .ancestors()
      .reverse()
      .slice(1)
      .map((a) => a.data.path);
    setFocus([...chain.slice(1).map((c) => c.path), ...extra]);
  };

  const goUp = () => {
    if (tail.length) setTail(tail.slice(0, -1));
    else if (chain.length > 1) setFocus(chain.slice(1, -1).map((c) => c.path));
    setHover(null);
  };

  // A named company opens its details where it is; zooming is done with the
  // group headers (or the "more" mosaics, whose tiles are too small to aim at).
  const onCellClick = (c: Cell) => {
    if (c.zone) return onTileClick(c.zone);
    setSelected(c.node.leaf!.id);
  };

  const onTileClick = (t: RNode) => {
    if (t.data.rest) {
      const parent = t.parent!;
      if (parent.depth === 0) {
        // Show only the merged items, in the whole map.
        setTail([...tail, tailStart + (parent.children!.length - 1)]);
        setHover(null);
      } else {
        zoomTo(parent);
      }
      return;
    }
    if (leafLevel) {
      setSelected(t.data.leaf!.id);
      return;
    }
    // Zoom into the top-level group containing the tile.
    const top = t.ancestors().find((a) => a.depth === 1);
    if (top && top.children) zoomTo(top);
  };

  // Esc closes the details, then goes up one level (unless typing in the search box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (selected) setSelected(null);
      else goUp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const matches = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (q.length < 2) return [];
    return leaves
      .filter((l) => l.name.toUpperCase().includes(q) || (panel.companies[l.idx].isin ?? "").includes(q))
      .sort((a, b) => b.w - a.w)
      .slice(0, 8);
  }, [query, leaves, panel]);

  const pick = (l: Leaf) => {
    const p = pathToCompany(root, l.id);
    if (p) setFocus(p);
    setSelected(l.id);
    setQuery("");
  };

  const valueLabel = (l: Leaf) =>
    color === "weight"
      ? f.pct(l.w)
      : color === "ret"
        ? l.ret == null
          ? "—"
          : f.signedPct(l.ret)
        : l.dw == null
          ? l.isNew
            ? tx("nuova", "new")
            : "—"
          : f.signedPct(l.dw);

  return (
    <section className="section" aria-labelledby="exp-h">
      <h2 id="exp-h">{tx("Composizione", "Composition")}</h2>
      <p className="lede">
        {tx(
          "Ogni rettangolo è un'azienda, grande quanto il suo peso nell'indice. Clicca il nome di un gruppo per entrarci e un'azienda per i dettagli; con la timeline sotto la mappa torni indietro nel tempo.",
          "Each rectangle is a company, sized by its weight in the index. Click a group's name to zoom in and a company for details; use the timeline below the map to go back in time.",
        )}
      </p>

      <div className="card stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row">
            <span className="control-label">{tx("Raggruppa per", "Group by")}</span>
            <div className="segmented" role="group" aria-label={tx("Raggruppa per", "Group by")}>
              {GROUPINGS.filter((g) => hasSectors || !g.dims.includes("sector")).map((g) => (
                <button
                  key={g.key}
                  type="button"
                  aria-pressed={grouping === g.key}
                  onClick={() => {
                    setGrouping(g.key);
                    setFocus([]);
                  }}
                >
                  {g.label[lang]}
                </button>
              ))}
            </div>
          </div>
          <div className="row">
            <span className="control-label">{tx("Colore", "Color")}</span>
            <div className="segmented" role="group" aria-label={tx("Colore", "Color")}>
              {COLORS.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={color === c.key}
                  disabled={c.key !== "weight" && j === 0}
                  onClick={() => setColor(c.key)}
                >
                  {c.label[lang]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="row" style={{ justifyContent: "space-between" }}>
          <nav className="crumbs" aria-label={tx("Percorso", "Path")}>
            {[
              ...chain.map((n, k) => ({
                key: n.path || "root",
                label: n.label,
                flag: n.dim === "country" ? n.code : null,
                go: () => setFocus(chain.slice(1, k + 1).map((c) => c.path)),
              })),
              ...tail.map((start, k) => ({
                key: `tail${k}`,
                label: restLabel(restKind, sorted.length - start, lang),
                flag: null,
                go: () => setTail(tail.slice(0, k + 1)),
              })),
            ].map((c, k, all) => (
              <span key={c.key}>
                {k > 0 && <span className="crumb-sep">›</span>}
                {k < all.length - 1 ? (
                  <button type="button" className="crumb" onClick={c.go}>
                    <Flag code={c.flag} />
                    {c.label}
                  </button>
                ) : (
                  <strong>
                    <Flag code={c.flag} />
                    {c.label} <span className="muted">· {f.pct(total, 1)}</span>
                  </strong>
                )}
              </span>
            ))}
          </nav>
          <div className="search">
            <input
              className="input"
              placeholder={tx("Cerca un'azienda…", "Search a company…")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) pick(matches[0]);
                if (e.key === "Escape") setQuery("");
              }}
              aria-label={tx("Cerca un'azienda", "Search a company")}
            />
            {matches.length > 0 && (
              <ul className="suggest" role="listbox">
                {matches.map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => pick(l)}>
                      <span>
                        <Flag code={l.country} />
                        {prettyName(l.name)}
                      </span>
                      <span className="muted">{f.pct(l.w)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div
          ref={ref}
          className="tm"
          style={{ height }}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={tx(
            `Mappa di ${node.label}: aziende raggruppate per ${dims.map((d) => (d === "country" ? "paese" : "settore")).join(" e ")}`,
            `Map of ${node.label}: companies grouped by ${dims.join(" and ")}`,
          )}
        >
          {groups.map((g) => {
            const w = g.x1 - g.x0;
            return (
              <div
                key={g.data.path}
                className={`tm-group d${g.depth}`}
                style={{ left: g.x0, top: g.y0, width: w, height: g.y1 - g.y0 }}
              >
                {w > 36 && (
                  <button
                    type="button"
                    className={`tm-head d${g.depth}`}
                    onClick={() => zoomTo(g)}
                    title={tx(`Entra in ${g.data.label}`, `Zoom into ${g.data.label}`)}
                  >
                    {g.data.dim === "country" && w > 60 && <Flag code={g.data.code} />}
                    {g.data.label} <span className="tm-head-val">{f.pct(g.value ?? 0)}</span>
                  </button>
                )}
              </div>
            );
          })}
          {cells.map((c) => {
            const l = c.node.leaf!;
            const w = c.x1 - c.x0;
            const h = c.y1 - c.y0;
            const fill = c.zone && color === "weight" ? "var(--seq-250)" : tileColor(color, l);
            const isSel = selected === l.id;
            return (
              <div
                // same key in the mosaic and as a named tile: drilling in animates it
                key={l.id}
                className={`tm-tile${c.zone ? " dust" : ""}${isSel ? " sel" : ""}`}
                style={{
                  left: c.x0,
                  top: c.y0,
                  width: Math.max(0, w),
                  height: Math.max(0, h),
                  background: fill,
                  color: c.zone ? undefined : textOn(fill),
                }}
                onPointerMove={(e) => {
                  const r = ref.current?.getBoundingClientRect();
                  if (r) setHover({ x: e.clientX - r.left, y: e.clientY - r.top, node: c.node, zone: c.zone?.data.label });
                }}
                onClick={() => onCellClick(c)}
              >
                {!c.zone && w > 44 && h > 20 && <div className="tm-name">{shortName(l.name)}</div>}
                {!c.zone && w > 44 && h > 36 && <div className="tm-val">{valueLabel(l)}</div>}
              </div>
            );
          })}
          {zones.map((z) => {
            const w = z.x1 - z.x0;
            const h = z.y1 - z.y0;
            const vertical = w < 70 && h > 110;
            const short = !vertical && w < 110;
            const r = z.data.rest!;
            return (
              <div key={z.data.path} className="tm-zone" style={{ left: z.x0, top: z.y0, width: w, height: h }}>
                {(w > 26 || vertical) && h > 18 && (
                  <button
                    type="button"
                    className={`tm-zone-label${vertical ? " vertical" : ""}`}
                    onClick={() => onTileClick(z)}
                    onPointerMove={(e) => {
                      e.stopPropagation();
                      const rr = ref.current?.getBoundingClientRect();
                      if (rr) setHover({ x: e.clientX - rr.left, y: e.clientY - rr.top, node: z.data });
                    }}
                  >
                    {short ? `+${r.leaves.length}` : z.data.label}
                    {!short && <span className="tm-zone-val"> {f.pct(r.w)}</span>}
                  </button>
                )}
              </div>
            );
          })}
          {hover && <Tip hover={hover} width={width} height={height} i18n={i18n} />}
        </div>

        <Timeline periods={panel.periods} j={j} onChange={onPeriod} level={indexLevel} />

        <div className="row small muted" style={{ justifyContent: "space-between" }}>
          <span>
            {tx(`${f.int(nInView)} aziende in questa vista`, `${f.int(nInView)} companies in this view`)}
            {nInView > nNamed &&
              tx(
                ` · ${f.int(nNamed)} con il nome, le altre nel mosaico «Altre» (passaci sopra o cliccalo)`,
                ` · ${f.int(nNamed)} labelled, the rest in the “more” mosaic (hover or click it)`,
              )}
            {!leafLevel && tx(" · clicca un gruppo per ingrandirlo", " · click a group to zoom in")}
            {(chain.length > 1 || tail.length > 0) && tx(" · Esc per tornare su", " · Esc to go back up")}
          </span>
          {color !== "weight" && <Legend mode={color} tx={tx} />}
        </div>
      </div>
    </section>
  );
}

interface Hover {
  x: number;
  y: number;
  node: TNode;
  /** label of the "Altre N" zone the hovered company sits in */
  zone?: string;
}

function Tip({ hover, width, height, i18n }: { hover: Hover; width: number; height: number; i18n: I18n }) {
  const { tx, f } = i18n;
  const rest = hover.node.rest;
  const l = rest ? aggregateLeaf(rest) : hover.node.leaf!;
  const right = hover.x > width - 240;
  const pos = {
    left: right ? undefined : hover.x + 14,
    right: right ? width - hover.x + 14 : undefined,
    top: Math.min(hover.y + 14, height - 140),
  };
  if (rest) {
    const top3 = [...rest.leaves].sort((a, b) => b.w - a.w).slice(0, 3);
    return (
      <div className="tooltip" style={pos}>
        <div className="t-title">{hover.node.label}</div>
        <div className="t-row">
          <span>{tx("Peso complessivo", "Combined weight")}</span>
          <span>{f.pct(l.w, 2)}</span>
        </div>
        {rest.kind !== "company" && (
          <div className="t-row">
            <span>{tx("Aziende", "Companies")}</span>
            <span>{f.int(rest.leaves.length)}</span>
          </div>
        )}
        <div className="t-row">
          <span>{tx("Prezzo nel trimestre (media)", "Quarterly price change (avg.)")}</span>
          <span>{l.ret == null ? "—" : f.signedPct(l.ret)}</span>
        </div>
        <div className="t-row">
          <span>{tx("Variazione di peso", "Weight change")}</span>
          <span>{l.dw == null ? "—" : f.signedPct(l.dw)}</span>
        </div>
        <div className="t-note">
          {tx("Le più grandi:", "Largest:")} {top3.map((x) => shortName(x.name)).join(", ")}…
          <br />
          {tx("Clicca per vederle tutte.", "Click to see them all.")}
        </div>
      </div>
    );
  }
  return (
    <div className="tooltip" style={pos}>
      <div className="t-title">{prettyName(l.name)}</div>
      <div className="t-row">
        <span>
          <Flag code={l.country} />
          {f.country(l.country)}
        </span>
        <span>{f.sector(l.sector)}</span>
      </div>
      <div className="t-row">
        <span>{tx("Peso nell'indice", "Weight in index")}</span>
        <span>{f.pct(l.w, 2)}</span>
      </div>
      <div className="t-row">
        <span>{tx("Prezzo nel trimestre", "Quarterly price change")}</span>
        <span>{l.ret == null ? "—" : f.signedPct(l.ret)}</span>
      </div>
      <div className="t-row">
        <span>{tx("Variazione di peso", "Weight change")}</span>
        <span>{l.dw == null ? (l.isNew ? tx("nuova entrata", "new entry") : "—") : f.signedPct(l.dw)}</span>
      </div>
      {hover.zone && (
        <div className="t-note">{tx(`In «${hover.zone}»: clicca per ingrandire.`, `In “${hover.zone}”: click to zoom in.`)}</div>
      )}
    </div>
  );
}

function Legend({ mode, tx }: { mode: Exclude<ColorMode, "weight">; tx: I18n["tx"] }) {
  const m = RANGE[mode];
  return (
    <span className="legend-div" aria-label={tx(`Scala colori da −${m}% a +${m}%`, `Color scale from −${m}% to +${m}%`)}>
      <span>−{m}%</span>
      <span className="legend-bar" style={{ background: `linear-gradient(90deg, ${legendStops.join(",")})` }} />
      <span>+{m}%</span>
      <span className="swatch" style={{ background: "var(--muted-mark)", marginLeft: 10 }} />
      <span>{tx("n.d.", "n/a")}</span>
    </span>
  );
}

function shortName(name: string): string {
  return prettyName(name)
    .replace(/^the\s+/i, "")
    .replace(/,?\s+(Inc\.?|Incorporated|Corporation|Corp\.?|Co\.?,? Ltd\.?|Ltd\.?|Limited|PLC|AG|SA|S\.A\.|SE|N\.?V\.?|Holdings?|Group|Aktiengesellschaft|Public Limited Company)\.?$/i, "")
    .replace(/,?\s+(Inc\.?|Corporation|Ltd\.?|Holdings?|Co\.?)$/i, "");
}
