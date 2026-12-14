import type { Metadata } from "next";
import Link from "next/link";
import { HomeIndices } from "@/components/HomeIndices";
import { i18nFor, isLang } from "@/lib/lang";
import { pageMetadata, siteDescription } from "@/lib/site";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang = isLang(raw) ? raw : "it";
  return pageMetadata(lang, "/", null, siteDescription(lang));
}

export default async function Home({ params }: Props) {
  const { lang } = await params;
  const { tx, href } = i18nFor(isLang(lang) ? lang : "it");
  return (
    <main className="page home">
      <header className="intro">
        <p className="eyebrow">{tx("Index Lens · Dentro gli indici, azienda per azienda", "Index Lens · Inside the indexes, company by company")}</p>
        <h1>{tx("Cosa c'è davvero dentro un indice azionario globale", "What a global stock index really holds")}</h1>
        <p className="intro-text">
          {tx(
            "Con un solo ETF si compra «il mondo»: migliaia di aziende, con pesi molto diversi, che cambiano ogni trimestre. Questo sito le mostra una per una, per tre indici MSCI molto diffusi, usando i portafogli che gli ETF dichiarano pubblicamente.",
            "A single ETF buys you “the world”: thousands of companies, with very different weights, changing every quarter. This site shows them one by one for three widely used MSCI indexes, using the holdings that ETFs disclose publicly.",
          )}
        </p>
      </header>

      <HomeIndices />

      <section className="home-notes">
        <div>
          <h2>{tx("Cosa trovi", "What you'll find")}</h2>
          <p>
            {tx(
              "Per ogni indice: una mappa di tutte le aziende da esplorare per paese e settore, la sua evoluzione trimestre per trimestre dal 2006 (EM), 2008 (ACWI) e 2012 (World), la concentrazione, la performance e aggregati su misura, come «senza Stati Uniti» o «solo le prime 50».",
              "For each index: a map of every company to explore by country and sector, how it evolved quarter by quarter since 2006 (EM), 2008 (ACWI) and 2012 (World), its concentration, its performance and custom aggregates such as “without the US” or “only the top 50”.",
            )}
          </p>
        </div>
        <div>
          <h2>{tx("Da dove vengono i dati", "Where the data comes from")}</h2>
          <p>
            {tx(
              "Dai moduli N-PORT che gli ETF iShares depositano ogni trimestre presso la SEC statunitense: pubblici e gratuiti. Settori e paesi sono ricostruiti da noi.",
              "From the N-PORT filings that iShares ETFs submit to the US SEC every quarter: public and free. Sectors and countries are reconstructed by us.",
            )}{" "}
            <Link href={href("/method/")}>{tx("Metodo e fonti", "Method and sources")}</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
