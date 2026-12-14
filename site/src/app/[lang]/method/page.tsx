import type { Metadata } from "next";
import { METHOD_SECTIONS, type MethodSectionId } from "@/lib/indices";
import { isLang, pick, type Lang } from "@/lib/lang";
import { pageMetadata } from "@/lib/site";

type Props = { params: Promise<{ lang: string }> };

const langOf = async (params: Props["params"]): Promise<Lang> => {
  const { lang } = await params;
  return isLang(lang) ? lang : "it";
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await langOf(params);
  const tx = pick(lang);
  return pageMetadata(
    lang,
    "/method/",
    tx("Metodo e fonti", "Method and sources"),
    tx(
      "Da dove vengono i dati di Index Lens e come vengono elaborati.",
      "Where the data behind Index Lens comes from and how it is processed.",
    ),
  );
}

export default async function Method({ params }: Props) {
  const tx = pick(await langOf(params));

  const facts: [string, string][] = [
    [
      tx("Fonte", "Source"),
      tx(
        "Moduli depositati presso la SEC (archivio EDGAR): N-PORT dal 2019, prima N-Q e relazioni annuali e semestrali",
        "Filings with the SEC (EDGAR archive): N-PORT since 2019, before that N-Q and annual and semi-annual reports",
      ),
    ],
    [tx("Fondi", "Funds"), "iShares URTH (World), EEM (Emerging Markets), ACWI (ACWI)"],
    [tx("Frequenza", "Frequency"), tx("Trimestrale, pubblicata circa 60 giorni dopo", "Quarterly, published about 60 days later")],
    [
      tx("Storico", "History"),
      tx(
        "Emerging Markets dal 2006, ACWI dal 2008, World dal 2012 (nascita degli ETF nei moduli disponibili)",
        "Emerging Markets since 2006, ACWI since 2008, World since 2012 (as far back as the funds' filings go)",
      ),
    ],
    [tx("Pesi", "Weights"), tx("Solo azioni, riportati a 100, per società", "Equities only, rescaled to 100, per company")],
    [tx("Settori", "Sectors"), tx("Classificazione nostra in 11 settori (Wikidata + correzioni)", "Our own 11-sector classification (Wikidata + fixes)")],
    [
      tx("Performance", "Performance"),
      tx(
        "Rendimento totale mensile dell'ETF in USD dichiarato alla SEC (da fine 2019); prima, andamento dei prezzi ricostruito dalle partecipazioni",
        "The ETF's monthly total return in USD as reported to the SEC (from late 2019); before that, the price trend rebuilt from the holdings",
      ),
    ],
  ];

  const content: { id: MethodSectionId; title: string; body: string[] }[] = [
    {
      id: "source",
      title: tx("La fonte: i portafogli degli ETF", "The source: ETF holdings"),
      body: [
        tx(
          "La composizione ufficiale degli indici MSCI è un prodotto a pagamento. Gli ETF che li replicano, però, devono dichiarare il loro portafoglio completo alla SEC, l'autorità di borsa statunitense, con il modulo N-PORT. La parte pubblica di questi moduli è consultabile da chiunque nell'archivio EDGAR.",
          "The official composition of MSCI indexes is a paid product. The ETFs that track them, however, must disclose their full holdings to the SEC, the US securities regulator, on Form N-PORT. The public part of these filings is open to anyone in the EDGAR archive.",
        ),
        tx(
          "Usiamo tre ETF di iShares, tra i più grandi per ciascun indice. Ogni fondo pubblica una fotografia completa a fine trimestre, resa pubblica circa 60 giorni dopo. Un ETF replica l'indice ma non è l'indice: può detenere un campione di titoli (succede soprattutto con l'ACWI) e avere piccoli scostamenti di peso.",
          "We use three iShares ETFs, among the largest for each index. Each fund files a complete snapshot at quarter end, made public about 60 days later. An ETF tracks the index but is not the index: it may hold a sample of stocks (especially the ACWI fund) and show small weight differences.",
        ),
        tx(
          "Prima di fine 2019 il modulo N-PORT non era pubblico. Lo stesso elenco completo compariva però ogni trimestre in altri documenti depositati alla SEC: il modulo N-Q e le relazioni annuali e semestrali agli azionisti. Sono pagine HTML, che leggiamo riga per riga; per ogni trimestre confrontiamo la somma delle righe lette con il totale dichiarato nel documento e segnaliamo gli scarti. Il trimestre di maggio 2019 (aprile per l'ACWI) cade tra la fine del modulo N-Q e l'inizio del modulo N-PORT pubblico: se manca, due fotografie consecutive distano sei mesi, e il sito lo indica. Questi documenti riportano solo il nome dell'azienda, senza codici: per collegarla alla stessa azienda negli anni successivi confrontiamo i nomi e, per chi ha cambiato nome (Google e Alphabet, Companhia Vale do Rio Doce e Vale), usiamo Wikidata. Qualche collegamento può mancare o essere impreciso.",
          "Before late 2019 Form N-PORT was not public. The same full list, however, appeared every quarter in other documents filed with the SEC: Form N-Q and the annual and semi-annual shareholder reports. They are HTML pages, which we read line by line; for every quarter we compare the lines we read with the total stated in the document and flag any gap. The May 2019 quarter (April for ACWI) falls between the end of Form N-Q and the start of public N-PORT: when it is missing, two consecutive snapshots are six months apart, and the site says so. These documents only give the company name, without codes: to connect it to the same company in later years we compare names and, for companies that were renamed (Google and Alphabet, Companhia Vale do Rio Doce and Vale), we use Wikidata. A few links may be missing or imprecise.",
        ),
      ],
    },
    {
      id: "weights",
      title: tx("Pesi e aziende", "Weights and companies"),
      body: [
        tx(
          "I pesi sono calcolati sulle sole azioni, escludendo liquidità, derivati e altri strumenti, e riportati a 100. Le diverse classi di azioni della stessa società (per esempio Alphabet A e C) sono riunite grazie al codice LEI; quando un codice ISIN compare con LEI diversi in moduli diversi (capita nei primi moduli N-PORT del 2019-2020), vale quello con cui compare più spesso. Le aziende che cambiano holding o domicilio con un nuovo ISIN (Linde, ExxonMobil) mantengono la loro storia. ADR, certificati di deposito e unità quotate contano come azioni. Quando il fondo detiene un ETF iShares di un solo paese al posto delle azioni (l'ACWI con l'ETF sull'India tra il 2018 e il 2021), lo contiamo come quel paese. Le posizioni con peso praticamente nullo, come i titoli russi congelati dal 2022, sono escluse.",
          "Weights are computed on equities only, excluding cash, derivatives and other instruments, and rescaled to 100. Different share classes of the same company (for example Alphabet A and C) are merged using the LEI code; when an ISIN shows up with different LEIs in different filings (it happens in the first N-PORT filings of 2019-2020), the one it appears with most often wins. Companies that move to a new holding or domicile under a new ISIN (Linde, ExxonMobil) keep their history. ADRs, depositary receipts and listed units count as shares. When the fund holds a single-country iShares ETF instead of the shares (ACWI with the India ETF between 2018 and 2021), we count it as that country. Positions with practically zero weight, such as Russian stocks frozen since 2022, are left out.",
        ),
      ],
    },
    {
      id: "countries",
      title: tx("Paesi", "Countries"),
      body: [
        tx(
          "Il modulo indica il paese di domicilio legale, che spesso non corrisponde a quello usato da MSCI: molte aziende cinesi sono domiciliate alle Cayman, alcune europee nei Paesi Bassi. Ricostruiamo quindi il paese dalla valuta di quotazione e, in pochi casi, con correzioni manuali (per esempio Ferrari ed Exor in Italia, Southern Copper in Perù). Prima del 2019 il paese è quello delle intestazioni dei documenti iShares. Il paese vale trimestre per trimestre: un'azienda che si sposta (Linde dalla Germania all'Irlanda e poi agli Stati Uniti) conta nel paese di allora.",
          "The filing reports the legal domicile, which often differs from the country MSCI uses: many Chinese companies are domiciled in the Cayman Islands, some European ones in the Netherlands. We therefore infer the country from the trading currency and, in a few cases, from manual fixes (for example Ferrari and Exor in Italy, Southern Copper in Peru). Before 2019 the country is the one in the headings of the iShares documents. The country applies quarter by quarter: a company that moves (Linde from Germany to Ireland, then the US) counts in the country of the time.",
        ),
      ],
    },
    {
      id: "sectors",
      title: tx("Settori", "Sectors"),
      body: [
        tx(
          "I moduli SEC non contengono il settore, e la classificazione GICS usata da MSCI è proprietaria. Usiamo una classificazione nostra in 11 settori simili, ricavata da Wikidata (dati aperti) e completata da regole sul nome e da circa 650 correzioni manuali. Sui grandi aggregati i risultati sono vicini a quelli ufficiali, ma singole aziende possono essere classificate diversamente; una piccola parte del peso (2–3%) resta non classificata.",
          "SEC filings do not include sectors, and the GICS classification used by MSCI is proprietary. We use our own classification into 11 similar sectors, derived from Wikidata (open data) and completed with name rules and about 650 manual fixes. At the aggregate level the results are close to the official ones, but individual companies may be classified differently; a small share of the weight (2–3%) remains unclassified.",
        ),
      ],
    },
    {
      id: "performance",
      title: tx("Performance", "Performance"),
      body: [
        tx(
          "La performance degli indici è il rendimento totale mensile dichiarato dall'ETF: dividendi reinvestiti, al netto dei costi del fondo, in dollari. Per un investitore in euro conta anche il cambio. Il modulo N-PORT riporta questi rendimenti solo da fine 2019 e viene pubblicato con circa due mesi di ritardo, quindi la sezione Performance copre quel periodo e si ferma all'ultimo mese dichiarato. Usiamo solo dati pubblici della SEC: niente prezzi di borsa da fornitori terzi.",
          "Index performance is the monthly total return reported by the ETF: dividends reinvested, net of fund fees, in US dollars. For a euro-based investor the exchange rate matters too. Form N-PORT reports these returns only from late 2019 and is published about two months late, so the Performance section covers that period and stops at the latest reported month. We use public SEC data only: no market prices from third-party vendors.",
        ),
        tx(
          "Le variazioni di prezzo delle singole aziende e degli aggregati, e l'andamento sullo sfondo della linea del tempo, sono invece ricostruiti dai prezzi di fine trimestre (valore della posizione diviso numero di azioni, corretto per i frazionamenti) e non includono i dividendi. Coprono quindi tutto lo storico, dal 2006.",
          "Price changes for individual companies and aggregates, and the trend behind the timeline, are instead reconstructed from quarter-end prices (position value divided by number of shares, adjusted for splits) and exclude dividends. They therefore cover the whole history, back to 2006.",
        ),
        tx(
          "Un frazionamento si riconosce perché il fondo detiene un multiplo esatto delle azioni e il prezzo scende in proporzione; se lo vediamo chiaramente in uno dei tre fondi, lo applichiamo anche agli altri. Quando il numero di azioni cambia senza un fattore preciso e il prezzo si muove molto, i dati non distinguono un frazionamento da un crollo durante un aumento di capitale: in quei casi la variazione resta sconosciuta e l'azienda è esclusa dal calcolo di quel trimestre. Lo stesso vale per il trimestre in cui un'azienda esce dall'indice, perché il fondo non la detiene più: chi esce spesso ha perso valore, quindi gli andamenti ricostruiti possono essere leggermente ottimistici, soprattutto per gruppi di aziende piccole.",
          "A split shows as the fund holding an exact multiple of the shares while the price falls by as much; when one of the three funds shows it clearly, we apply it to the others too. When the share count changes by no exact factor and the price moves a lot, the data cannot tell a split from a crash during a capital raise: then the change stays unknown and the company is left out of that quarter's calculation. The same goes for the quarter in which a company leaves the index, since the fund no longer holds it: companies that leave have often lost value, so rebuilt returns can be slightly optimistic, especially for groups of small companies.",
        ),
      ],
    },
    {
      id: "legal",
      title: tx("Note legali", "Legal notes"),
      body: [
        tx(
          "Index Lens è un progetto indipendente, non affiliato, sponsorizzato o approvato da MSCI Inc., BlackRock o iShares, e non usa dati concessi in licenza da MSCI. «MSCI», «MSCI World», «MSCI Emerging Markets» e «MSCI ACWI» sono marchi di MSCI Inc.; «iShares» è un marchio di BlackRock, Inc. Sono citati solo per indicare gli indici e i fondi a cui si riferiscono i dati. Le informazioni hanno finalità esclusivamente informative e non costituiscono consulenza finanziaria né sollecitazione all'investimento.",
          "Index Lens is an independent project, not affiliated with, sponsored or endorsed by MSCI Inc., BlackRock or iShares, and it uses no data licensed from MSCI. “MSCI”, “MSCI World”, “MSCI Emerging Markets” and “MSCI ACWI” are trademarks of MSCI Inc.; “iShares” is a trademark of BlackRock, Inc. They are mentioned only to identify the indexes and funds the data refers to. The information is provided for informational purposes only and is not financial advice or a solicitation to invest.",
        ),
        tx(
          "Le schede delle aziende usano Wikidata (CC0) per descrizione, fondazione, sede, dipendenti, sito e quotazioni, e citano le prime frasi della voce di Wikipedia in italiano o in inglese, con titolo e link alla voce, sotto licenza CC BY-SA 4.0. Le bandiere sono di flag-icons (MIT). Il codice del sito è open source con licenza MIT.",
          "Company panels use Wikidata (CC0) for the description, founding year, headquarters, employees, website and listings, and quote the first sentences of the Italian or English Wikipedia article, with its title and a link, under the CC BY-SA 4.0 license. Flags are from flag-icons (MIT). The site's code is open source under the MIT license.",
        ),
      ],
    },
  ];

  // the sidebar lists METHOD_SECTIONS: render in that order so the two never drift
  const sections = METHOD_SECTIONS.map(({ id }) => content.find((c) => c.id === id)!);

  return (
    <main className="page doc">
      <header className="intro">
        <h1>{tx("Metodo e fonti", "Method and sources")}</h1>
        <p className="intro-text">
          {tx(
            "Tutto quello che vedi è ricavato da documenti pubblici e gratuiti. Qui spieghiamo quali, come li elaboriamo e dove i nostri numeri possono differire da quelli ufficiali.",
            "Everything on this site comes from public, free documents. Here we explain which ones, how we process them and where our numbers may differ from the official ones.",
          )}
        </p>
      </header>

      <dl className="doc-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>

      <article className="doc-body">
        {sections.map((s) => (
          <section key={s.id} id={s.id} className="anchor">
            <h2>{s.title}</h2>
            {s.body.map((p, k) => (
              <p key={k}>{p}</p>
            ))}
          </section>
        ))}
      </article>
    </main>
  );
}
