/** Shapes of the JSON files produced by the Python pipeline. */

/** One month of fund total return (%), as reported by the fund on Form N-PORT. */
export interface MonthlyReturn {
  m: string;
  r: number;
}

export type FundId = "world" | "em" | "acwi";

export interface FundMeta {
  id: FundId;
  index: string;
  etf: string;
  issuer: string;
  latest: string;
  first: string;
  /** fund monthly total return, in % */
  monthly: MonthlyReturn[];
  summary: FundSummary;
}

export interface SnapshotDigest {
  period: string;
  n: number;
  top10: number;
  effN: number;
  topCountry: [string, number] | null;
  topSector: [SectorId, number] | null;
}

export interface FundSummary {
  first: SnapshotDigest;
  latest: SnapshotDigest;
  leaders: { name: string; w: number }[];
}

export interface Meta {
  generatedAt: string;
  source: string;
  funds: FundMeta[];
}

export interface Company {
  id: string;
  name: string;
  /** country in the latest snapshot that holds the company */
  country: string;
  isin: string | null;
  sector?: SectorId;
  /** country changes over time, as [snapshot index, country] from that
   *  snapshot on (Linde: Germany, then Ireland, then the US); absent when the
   *  country never changed. Use countryAt(). */
  cc?: [number, string][];
}

/** Country of a company at snapshot j. */
export function countryAt(c: Company, j: number): string {
  if (!c.cc) return c.country;
  let out = c.cc[0][1];
  for (const [from, code] of c.cc) {
    if (from > j) break;
    out = code;
  }
  return out;
}

export type SectorId =
  | "tech"
  | "comm"
  | "cons_disc"
  | "cons_staples"
  | "health"
  | "fin"
  | "industrials"
  | "energy"
  | "materials"
  | "utilities"
  | "real_estate"
  | "other";

export interface SnapshotMetrics {
  period: string;
  n: number;
  top1: number;
  top10: number;
  top50: number;
  effN: number;
  countries: Record<string, number>;
  sectors?: Record<string, number>;
}

export interface Panel {
  fund: { id: FundId; index: string; etf: string; issuer: string; seriesId: string };
  periods: string[];
  companies: Company[];
  /** w[company][period]: weight in % of equity holdings, 0 = not held */
  w: number[][];
  /** r[company][period]: price return from period j to j+1, null = unknown */
  r: (number | null)[][];
  metrics: SnapshotMetrics[];
  /** fund monthly total return, in % */
  monthly: MonthlyReturn[];
  netAssets: number[];
}
