import type { Metadata } from "next";
import { IndexPage } from "@/components/IndexPage";
import { isLang, pick } from "@/lib/lang";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  const tx = pick(isLang(lang) ? lang : "it");
  return {
    title: "MSCI World",
    description: tx(
      "Tutte le aziende dell'MSCI World: composizione per paese e settore, concentrazione e performance nel tempo.",
      "Every company in the MSCI World: composition by country and sector, concentration and performance over time.",
    ),
  };
}

export default function Page() {
  return <IndexPage id="world" />;
}
