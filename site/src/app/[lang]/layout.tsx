import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { notFound } from "next/navigation";
import Script from "next/script";
import { AppShell } from "@/components/shell/AppShell";
import { LangProvider } from "@/lib/i18n";
import { isLang, LANGS, pick } from "@/lib/lang";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const dynamicParams = false;

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  const tx = pick(isLang(lang) ? lang : "it");
  return {
    title: {
      default: tx("Index Lens · Dentro gli indici, azienda per azienda", "Index Lens · Inside the indexes, company by company"),
      template: "%s · Index Lens",
    },
    description: tx(
      "Aziende, paesi, settori, concentrazione e performance degli indici MSCI World, Emerging Markets e ACWI, da dati pubblici SEC.",
      "Companies, countries, sectors, concentration and performance of the MSCI World, Emerging Markets and ACWI indexes, from public SEC data.",
    ),
  };
}

/* Applies the saved theme before the first paint (no light/dark flash). */
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default async function LangLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return (
    <html lang={lang} className={inter.variable} data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <Script id="theme" strategy="beforeInteractive">
          {THEME_SCRIPT}
        </Script>
        <LangProvider lang={lang}>
          <AppShell>{children}</AppShell>
        </LangProvider>
      </body>
    </html>
  );
}
