"use client";

import { useI18n } from "@/lib/i18n";

export interface BarItem {
  key: string;
  label: string;
  value: number;
  muted?: boolean;
}

interface Props {
  items: BarItem[];
  max?: number;
  selected?: string | null;
  onSelect?: (key: string) => void;
}

/** Ranked horizontal bars: one series, one color; values always visible. */
export function BarList({ items, max, selected, onSelect }: Props) {
  const { f } = useI18n();
  const top = max ?? Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="barlist">
      {items.map((it) => {
        const content = (
          <>
            <span className="name" title={it.label} style={{ fontWeight: selected === it.key ? 650 : undefined }}>
              {it.label}
            </span>
            <span className="track">
              <span className="bar" style={{ width: `${(it.value / top) * 100}%` }} />
            </span>
            <span className="val">{f.pct(it.value)}</span>
          </>
        );
        return (
          <li key={it.key} className={it.muted || (selected && selected !== it.key) ? "muted" : undefined}>
            {onSelect && !it.muted ? (
              <button
                type="button"
                className="barrow"
                onClick={() => onSelect(it.key)}
                aria-pressed={selected === it.key}
              >
                {content}
              </button>
            ) : (
              <div className="barrow">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
