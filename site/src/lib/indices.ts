import type { Lang } from "./lang";
import type { FundId } from "./types";

type T = Record<Lang, string>;

/** Editorial description of each index: what it is, in plain words. */
export interface IndexInfo {
  id: FundId;
  /** URL segment (same in every language) */
  slug: string;
  name: string;
  short: string;
  /** short mark used in the collapsed sidebar */
  mark: string;
  region: T;
  /** one line, for the home table */
  blurb: T;
  /** opening paragraph of the index page */
  intro: T;
  color: string;
}

export const INDICES: IndexInfo[] = [
  {
    id: "world",
    slug: "world",
    name: "MSCI World",
    short: "World",
    mark: "W",
    region: { it: "Paesi sviluppati", en: "Developed markets" },
    blurb: {
      it: "Le grandi e medie aziende dei paesi sviluppati.",
      en: "Large and mid-sized companies in developed markets.",
    },
    intro: {
      it: "Raccoglie le grandi e medie aziende quotate dei paesi sviluppati: Stati Uniti, Giappone, Europa occidentale, Canada, Australia e pochi altri. Ogni azienda pesa in proporzione al valore delle sue azioni in circolazione. È l'indice seguito dagli ETF «globali» più diffusi tra i risparmiatori europei, ma lascia fuori i paesi emergenti.",
      en: "It holds the large and mid-sized listed companies of developed markets: the United States, Japan, Western Europe, Canada, Australia and a few others. Each company is weighted by the value of its freely traded shares. It is the index behind the most popular “global” ETFs among European savers, yet it leaves out emerging markets.",
    },
    color: "var(--series-1)",
  },
  {
    id: "em",
    slug: "emerging-markets",
    name: "MSCI Emerging Markets",
    short: "Emerging Markets",
    mark: "EM",
    region: { it: "Paesi emergenti", en: "Emerging markets" },
    blurb: {
      it: "Le grandi e medie aziende delle economie emergenti.",
      en: "Large and mid-sized companies in emerging economies.",
    },
    intro: {
      it: "Segue le grandi e medie aziende delle economie emergenti, da Taiwan alla Cina, dalla Corea del Sud all'India e al Brasile. Di solito lo si affianca al World per coprire la parte di mondo che il World esclude. È molto più concentrato di quanto il nome lasci pensare: poche aziende tecnologiche asiatiche ne fanno una parte enorme.",
      en: "It tracks the large and mid-sized companies of emerging economies, from Taiwan and China to South Korea, India and Brazil. It is usually paired with the World index to cover the part of the world that the World leaves out. It is far more concentrated than its name suggests: a handful of Asian technology companies make up a huge share of it.",
    },
    color: "var(--series-2)",
  },
  {
    id: "acwi",
    slug: "acwi",
    name: "MSCI ACWI",
    short: "ACWI",
    mark: "ACWI",
    region: { it: "Tutto il mondo", en: "All countries" },
    blurb: {
      it: "Paesi sviluppati ed emergenti insieme.",
      en: "Developed and emerging markets together.",
    },
    intro: {
      it: "L'All Country World Index unisce World ed Emerging Markets nelle loro proporzioni di mercato: è quanto di più vicino all'idea di comprare «tutta la borsa mondiale», escluse le società più piccole. L'ETF da cui ricaviamo i dati ne replica la grande maggioranza con un campione di titoli.",
      en: "The All Country World Index combines World and Emerging Markets in their market proportions: it is the closest thing to buying “the whole world's stock market”, minus the smallest companies. The ETF we take the data from replicates most of it with a sample of stocks.",
    },
    color: "var(--series-3)",
  },
];

export const indexById = (id: FundId) => INDICES.find((i) => i.id === id)!;

/** Sections of an index page, in order (ids are the anchors). */
export const SECTIONS: { id: string; label: T }[] = [
  { id: "composition", label: { it: "Composizione", en: "Composition" } },
  { id: "breakdown", label: { it: "Paesi, settori, aziende", en: "Countries, sectors, companies" } },
  { id: "concentration", label: { it: "Concentrazione", en: "Concentration" } },
  { id: "performance", label: { it: "Performance", en: "Performance" } },
  { id: "aggregates", label: { it: "Aggregati", en: "Aggregates" } },
  { id: "companies", label: { it: "Tutte le aziende", en: "All companies" } },
];

/** Sections of the method page, in order (ids are the anchors). */
export const METHOD_SECTIONS = [
  { id: "source", label: { it: "La fonte", en: "The source" } },
  { id: "weights", label: { it: "Pesi e aziende", en: "Weights and companies" } },
  { id: "countries", label: { it: "Paesi", en: "Countries" } },
  { id: "sectors", label: { it: "Settori", en: "Sectors" } },
  { id: "performance", label: { it: "Performance", en: "Performance" } },
  { id: "legal", label: { it: "Note legali", en: "Legal notes" } },
] as const satisfies readonly { id: string; label: T }[];

export type MethodSectionId = (typeof METHOD_SECTIONS)[number]["id"];
