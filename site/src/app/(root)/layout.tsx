import type { Metadata } from "next";
import { absUrl, languageAlternates, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: SITE_NAME,
  description:
    "Dentro gli indici MSCI World, Emerging Markets e ACWI, azienda per azienda. · Inside the MSCI World, Emerging Markets and ACWI indexes, company by company.",
  alternates: { canonical: absUrl("/"), languages: languageAlternates("/") },
};

/** Bare layout for the language redirect at "/". */
export default function RootRedirectLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body>{children}</body>
    </html>
  );
}
