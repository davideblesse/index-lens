import type { MetadataRoute } from "next";
import { LANGS } from "@/lib/lang";
import { absUrl, languageAlternates, PAGES } from "@/lib/site";

// Static export: written once at build time as out/sitemap.xml.
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.flatMap((path) =>
    LANGS.map((lang) => ({
      url: absUrl(`/${lang}${path}`),
      changeFrequency: "monthly" as const,
      priority: path === "/" ? 1 : path === "/method/" ? 0.5 : 0.8,
      alternates: { languages: languageAlternates(path) },
    })),
  );
}
