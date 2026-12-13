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
  setOpen: (open: boolean) => void;
}

const Ctx = createContext<RightPanelState>({ slot: null, setOpen: () => {} });
export const RightPanelProvider = Ctx.Provider;

export function RightPanel({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { slot, setOpen } = useContext(Ctx);
  useEffect(() => {
    setOpen(true);
    return () => setOpen(false);
  }, [setOpen]);
  if (!slot || typeof document === "undefined") return null;
  return (
    <>
      {createPortal(children, slot)}
      {/* only visible where the panel overlaps the page (narrow screens) */}
      {createPortal(<div className="rb-scrim" onClick={onClose} aria-hidden="true" />, document.body)}
    </>
  );
}
