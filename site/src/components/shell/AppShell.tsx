"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useMeta } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { INDICES, METHOD_SECTIONS, SECTIONS } from "@/lib/indices";
import { LANGS, switchLangPath, type Lang } from "@/lib/lang";
import { RIGHT_PANEL_TITLE_ID, RightPanelProvider } from "./RightPanel";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/* ---- tiny localStorage-backed stores (no effects, no hydration mismatch) ---- */

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};
const notify = () => listeners.forEach((l) => l());
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode: keep it for this page only */
  }
  notify();
};

/* The right panel overlays the page below this width (see globals.css). */
const OVERLAY_MQ = "(max-width: 1280px)";
const subscribeOverlay = (cb: () => void) => {
  const mq = window.matchMedia(OVERLAY_MQ);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

const RB_MIN = 320;
const RB_DEFAULT = 380; // --rb-w in globals.css
const rbMax = () => Math.max(RB_MIN, Math.min(960, window.innerWidth - 480));

/** Tab and Shift+Tab cycle inside the element (for the modal panel on small screens). */
function trapFocus(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const items = [
    ...e.currentTarget.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => el.getClientRects().length > 0);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const at = document.activeElement;
  if (e.shiftKey && (at === first || !items.includes(at as HTMLElement))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}

type Theme = "system" | "light" | "dark";
const readTheme = (): Theme => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
};
const setTheme = (t: Theme) => {
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  write("theme", t === "system" ? null : t);
};

export function AppShell({ children }: { children: ReactNode }) {
  const { lang, tx, f, href } = useI18n();
  const collapsed = useSyncExternalStore(subscribe, () => read("sidebar-collapsed") === "1", () => false);
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as Theme);
  const [open, setOpen] = useState(false); // mobile drawer
  const pathname = usePathname().replace(/\/$/, "");
  const rest = pathname.replace(/^\/(it|en)/, "") || "/";
  const meta = useMeta();
  const latest = meta.data?.funds.map((x) => x.latest).sort().at(-1);
  const close = () => setOpen(false);
  const siteName = "Index Lens";
  // Right sidebar (company details): a column the pages fill through <RightPanel>.
  const [rightSlot, setRightSlot] = useState<HTMLElement | null>(null);
  const [rightOpen, setRightOpen] = useState(false);
  const right = useMemo(() => ({ slot: rightSlot, open: rightOpen, setOpen: setRightOpen }), [rightSlot, rightOpen]);
  const rightWidth = useSyncExternalStore(subscribe, () => read("right-width"), () => null);
  const overlay = useSyncExternalStore(subscribeOverlay, () => window.matchMedia(OVERLAY_MQ).matches, () => false);
  const panelWidth = Number(rightWidth) || RB_DEFAULT;

  // Drag the panel's left edge to resize it (remembered across pages).
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const w = Math.round(Math.min(rbMax(), Math.max(RB_MIN, window.innerWidth - ev.clientX)));
      write("right-width", String(w));
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  };

  return (
    <RightPanelProvider value={right}>
    <div className="shell" data-collapsed={collapsed || undefined} data-right={rightOpen || undefined}
      style={rightWidth ? ({ "--rb-w": `${rightWidth}px` } as React.CSSProperties) : undefined}>
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => setOpen(true)} aria-label={tx("Apri il menu", "Open menu")}>
          <MenuIcon />
        </button>
        <Link href={href("/")} className="brand">
          {siteName}
        </Link>
      </header>

      {open && <div className="scrim" onClick={close} aria-hidden="true" />}

      <aside className="sidebar" data-open={open || undefined} aria-label={tx("Navigazione", "Navigation")}>
        <div className="sb-head">
          <Link href={href("/")} className="brand" onClick={close} aria-label={siteName}>
            <Mark />
            <span className="sb-text">{siteName}</span>
          </Link>
          <button
            type="button"
            className="icon-btn sb-toggle"
            onClick={() => write("sidebar-collapsed", collapsed ? "0" : "1")}
            aria-label={collapsed ? tx("Espandi la barra laterale", "Expand sidebar") : tx("Riduci la barra laterale", "Collapse sidebar")}
            title={collapsed ? tx("Espandi", "Expand") : tx("Riduci", "Collapse")}
          >
            <PanelIcon />
          </button>
          <button type="button" className="icon-btn sb-close" onClick={close} aria-label={tx("Chiudi il menu", "Close menu")}>
            <CloseIcon />
          </button>
        </div>

        <nav className="sb-nav">
          <Link
            href={href("/")}
            className="sb-link"
            aria-current={rest === "/" ? "page" : undefined}
            onClick={close}
            aria-label={tx("Panoramica", "Overview")}
            title={tx("Panoramica", "Overview")}
          >
            <span className="sb-abbr sb-icon" aria-hidden="true">
              <HomeIcon />
            </span>
            <span className="sb-text">{tx("Panoramica", "Overview")}</span>
          </Link>

          <div className="sb-label sb-text">{tx("Indici", "Indexes")}</div>
          {INDICES.map((ix) => {
            const active = rest === `/${ix.slug}`;
            return (
              <div key={ix.id}>
                <Link
                  href={href(`/${ix.slug}/`)}
                  className="sb-link"
                  aria-current={active ? "page" : undefined}
                  onClick={close}
                  aria-label={ix.name}
                  title={ix.name}
                >
                  <span className="sb-abbr sb-tile" aria-hidden="true">
                    {ix.mark}
                  </span>
                  <span className="sb-text">{ix.name}</span>
                </Link>
                {active && <SubNav items={SECTIONS} lang={lang} onPick={close} />}
              </div>
            );
          })}

          <div className="sb-sep" />
          <Link
            href={href("/method/")}
            className="sb-link"
            aria-current={rest === "/method" ? "page" : undefined}
            onClick={close}
            aria-label={tx("Metodo e fonti", "Method and sources")}
            title={tx("Metodo e fonti", "Method and sources")}
          >
            <span className="sb-abbr sb-icon" aria-hidden="true">
              <BookIcon />
            </span>
            <span className="sb-text">{tx("Metodo e fonti", "Method and sources")}</span>
          </Link>
          {rest === "/method" && <SubNav items={METHOD_SECTIONS} lang={lang} onPick={close} />}
        </nav>

        <div className="sb-foot sb-text">
          <div className="sb-prefs">
            <div className="sb-switch" role="group" aria-label={tx("Tema", "Theme")}>
              {(
                [
                  ["system", tx("Auto", "Auto"), tx("Segui il sistema", "Follow the system")],
                  ["light", tx("Chiaro", "Light"), tx("Tema chiaro", "Light theme")],
                  ["dark", tx("Scuro", "Dark"), tx("Tema scuro", "Dark theme")],
                ] as const
              ).map(([key, label, title]) => (
                <button key={key} type="button" aria-pressed={theme === key} onClick={() => setTheme(key)} title={title}>
                  {label}
                </button>
              ))}
            </div>
            <div className="sb-switch" role="group" aria-label={tx("Lingua", "Language")}>
              {LANGS.map((l) => (
                // A plain link on purpose: switching language swaps the root
                // layout, so a full page load is the clean way to do it.
                <a
                  key={l}
                  href={`${BASE}${switchLangPath(pathname || "/", l)}`}
                  aria-current={l === lang ? "true" : undefined}
                  hrefLang={l}
                  lang={l}
                  title={l === "it" ? "Italiano" : "English"}
                  onClick={(e) => {
                    // stay on the same view and section of the page
                    e.currentTarget.search = window.location.search;
                    e.currentTarget.hash = window.location.hash;
                    // remembered by the language redirect at the site root
                    write("lang", l);
                  }}
                >
                  {l.toUpperCase()}
                </a>
              ))}
            </div>
          </div>
          {latest && (
            <p className="sb-note">
              {tx("Dati SEC fino al", "SEC data up to")} {f.dayShort(latest)}
            </p>
          )}
        </div>
      </aside>

      <div className="main">
        {children}
        <footer className="site-footer">
          <p>
            {tx(
              "Index Lens è un progetto indipendente, non affiliato, sponsorizzato o approvato da MSCI Inc., BlackRock o iShares. MSCI, MSCI World, MSCI Emerging Markets e MSCI ACWI sono marchi di MSCI Inc.; iShares è un marchio di BlackRock, Inc.: sono citati solo per indicare gli indici e i fondi. I dati non vengono da MSCI: sono ricostruiti dalle partecipazioni che gli ETF iShares pubblicano alla SEC e possono differire dall'indice ufficiale. Testi delle aziende da Wikipedia (CC BY-SA 4.0) e Wikidata (CC0). Solo informazione: non è consulenza finanziaria né un invito a investire.",
              "Index Lens is an independent project, not affiliated with, sponsored or endorsed by MSCI Inc., BlackRock or iShares. MSCI, MSCI World, MSCI Emerging Markets and MSCI ACWI are trademarks of MSCI Inc.; iShares is a trademark of BlackRock, Inc.: they are mentioned only to identify the indexes and the funds. The data does not come from MSCI: it is rebuilt from the holdings the iShares ETFs file with the SEC and may differ from the official index. Company texts from Wikipedia (CC BY-SA 4.0) and Wikidata (CC0). For information only: not financial advice or a solicitation to invest.",
            )}{" "}
            <Link href={href("/method/")}>{tx("Metodo e fonti", "Method and sources")}</Link>
          </p>
        </footer>
      </div>

      <aside className="rightbar" hidden={!rightOpen} aria-label={tx("Dettagli", "Details")}>
        <div
          className="rb-resize"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-valuenow={panelWidth}
          aria-valuemin={RB_MIN}
          aria-valuemax={960}
          aria-valuetext={tx(`Larghezza del pannello: ${panelWidth} pixel`, `Panel width: ${panelWidth} pixels`)}
          aria-label={tx(
            "Larghezza del pannello: frecce per cambiarla, Invio per tornare a quella iniziale",
            "Panel width: arrow keys to change it, Enter to reset",
          )}
          title={tx("Trascina per allargare; doppio click per la larghezza iniziale", "Drag to resize; double-click to reset")}
          onPointerDown={startResize}
          onDoubleClick={() => write("right-width", null)}
          onKeyDown={(e) => {
            // the handle is on the left edge: left = wider
            const step = e.shiftKey ? 80 : 20;
            const by: Record<string, number> = { ArrowLeft: step, ArrowRight: -step, ArrowUp: step, ArrowDown: -step };
            let w: number;
            if (e.key in by) w = panelWidth + by[e.key];
            else if (e.key === "Home") w = RB_MIN;
            else if (e.key === "End") w = rbMax();
            else if (e.key === "Enter") {
              e.preventDefault();
              return write("right-width", null);
            } else return;
            e.preventDefault();
            write("right-width", String(Math.round(Math.min(rbMax(), Math.max(RB_MIN, w)))));
          }}
        />
        <div
          ref={setRightSlot}
          className="rb-slot"
          // On small screens the panel covers the page: a modal dialog.
          {...(overlay && rightOpen
            ? { role: "dialog", "aria-modal": true, "aria-labelledby": RIGHT_PANEL_TITLE_ID, onKeyDown: trapFocus }
            : {})}
        />
      </aside>
    </div>
    </RightPanelProvider>
  );
}

