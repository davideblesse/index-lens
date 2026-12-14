import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { notFound } from "next/navigation";
import Script from "next/script";
import { AppShell } from "@/components/shell/AppShell";
import { LangProvider } from "@/lib/i18n";
import { isLang, LANGS, pick } from "@/lib/lang";
import { SITE_NAME, SITE_URL, siteDescription } from "@/lib/site";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const dynamicParams = false;

export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang = isLang(raw) ? raw : "it";
  const tx = pick(lang);
  return {
    // relative URLs in metadata resolve against the public address (with the base path)
    metadataBase: new URL(`${SITE_URL}/`),
    title: {
      default: tx("Index Lens · Dentro gli indici, azienda per azienda", "Index Lens · Inside the indexes, company by company"),
      template: `%s · ${SITE_NAME}`,
    },
    description: siteDescription(lang),
    applicationName: SITE_NAME,
    // pages add their canonical URL, hreflang links and social tags (lib/site.ts)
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
