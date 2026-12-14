import type { Metadata } from "next";
import { LANGS, pick, type Lang } from "./lang";

/* Public address of the site, for canonical links, hreflang, Open Graph and the sitemap. */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** e.g. "https://davideblesse.github.io/index-lens" (no trailing slash) */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || `https://davideblesse.github.io${BASE}`).replace(/\/+$/, "");
export const SITE_NAME = "Index Lens";

/** Absolute URL of a path ("/it/world/"). */
export const absUrl = (path: string) => `${SITE_URL}${path}`;

/** Pages that exist in every language (paths after the language, with the trailing slash). */
export const PAGES = ["/", "/world/", "/emerging-markets/", "/acwi/", "/method/"] as const;

/** Description of the whole site (home page, and default for the others). */
export const siteDescription = (lang: Lang) =>
  pick(lang)(
    "Aziende, paesi, settori, concentrazione e performance degli indici MSCI World, Emerging Markets e ACWI, da dati pubblici SEC.",
    "Companies, countries, sectors, concentration and performance of the MSCI World, Emerging Markets and ACWI indexes, from public SEC data.",
  );

const OG_LOCALE: Record<Lang, string> = { it: "it_IT", en: "en_GB" };

/** hreflang links of a page: one per language, x-default = the language picker at the root. */
export const languageAlternates = (path: string) => ({
  ...Object.fromEntries(LANGS.map((l) => [l, absUrl(`/${l}${path}`)])),
  "x-default": absUrl("/"),
});

/**
 * Canonical, hreflang, Open Graph and Twitter tags of a page. `title` is the
 * page's own title (null on the home page, which uses the site title).
 */
export function pageMetadata(lang: Lang, path: string, title: string | null, description: string): Metadata {
  const tx = pick(lang);
  const full = title
    ? `${title} · ${SITE_NAME}`
    : tx("Index Lens · Dentro gli indici, azienda per azienda", "Index Lens · Inside the indexes, company by company");
  const url = absUrl(`/${lang}${path}`);
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: url, languages: languageAlternates(path) },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: full,
      description,
      url,
      locale: OG_LOCALE[lang],
      alternateLocale: LANGS.filter((l) => l !== lang).map((l) => OG_LOCALE[l]),
    },
    twitter: { card: "summary", title: full, description },
  };
}
