import type { Lang } from "./lang";

const LOCALE: Record<Lang, string> = { it: "it-IT", en: "en-GB" };

const SECTOR_NAMES: Record<Lang, Record<string, string>> = {
  it: {
    tech: "Tecnologia",
    comm: "Comunicazione",
    cons_disc: "Consumi discrezionali",
    cons_staples: "Beni di prima necessità",
    health: "Salute",
    fin: "Finanza",
    industrials: "Industria",
    energy: "Energia",
    materials: "Materiali",
    utilities: "Servizi pubblici",
    real_estate: "Immobiliare",
    other: "Non classificato",
  },
  en: {
    tech: "Technology",
    comm: "Communication",
    cons_disc: "Consumer discretionary",
    cons_staples: "Consumer staples",
    health: "Health care",
    fin: "Financials",
    industrials: "Industrials",
    energy: "Energy",
    materials: "Materials",
    utilities: "Utilities",
    real_estate: "Real estate",
    other: "Unclassified",
  },
};

export interface Fmt {
  lang: Lang;
  /** 12.345 -> "12,3%" (it) / "12.3%" (en); small values get 2 decimals */
  pct: (v: number, digits?: 1 | 2) => string;
  /** signed percentage, input already in % */
  signedPct: (v: number, digits?: 1 | 2) => string;
  int: (v: number) => string;
  /** "ago 2026" / "Aug 2026" */
  month: (iso: string | Date) => string;
  /** "31 agosto 2026" / "31 August 2026" */
  day: (iso: string | Date) => string;
  /** "31 ago 2026" / "31 Aug 2026" */
  dayShort: (iso: string | Date) => string;
  /** "ago 26" / "Aug 26", for axis ticks */
  monthTick: (d: Date) => string;
  country: (code: string) => string;
  sector: (id: string | undefined) => string;
}

const cache = new Map<Lang, Fmt>();

export function makeFormat(lang: Lang): Fmt {
  const hit = cache.get(lang);
  if (hit) return hit;
  const loc = LOCALE[lang];
  const pct1 = new Intl.NumberFormat(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pct2 = new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const int = new Intl.NumberFormat(loc, { maximumFractionDigits: 0 });
  const monthF = new Intl.DateTimeFormat(loc, { month: "short", year: "numeric", timeZone: "UTC" });
  const dayF = new Intl.DateTimeFormat(loc, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const dayS = new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const tickF = new Intl.DateTimeFormat(loc, { month: "short", year: "2-digit", timeZone: "UTC" });
  const regions =
    typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames([lang], { type: "region" }) : null;
  const d = (x: string | Date) => (typeof x === "string" ? new Date(x) : x);

  const f: Fmt = {
    lang,
    pct: (v, digits) => {
      const n = digits ?? (Math.abs(v) < 1 ? 2 : 1);
      return `${(n === 1 ? pct1 : pct2).format(v)}%`;
    },
    signedPct: (v, digits = 1) => {
      const s = (digits === 1 ? pct1 : pct2).format(Math.abs(v));
      // no sign when the value rounds to zero ("0.00%", not "−0.00%")
      const zero = !/[1-9]/.test(s);
      return `${zero ? "" : v > 0 ? "+" : "−"}${s}%`;
    },
    int: (v) => int.format(v),
    month: (x) => monthF.format(d(x)),
    day: (x) => dayF.format(d(x)),
    dayShort: (x) => dayS.format(d(x)),
    monthTick: (x) => tickF.format(x),
    country: (code) => {
      if (code === "XX") return SECTOR_NAMES[lang].other;
      try {
        return regions?.of(code) ?? code;
      } catch {
        return code;
      }
    },
    sector: (id) => SECTOR_NAMES[lang][id ?? "other"] ?? id ?? "—",
  };
  cache.set(lang, f);
  return f;
}

/** "ALPHABET INC." -> "Alphabet Inc." (names from filings are often upper-case) */
export function prettyName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Plc|Ag|Sa|Se|Nv|Spa|Ab|Asa|Kgaa|Lp)\b/g, (m) => m.toUpperCase())
    .replace(/\bInc\b/g, "Inc")
    .replace(/'S\b/g, "'s");
}
