import type { I18n } from "./lang";

/*
 * Snapshots are usually three months apart, but not always: the 2019 filings
 * leave a six-month hole (and the pipeline may or may not fill it). Spans are
 * therefore measured by date, never by counting snapshots.
 */

const MONTH_MS = 30.4375 * 864e5;

/** Months from date a to date b (ISO strings), fractional. */
export const monthsBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / MONTH_MS;

/** Index of the snapshot closest to a date (ISO string or ms). */
export function nearestPeriod(periods: string[], date: string | number): number {
  const t = typeof date === "number" ? date : Date.parse(date);
  let best = 0;
  for (let k = 1; k < periods.length; k++) {
    if (Math.abs(Date.parse(periods[k]) - t) < Math.abs(Date.parse(periods[best]) - t)) best = k;
  }
  return best;
}

/** The snapshot about `months` before j (within `tol` months), or null when there is none. */
export function periodBefore(periods: string[], j: number, months: number, tol = 1.5): number | null {
  let best: number | null = null;
  let err = Infinity;
  for (let k = j - 1; k >= 0; k--) {
    const e = Math.abs(monthsBetween(periods[k], periods[j]) - months);
    if (e < err) {
      best = k;
      err = e;
    }
  }
  return best != null && err <= tol ? best : null;
}

/** The snapshot about `months` away from j (either direction), clamped to the ends. */
export function periodShift(periods: string[], j: number, months: number): number {
  const d = new Date(periods[j]);
  const target = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate());
  const k = nearestPeriod(periods, target);
  // always move at least one snapshot in the requested direction
  if (k === j) return Math.max(0, Math.min(periods.length - 1, j + Math.sign(months)));
  return k;
}

/** The step from the previous snapshot to j. */
export interface Step {
  prev: number | null;
  /** length of the step, rounded to whole months */
  months: number;
  /** a regular quarter (about three months) */
  quarterly: boolean;
}

export function stepTo(periods: string[], j: number): Step {
  if (j <= 0) return { prev: null, months: 3, quarterly: true };
  const m = monthsBetween(periods[j - 1], periods[j]);
  return { prev: j - 1, months: Math.round(m), quarterly: m > 2.5 && m < 3.5 };
}

/**
 * "nel trimestre" / "over the quarter", or "in 6 mesi" / "over 6 months"
 * when the previous snapshot is not a quarter earlier.
 */
export function stepPhrase({ tx }: I18n, step: Step): string {
  return step.quarterly ? tx("nel trimestre", "over the quarter") : tx(`in ${step.months} mesi`, `over ${step.months} months`);
}
