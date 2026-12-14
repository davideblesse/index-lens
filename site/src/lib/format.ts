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
  /** signed number, no unit: "+1,2" / "−0,35" */
  signed: (v: number, digits?: 1 | 2) => string;
  /** signed percentage, input already in % */
  signedPct: (v: number, digits?: 1 | 2) => string;
  /** signed difference between two percentages, in percentage points: "+0,12 pp" */
  signedPts: (v: number, digits?: 1 | 2) => string;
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
  const signed = (v: number, digits: 1 | 2 = 1) => {
    const s = (digits === 1 ? pct1 : pct2).format(Math.abs(v));
    // no sign when the value rounds to zero ("0.00%", not "−0.00%")
    const zero = !/[1-9]/.test(s);
    return `${zero ? "" : v > 0 ? "+" : "−"}${s}`;
  };

  const f: Fmt = {
    lang,
    pct: (v, digits) => {
      const n = digits ?? (Math.abs(v) < 1 ? 2 : 1);
      return `${(n === 1 ? pct1 : pct2).format(v)}%`;
    },
    signed,
    signedPct: (v, digits = 1) => `${signed(v, digits)}%`,
    signedPts: (v, digits = 2) => `${signed(v, digits)}\u00a0pp`,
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

const IT_ART = { il: ["il ", "l'"], da: ["dal ", "dall'"], a: ["al ", "all'"], per: ["per il ", "per l'"] } as const;

/**
 * Italian article (alone or with "da", "a", "per") before a formatted number,
 * elided when the number is read with a leading vowel: "dal 18%", "dall'8%",
 * "all'11%", "l'80%".
 */
export function itPrep(prep: keyof typeof IT_ART, formatted: string): string {
  const n = parseInt(formatted.replace(/\./g, "").replace(/^[^\d]+/, ""), 10);
  return IT_ART[prep][readsWithVowel(n) ? 1 : 0] + formatted;
}

/** Italian "a" before a word: "ad" before a vowel ("ad ago 2019", "a feb 2006"). */
export const itA = (text: string) => `${/^[aeiouàèéìòù]/i.test(text) ? "ad" : "a"} ${text}`;

/** uno, otto, undici, ottanta…, ottocento…, ottomila…: the integers read with a leading vowel. */
function readsWithVowel(n: number): boolean {
  if (!Number.isFinite(n) || n < 0) return false;
  if (n >= 1e6) return readsWithVowel(Math.floor(n / 1e6)); // "un milione", "otto milioni"
  if (n >= 1000) {
    const k = Math.floor(n / 1000);
    return k !== 1 && readsWithVowel(k); // "mille" but "ottomila", "undicimila"
  }
  if (n >= 100) return Math.floor(n / 100) === 8; // "ottocento"; "cento", "duecento"…
  return n === 1 || n === 8 || n === 11 || (n >= 80 && n <= 89);
}

/* ---- company names ---- */

/** Words written in a fixed way whatever the case of the filing. */
const WORDS: Record<string, string> = Object.fromEntries(
  [
    // legal forms
    "PLC", "AG", "SA", "NV", "ASA", "AB", "SE", "ADR", "GDR", "LP", "LLC", "PJSC", "OJSC", "OAO", "PAO", "JSC",
    "PCL", "PT", "SAB", "SAA", "BV", "KK", "OYJ", "A/S",
    "KGaA", "SpA", "Tbk", "Bhd", "Ltd", "Hldgs", "Grp", "Mfg", "Pte", "Pty",
    // names usually written as acronyms or in camel case
    "HSBC", "RTX", "JPMorgan", "ASML", "BHP", "KB", "LG", "SK", "CK", "KT", "CJ", "GS", "LS", "BYD", "UBS", "ING",
    "BNP", "AXA", "SAP", "TSMC", "ABB", "CRH", "IHG", "CSL", "ANZ", "NAB", "ICICI", "HDFC", "PDD", "JD", "IBM",
    "BMW", "RWE", "E.ON", "EDP", "ENI", "BBVA", "BAE", "BCE", "CGI", "CIBC", "AIA", "CLP", "HKEX", "DBS", "OCBC",
    "UOB", "CNOOC", "CITIC", "ZTE", "POSCO", "MTN", "NTT", "KDDI", "SBI", "TCS", "HCL", "ITC", "NTPC", "ONGC",
    "GAIL", "LVMH", "KBC", "UCB", "OMV", "SGS", "ICBC", "PICC", "CRRC", "AES", "MSCI", "NXP", "TDK", "NEC",
    "SMC", "JFE", "IHI", "AGC", "ORIX", "ENEOS", "LIXIL", "SUMCO", "ZOZO", "MS&AD", "T&D", "AT&T", "KT&G", "S&P",
    "PG&E", "H&M", "3M", "USA", "UK", "US", "II", "III", "IV",
    "ExxonMobil", "UnitedHealth", "McDonald's", "BlackRock", "PayPal", "eBay", "NVIDIA", "AbbVie", "AstraZeneca",
    "GlaxoSmithKline", "MercadoLibre", "PetroChina", "SoftBank", "HubSpot", "ServiceNow", "CrowdStrike",
    "FedEx", "JetBlue", "LyondellBasell", "MetLife", "AutoZone", "DuPont", "GoDaddy", "MarketAxess", "BioNTech",
    "TotalEnergies", "ArcelorMittal", "L3Harris", "STMicroelectronics", "HeidelbergCement", "SmartCentres", "WiseTech",
    "SoFi", "DoorDash", "AppLovin", "MongoDB", "DexCom", "IDEXX", "IQVIA", "HCA", "CSX", "CVS", "TJX", "PNC",
    "PPG", "PPL", "DTE", "EOG", "CME", "CBRE", "KLA", "LKQ", "NRG", "NVR", "WEC", "CDW", "EPAM", "MGM", "ICL",
    "NICE", "SEB", "SKF", "SSAB", "DSV", "DNB", "KONE", "UPM", "WPP", "BT", "SSE", "RELX", "AIB", "IAG",
    // abbreviations without vowels that are not acronyms
    "St", "Dr", "Mr", "Jr", "Mt", "Shs", "Svcs", "Mgmt", "Pwr", "Bldg", "Hldg", "Trst", "Cntrl",
  ].map((w) => [w.toUpperCase(), w]),
);

/** Linking words kept lower-case inside a name ("Bank of America", "Banco de Chile"). */
const SMALL = new Set([
  "and", "of", "the", "for", "de", "del", "della", "des", "di", "da", "do", "dos", "das", "du", "la", "le", "les",
  "et", "und", "van", "von", "der", "den",
]);

/** Domain endings: "AMAZON.COM" -> "Amazon.com". */
const TLD = new Set(["com", "net", "org", "io"]);

/** One word of an upper-case name. */
function word(w: string, first: boolean, prev: string, before: string): string {
  const fixed = WORDS[w];
  if (fixed) return fixed;
  const lower = w.toLowerCase();
  if (prev === "." && /[A-Za-z]/.test(before) && TLD.has(lower)) return lower;
  if (!first && SMALL.has(lower)) return lower;
  // codes and short ampersand names stay as they are ("3M", "A2A", "AT&T")
  if (/\d/.test(w) || (w.includes("&") && w.length <= 5)) return w;
  // no vowels: an acronym ("PNC", "CSX", "SKF")
  if (w.length <= 5 && !/[AEIOUY]/.test(w)) return w;
  // "L'OREAL" -> "L'Oreal", "MOODY'S" -> "Moody's"
  const apo = w.search(/['’]/);
  if (apo > 0) {
    const head = cap(w.slice(0, apo));
    const tail = w.slice(apo + 1);
    return `${head}${w[apo]}${apo === 1 ? cap(tail) : tail.toLowerCase()}`;
  }
  // "MCKESSON" -> "McKesson"
  if (/^MC[A-Z]{3,}$/.test(w)) return `Mc${cap(w.slice(2))}`;
  return cap(w);
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/**
 * Display name of a company. Names from older filings are often upper-case
 * ("ALPHABET INC."): those are title-cased with a few rules and exceptions;
 * names that already mix cases are kept as they are, minus filing noise.
 * Idempotent: a name it returns comes back unchanged.
 */
export function prettyName(name: string): string {
  let s = name
    .trim()
    // share-class noise: "IBERDROLA SA COMMON STOCK", "… COMMON STOCK CNY1.0"
    .replace(/\s+(COMMON|ORDINARY)\s+(STOCK|SHARES?)\b.*$/i, "")
    // footnote marks left by the filings: "Red Hat Inc. a ,b", "Koninklijke KPN NVa"
    .replace(/([.A-Z\d])\s+[a-d](?:\s*,\s*[a-d])*\s*$/, "$1")
    .replace(/\b(NV|SA|AG|PLC|SE|AB|ASA)[a-d]$/, "$1")
    .replace(/\bAktiengesellschaft\b\.?/gi, "AG")
    .replace(/\bKommanditgesellschaft auf Aktien\b/gi, "KGaA");
  if (s !== s.toUpperCase()) return s;
  let first = true;
  s = s.replace(/[\p{L}\p{N}&'’.]*[\p{L}\p{N}]/gu, (tok, offset: number, whole: string) => {
    if (WORDS[tok]) {
      first = false;
      return WORDS[tok];
    }
    // dotted abbreviations ("S.A.B.", "N.V.") stay as they are
    if (/^(\p{L}\.)+\p{L}?$/u.test(tok) && tok.length <= 6) {
      first = false;
      return WORDS[tok] ?? (tok === "S.P.A" ? "S.p.A" : tok);
    }
    const out = tok
      .split(/(\.)/)
      .map((part, k, parts) =>
        part === "." || !part ? part : word(part, first && k === 0, k > 0 ? "." : whole[offset - 1] ?? "", parts[k - 2] ?? ""),
      )
      .join("");
    first = false;
    return out;
  });
  return s;
}
