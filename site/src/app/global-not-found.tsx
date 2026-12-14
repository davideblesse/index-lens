import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { SITE_NAME } from "@/lib/site";
import "./globals.css";

/*
 * Page not found, for every unknown URL: GitHub Pages serves out/404.html.
 * A small script first rescues links without the language ("/world/",
 * "/method/") by sending them to the same page in the reader's language;
 * otherwise it shows the message in that language (both without JavaScript).
 */

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  title: `Pagina non trovata · Page not found · ${SITE_NAME}`,
  robots: { index: false },
};

const SCRIPT = `(function(){
var B=${JSON.stringify(BASE)},d=document.documentElement,p=location.pathname,l;
try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")d.dataset.theme=t}catch(e){}
if(B&&p.indexOf(B)===0)p=p.slice(B.length);
var s=p.split("/").filter(Boolean);
if(s[0]==="it"||s[0]==="en")l=s[0];
else{
try{l=localStorage.getItem("lang")}catch(e){}
if(l!=="it"&&l!=="en")l=((navigator.languages&&navigator.languages[0])||navigator.language||"it").toLowerCase().indexOf("it")===0?"it":"en";
if(s.length===1&&["world","emerging-markets","acwi","method"].indexOf(s[0])>=0){
location.replace(B+"/"+l+"/"+s[0]+"/"+location.search+location.hash);return}
}
d.lang=l;d.dataset.nf=l;
})()`;

export default function GlobalNotFound() {
  return (
    <html lang="it" className={inter.variable} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
        <main className="nf">
          <div className="nf-block nf-it" lang="it">
            <h1>Pagina non trovata</h1>
            <p>L&apos;indirizzo non corrisponde a nessuna pagina di {SITE_NAME}. Forse il link è vecchio o incompleto.</p>
            <a className="btn" href={`${BASE}/it/`}>
              Vai alla home
            </a>
          </div>
          <div className="nf-block nf-en" lang="en">
            <h1>Page not found</h1>
            <p>This address does not match any page of {SITE_NAME}. The link may be old or incomplete.</p>
            <a className="btn" href={`${BASE}/en/`}>
              Go to the home page
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
