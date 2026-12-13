import { makeFormat, type Fmt } from "./format";

/* Language helpers usable from both server and client components. */

export type Lang = "it" | "en";
export const LANGS: Lang[] = ["it", "en"];
export const isLang = (x: string): x is Lang => (LANGS as string[]).includes(x);

/** Pick the string for a language. Both versions sit side by side in the code. */
export const pick = (lang: Lang) => (it: string, en: string) => (lang === "it" ? it : en);

/** The same page in another language: "/it/world/" -> "/en/world/". */
export function switchLangPath(pathname: string, to: Lang): string {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length && isLang(parts[0])) parts.shift();
  return `/${[to, ...parts].join("/")}/`.replace(/\/+$/, "/");
}

export interface I18n {
  lang: Lang;
  tx: (it: string, en: string) => string;
  f: Fmt;
  /** prefix an internal path with the language: "/world/" -> "/en/world/" */
  href: (path: string) => string;
}

export function i18nFor(lang: Lang): I18n {
  return {
    lang,
    tx: pick(lang),
    f: makeFormat(lang),
    href: (path: string) => `/${lang}${path}`,
  };
}
