import type { Panel } from "./types";

/**
 * An aggregate is a rule that decides, for each snapshot, which companies
 * belong to it. Rules are evaluated per period so "Top 10" means the ten
 * largest *at that date*, not today's ten projected backwards.
 */
export interface AggregateRule {
  countries: Set<string> | null; // null = all countries
  excludeCountries: boolean; // true = countries listed are excluded
  sectors: Set<string> | null; // null = all sectors
  topN: number | null; // keep only the N largest (after the filters)
  skipTop: number | null; // drop the N largest (after the filters)
  include: Set<string> | null; // explicit company ids (overrides the rest)
  exclude: Set<string>; // company ids always removed
}

export const EMPTY_RULE: AggregateRule = {
  countries: null,
  excludeCountries: false,
  sectors: null,
  topN: null,
  skipTop: null,
  include: null,
  exclude: new Set(),
};

/** Company indices (into panel.companies) selected at period j. */
export function members(panel: Panel, rule: AggregateRule, j: number): number[] {
  const out: number[] = [];
  const { companies, w } = panel;
  for (let i = 0; i < companies.length; i++) {
    if (!(w[i][j] > 0)) continue;
    const c = companies[i];
    if (rule.exclude.has(c.id)) continue;
    if (rule.include) {
      if (rule.include.has(c.id)) out.push(i);
      continue;
    }
    if (rule.countries) {
      const inSet = rule.countries.has(c.country);
      if (inSet === rule.excludeCountries) continue;
    }
    if (rule.sectors && !rule.sectors.has(c.sector ?? "other")) continue;
    out.push(i);
  }
  if (rule.topN != null || rule.skipTop != null) {
    out.sort((a, b) => w[b][j] - w[a][j]);
    const from = rule.skipTop ?? 0;
    return out.slice(from, rule.topN != null ? from + rule.topN : undefined);
  }
  return out;
}

/**
 * An aggregate against the index it belongs to, quarter by quarter.
 *
 * Returns are price-only and weighted by the weight at the start of each
 * quarter, over the companies whose price is known in that quarter. The
 * aggregate's contribution plus the rest's adds up exactly to the index return
 * (so `contrib` is the part of the index move produced by the aggregate).
 */
export interface Comparison {
  weight: number[]; // % of the index at each period
  count: number[];
  agg: number[]; // aggregate return per step (fraction), length P-1
  index: number[]; // whole index
  contrib: number[]; // aggregate's contribution to the index return per step
  coverage: number[]; // share of the aggregate's weight with a known return
}

export function compare(panel: Panel, rule: AggregateRule): Comparison {
  const P = panel.periods.length;
  const out: Comparison = { weight: [], count: [], agg: [], index: [], contrib: [], coverage: [] };
  for (let j = 0; j < P; j++) {
    const m = members(panel, rule, j);
    const inAgg = new Set(m);
    let tw = 0;
    for (const i of m) tw += panel.w[i][j];
    out.weight.push(tw);
    out.count.push(m.length);
    if (j === P - 1) break;
    let numA = 0;
    let denA = 0;
    let numR = 0;
    let denR = 0;
    for (let i = 0; i < panel.companies.length; i++) {
      const w = panel.w[i][j];
      const r = panel.r[i][j];
      if (!(w > 0) || r == null) continue;
      if (inAgg.has(i)) {
        numA += w * r;
        denA += w;
      } else {
        numR += w * r;
        denR += w;
      }
    }
    const den = denA + denR;
    out.agg.push(denA > 0 ? numA / denA : 0);
    out.index.push(den > 0 ? (numA + numR) / den : 0);
    out.contrib.push(den > 0 ? numA / den : 0);
    out.coverage.push(tw > 0 ? denA / tw : 1);
  }
  return out;
}

/** Cumulative level (base 100 at `from`) of per-step returns, up to `to`. */
export function levels(returns: number[], from: number, to: number): number[] {
  const out = [100];
  for (let j = from; j < to; j++) out.push(out[out.length - 1] * (1 + returns[j]));
  return out;
}

export interface AggregateSeries {
  weight: number[]; // % of the index at each period
  count: number[];
  /** cumulative price index, base 100 at first period */
  level: number[];
  /** fraction of the aggregate's weight with a known return, per step */
  coverage: number[];
}

export function computeAggregate(panel: Panel, rule: AggregateRule): AggregateSeries {
  const P = panel.periods.length;
  const weight: number[] = [];
  const count: number[] = [];
  const level: number[] = [100];
  const coverage: number[] = [];
  for (let j = 0; j < P; j++) {
    const m = members(panel, rule, j);
    let tw = 0;
    for (const i of m) tw += panel.w[i][j];
    weight.push(tw);
    count.push(m.length);
    if (j < P - 1) {
      let num = 0;
      let den = 0;
      for (const i of m) {
        const r = panel.r[i][j];
        if (r == null) continue;
        num += panel.w[i][j] * r;
        den += panel.w[i][j];
      }
      const ret = den > 0 ? num / den : 0;
      level.push(level[j] * (1 + ret));
      coverage.push(tw > 0 ? den / tw : 0);
    }
  }
  return { weight, count, level, coverage };
}

/** Cumulative index (base 100) of the fund's monthly total returns. */
export function cumulativeMonthly(monthly: { m: string; r: number }[]): { m: string; v: number }[] {
  const out: { m: string; v: number }[] = [];
  let v = 100;
  // Base point: end of the month before the first return.
  if (monthly.length) {
    const [y, mo] = monthly[0].m.split("-").map(Number);
    const prev = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
    out.push({ m: prev, v });
  }
  for (const { m, r } of monthly) {
    v *= 1 + r / 100;
    out.push({ m, v });
  }
  return out;
}

export function annualized(levelStart: number, levelEnd: number, years: number): number {
  if (years <= 0 || levelStart <= 0) return 0;
  return (Math.pow(levelEnd / levelStart, 1 / years) - 1) * 100;
}

export function maxDrawdown(levels: number[]): number {
  let peak = -Infinity;
  let mdd = 0;
  for (const v of levels) {
    peak = Math.max(peak, v);
    mdd = Math.min(mdd, v / peak - 1);
  }
  return mdd * 100;
}
