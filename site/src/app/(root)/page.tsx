const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/* Static site, no server: pick the language in the browser (Italian for
   Italian browsers, English otherwise) and jump there. */
const REDIRECT = `(function(){var l=((navigator.languages&&navigator.languages[0])||navigator.language||"it").toLowerCase().indexOf("it")===0?"it":"en";location.replace(${JSON.stringify(BASE)}+"/"+l+"/")})()`;

export default function RootRedirect() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: REDIRECT }} />
      <noscript>
        <meta httpEquiv="refresh" content={`0; url=${BASE}/it/`} />
      </noscript>
      <p style={{ fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <a href={`${BASE}/it/`}>Italiano</a> · <a href={`${BASE}/en/`}>English</a>
      </p>
    </>
  );
}
