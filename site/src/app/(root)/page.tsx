const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/* Static site, no server: pick the language in the browser and jump there.
   The language chosen with the IT/EN switch wins (saved by AppShell), then
   the browser's: Italian for Italian browsers, English otherwise. */
const REDIRECT = `(function(){var l;try{l=localStorage.getItem("lang")}catch(e){}if(l!=="it"&&l!=="en")l=((navigator.languages&&navigator.languages[0])||navigator.language||"it").toLowerCase().indexOf("it")===0?"it":"en";location.replace(${JSON.stringify(BASE)}+"/"+l+"/"+location.search+location.hash)})()`;

export default function RootRedirect() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: REDIRECT }} />
      <noscript>
        <meta httpEquiv="refresh" content={`0; url=${BASE}/it/`} />
      </noscript>
      <p style={{ fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <a href={`${BASE}/it/`} hrefLang="it" lang="it">
          Italiano
        </a>{" "}
        ·{" "}
        <a href={`${BASE}/en/`} hrefLang="en" lang="en">
          English
        </a>
      </p>
    </>
  );
}
