"use client";

import { useMemo, useSyncExternalStore } from "react";

/*
 * Page state kept in the query string (?d=2024-05-31&c=…&g=cs&col=ret&agg=top50)
 * so links can be shared. Static export: the server never sees it, so it is
 * read on the client only (the server snapshot is empty).
 */

const EVENT = "indexlens:url";

function subscribe(cb: () => void) {
  window.addEventListener("popstate", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useUrlParams(): URLSearchParams {
  const search = useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** Current value of one parameter (outside React). */
export const urlParam = (key: string) => new URLSearchParams(window.location.search).get(key);

/**
 * Update some parameters (null removes one). "replace" for state that changes
 * a lot (slider, colours), "push" only for things Back should undo.
 * Next.js picks up native pushState / replaceState calls.
 */
export function setUrlParams(patch: Record<string, string | null>, mode: "push" | "replace" = "replace") {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(patch)) {
    if (v == null) url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  if (url.href === window.location.href) return;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(EVENT));
}
