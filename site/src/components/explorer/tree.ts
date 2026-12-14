import type { Fmt } from "@/lib/format";
import type { Lang } from "@/lib/lang";
import { countryAt, type Panel } from "@/lib/types";

export type Dim = "country" | "sector";
export type ColorMode = "weight" | "ret" | "dw";

export interface Leaf {
  idx: number; // index into panel.companies
  id: string;
  name: string;
  country: string;
  sector: string;
  w: number; // % of index
  ret: number | null; // price change since the previous snapshot (usually a quarter), %
  dw: number | null; // relative weight change since the previous snapshot, % (not percentage points)
  isNew: boolean;
}

export interface Rest {
  /** what the merged items are */
  kind: Dim | "company";
  /** number of merged items (companies, countries or sectors) */
  n: number;
  /** the merged nodes themselves (companies or whole groups) */
  items: TNode[];
  /** all companies inside the merged items */
  leaves: Leaf[];
  w: number;
}

export interface TNode {
  /** unique path id, e.g. "country:US/sector:tech" ("" for the root) */
  path: string;
  dim: Dim | "root" | "company" | "rest";
  code: string;
  label: string;
  children?: TNode[];
  leaf?: Leaf;
  /** set on synthetic "other N items" nodes that stand in for many tiny ones */
  rest?: Rest;
}

/** Leaves at snapshot j, with the changes since the previous snapshot when available. */
export function leavesAt(panel: Panel, j: number): Leaf[] {
  const out: Leaf[] = [];
  panel.companies.forEach((c, i) => {
    const w = panel.w[i][j];
    if (!(w > 0)) return;
    const wPrev = j > 0 ? panel.w[i][j - 1] : null;
    const r = j > 0 ? panel.r[i][j - 1] : null;
    out.push({
      idx: i,
      id: c.id,
      name: c.name,
      country: countryAt(c, j),
      sector: c.sector ?? "other",
      w,
      ret: r == null ? null : r * 100,
      dw: wPrev != null && wPrev > 0 ? (w / wPrev - 1) * 100 : null,
      isNew: j > 0 && !(wPrev != null && wPrev > 0),
    });
  });
  return out;
}


/** Nest leaves by the given dimensions (e.g. ["country", "sector"]). */
export function buildTree(leaves: Leaf[], dims: Dim[], f: Fmt, rootLabel: string): TNode {
  const labelOf = (dim: Dim, code: string) => (dim === "country" ? f.country(code) : f.sector(code));
  const build = (items: Leaf[], level: number, prefix: string): TNode[] => {
    if (level >= dims.length) {
      return items.map((l) => ({ path: `${prefix}company:${l.id}`, dim: "company", code: l.id, label: l.name, leaf: l }));
    }
    const dim = dims[level];
    const groups = new Map<string, Leaf[]>();
    for (const l of items) {
      const k = l[dim];
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(l);
    }
    return [...groups.entries()].map(([code, list]) => {
      const path = `${prefix}${dim}:${code}`;
      return { path, dim, code, label: labelOf(dim, code), children: build(list, level + 1, `${path}/`) };
    });
  };
  return { path: "", dim: "root", code: "", label: rootLabel, children: build(leaves, 0, "") };
}

/** Follow a list of path ids from the root; stops at the deepest valid node. */
export function resolveFocus(root: TNode, focus: string[]): TNode[] {
  const chain: TNode[] = [root];
  let node = root;
  for (const p of focus) {
    const next = node.children?.find((c) => c.path === p);
    if (!next || !next.children) break;
    chain.push(next);
    node = next;
  }
  return chain;
}

/** Path ids from the root to the group containing a company. */
export function pathToCompany(root: TNode, id: string): string[] | null {
  const walk = (node: TNode, acc: string[]): string[] | null => {
    for (const c of node.children ?? []) {
      if (c.leaf?.id === id) return acc;
      if (c.children) {
        const found = walk(c, [...acc, c.path]);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(root, []);
}

export function leavesOf(n: TNode): Leaf[] {
  if (n.leaf) return [n.leaf];
  if (n.rest) return n.rest.leaves;
  return (n.children ?? []).flatMap(leavesOf);
}

export function weightOf(n: TNode): number {
  return leavesOf(n).reduce((s, l) => s + l.w, 0);
}

/** Children sorted by weight, heaviest first (the order the treemap lays them out). */
export function sortedChildren(n: TNode): TNode[] {
  return [...(n.children ?? [])].sort((a, b) => weightOf(b) - weightOf(a));
}

export function restLabel(kind: Rest["kind"], n: number, lang: Lang): string {
  if (lang === "en") return `${n} more ${kind === "country" ? "countries" : kind === "sector" ? "sectors" : "companies"}`;
  if (kind === "country") return `Altri ${n} paesi`;
  if (kind === "sector") return `Altri ${n} settori`;
  return `Altre ${n} aziende`;
}

function allLabel(kind: Rest["kind"], n: number, lang: Lang): string {
  if (kind === "country") return lang === "en" ? `${n} countries` : `${n} paesi`;
  if (kind === "sector") return lang === "en" ? `${n} sectors` : `${n} settori`;
  return lang === "en" ? `${n} companies` : `${n} aziende`;
}

/**
 * Replace, under every internal node, the children listed in `tiny` with a
 * single "rest" node (only when at least two would be merged).
 */
export function collapse(node: TNode, tiny: Set<string>, lang: Lang): TNode {
  if (!node.children) return node;
  const keep: TNode[] = [];
  const merged: TNode[] = [];
  for (const c of node.children) (tiny.has(c.path) ? merged : keep).push(c);
  const kids = (merged.length >= 2 ? keep : node.children).map((c) => collapse(c, tiny, lang));
  if (merged.length >= 2) {
    const kind = merged[0].dim as Rest["kind"];
    const leaves = merged.flatMap(leavesOf);
    kids.push({
      path: `${node.path}/rest`,
      dim: "rest",
      code: "",
      label: keep.length ? restLabel(kind, merged.length, lang) : allLabel(kind, merged.length, lang),
      rest: { kind, n: merged.length, items: merged, leaves, w: leaves.reduce((s, l) => s + l.w, 0) },
    });
  }
  return { ...node, children: kids };
}

/** Weight-aware aggregate of many leaves, so a "rest" tile can be colored like one. */
export function aggregateLeaf(r: Rest): Leaf {
  let wRet = 0;
  let sRet = 0;
  let w = 0;
  let wPrev = 0;
  let anyPrev = false;
  for (const l of r.leaves) {
    if (l.ret != null) {
      wRet += l.w;
      sRet += l.w * l.ret;
    }
    if (l.dw != null || l.isNew) {
      anyPrev = true;
      w += l.w;
      wPrev += l.dw != null ? l.w / (1 + l.dw / 100) : 0;
    }
  }
  return {
    idx: -1,
    id: "rest",
    name: "",
    country: "",
    sector: "",
    w: r.w,
    ret: wRet > 0 ? sRet / wRet : null,
    dw: anyPrev && wPrev > 0 ? (w / wPrev - 1) * 100 : null,
    isNew: false,
  };
}