/** In-page anchors shown under the active sidebar entry. */
function SubNav({
  items,
  lang,
  onPick,
}: {
  items: readonly { id: string; label: Record<Lang, string> }[];
  lang: Lang;
  onPick: () => void;
}) {
  return (
    <ul className="sb-sections sb-text">
      {items.map((s) => (
        <li key={s.id}>
          <a href={`#${s.id}`} onClick={onPick}>
            {s.label[lang]}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Monochrome mark: three blocks of a treemap. */
function Mark() {
  return (
    <svg className="mark" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <rect x="0.5" y="0.5" width="10" height="17" rx="1.5" fill="currentColor" />
      <rect x="12" y="0.5" width="5.5" height="9" rx="1.5" fill="currentColor" opacity="0.55" />
      <rect x="12" y="11" width="5.5" height="6.5" rx="1.5" fill="currentColor" opacity="0.3" />
    </svg>
  );
}

const svgProps = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function MenuIcon() {
  return (
    <svg {...svgProps}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}
function CloseIcon() {
  return (
    <svg {...svgProps}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
function HomeIcon() {
  return (
    <svg {...svgProps}>
      <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />
    </svg>
  );
}
function BookIcon() {
  return (
    <svg {...svgProps}>
      <path d="M5 4.5h9.5a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2z" />
      <path d="M5 18a2 2 0 0 1 2-2h9.5M8.5 8h5M8.5 11h5" />
    </svg>
  );
}
function PanelIcon() {
  return (
    <svg {...svgProps}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9 4.5v15" />
    </svg>
  );
}
