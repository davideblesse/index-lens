"use client";

import { useCallback, useEffect, useState } from "react";
import type { FundId, Meta, Panel } from "./types";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const cache = new Map<string, Promise<unknown>>();

function load<T>(file: string): Promise<T> {
  let p = cache.get(file);
  if (!p) {
    p = fetch(`${BASE}/data/${file}`).then((res) => {
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      return res.json();
    });
    // A failed download is not remembered: the next attempt fetches again.
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return p as Promise<T>;
}

type State<T> = {
  data: T | null;
  error: string | null;
  /** data belongs to a previous file (the requested one is still loading) */
  stale: boolean;
  /** try again after an error */
  retry: () => void;
};

function useJson<T>(file: string | null): State<T> {
  const [state, setState] = useState<{ file: string | null; data: T | null; error: string | null }>({
    file: null,
    data: null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!file) return;
    let alive = true;
    load<T>(file).then(
      (data) => alive && setState({ file, data, error: null }),
      (e: unknown) => alive && setState({ file, data: null, error: String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [file, attempt]);
  const retry = useCallback(() => {
    setState((s) => ({ ...s, error: null }));
    setAttempt((a) => a + 1);
  }, []);
  // Keep showing the previous data while the next file loads (no flash).
  return {
    data: state.data,
    error: state.file === file ? state.error : null,
    stale: state.file !== file,
    retry,
  };
}

export const useMeta = () => useJson<Meta>("meta.json");
export const usePanel = (id: FundId | null) => useJson<Panel>(id ? `${id}.json` : null);

/** Short description of a company (Wikipedia intro + a few Wikidata facts). */
export interface About {
  qid: string;
  /** Wikipedia article title and intro, per language */
  it?: { t: string; x: string };
  en?: { t: string; x: string };
  /** Wikidata short description, per language */
  d?: { it?: string; en?: string };
  web?: string;
  founded?: number;
  hq?: { it?: string; en?: string };
  employees?: number;
  employeesYear?: number;
  /** SEC filer id: links to the annual reports on EDGAR */
  cik?: string;
  /** current listings: [exchange, ticker] */
  listings?: [string, string][];
}

export const ABOUT_SHARDS = 32;

/** Same hash as the pipeline (indexlens_pipeline.about.shard_of). */
export function aboutShard(id: string): number {
  let h = 0;
  for (let k = 0; k < id.length; k++) h = (Math.imul(h, 31) + id.charCodeAt(k)) >>> 0;
  return h % ABOUT_SHARDS;
}

/** About-info for one company, or null when there is none (undefined while loading). */
export function useAbout(id: string): About | null | undefined {
  const file = `about/${String(aboutShard(id)).padStart(2, "0")}.json`;
  const { data, error, stale } = useJson<Record<string, About>>(file);
  if (error) return null;
  // another shard may still be on screen: wait for the right one
  if (!data || stale) return undefined;
  return data[id] ?? null;
}
