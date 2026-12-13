import type { Metadata } from "next";
import { IndexPage } from "@/components/IndexPage";
import { isLang, pick } from "@/lib/lang";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const tx = pick(isLang(lang) ? lang : "it");
  return {
    title: "MSCI Emerging Markets",
    description: tx(
      "Tutte le aziende dell'MSCI Emerging Markets: composizione per paese e settore, concentrazione e performance nel tempo.",
      "Every company in the MSCI Emerging Markets: composition by country and sector, concentration and performance over time.",
    ),
  };
}

export default function Page() {
  return <IndexPage id="em" />;
}
