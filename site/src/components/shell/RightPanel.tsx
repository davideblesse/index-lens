"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * The right sidebar of the app shell. The shell owns the column (`slot`,
 * resizable from its left edge); a page component fills it with
 * <RightPanel>, which opens the column while mounted.
 */
interface RightPanelState {
  slot: HTMLElement | null;
  /** the column is shown (it is hidden until a panel opens it) */
  open: boolean;
  setOpen: (open: boolean) => void;
}

const Ctx = createContext<RightPanelState>({ slot: null, open: false, setOpen: () => {} });
export const RightPanelProvider = Ctx.Provider;

/** id of the panel's heading: focused on open, and the dialog's label on small screens */
export const RIGHT_PANEL_TITLE_ID = "rb-title";

export function RightPanel({
  onClose,
  focusKey,
  children,
}: {
  onClose: () => void;
  /** what the panel shows: when it changes, focus goes back to the heading */
  focusKey: string;
  children: ReactNode;
}) {
  const { slot, open, setOpen } = useContext(Ctx);
  useEffect(() => {
    setOpen(true);
    return () => setOpen(false);
  }, [setOpen]);
  // Remember what opened the panel and give it the focus back on close
  // (unless the focus already went somewhere else).
  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      // after the page has laid out again without the column (a map tile may move)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const lost = !document.activeElement || document.activeElement === document.body;
          if (lost && trigger?.isConnected) trigger.focus({ preventScroll: true });
        }),
      );
    };
  }, []);
  // Keyboard and screen reader users land on the heading of what was opened.
  // (once the column is visible: a hidden element cannot take the focus)
  useEffect(() => {
    if (slot && open) document.getElementById(RIGHT_PANEL_TITLE_ID)?.focus({ preventScroll: true });
  }, [focusKey, slot, open]);
  if (!slot || typeof document === "undefined") return null;
  return (
    <>
      {createPortal(
        <div
          className="rb-panel"
          onKeyDown={(e) => {
            if (e.key !== "Escape" || e.defaultPrevented) return;
            e.preventDefault(); // the page's own Esc handler skips handled events
            onClose();
          }}
        >
          {children}
        </div>,
        slot,
      )}
      {/* only visible where the panel overlaps the page (narrow screens) */}
      {createPortal(<div className="rb-scrim" onClick={onClose} aria-hidden="true" />, document.body)}
    </>
  );
}
