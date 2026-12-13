"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { i18nFor, type I18n, type Lang } from "./lang";

export type { I18n, Lang } from "./lang";

const LangContext = createContext<Lang>("it");

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export function useI18n(): I18n {
  const lang = useContext(LangContext);
  return useMemo(() => i18nFor(lang), [lang]);
}
