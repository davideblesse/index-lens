"use client";

import { scaleLinear, scaleUtc } from "d3-scale";
import { area, curveMonotoneX, line } from "d3-shape";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { monthsBetween, periodShift } from "@/lib/periods";
import { useWidth } from "../useWidth";

interface Props {
  periods: string[];
  j: number;
  onChange: (j: number) => void;
  /** index price level at each snapshot (base 100), drawn behind the quarters */
  level: number[];
}

const H = 64; // sparkline height
const AXIS = 22;
const PAD = 12;
const STEP_MS = 1300;

/**
 * Time scrubber for the snapshots: one dot per quarter on top of the index's
 * price curve (rebuilt from the holdings, so it covers the whole history).
 * Drag, click, arrow keys, or play to watch it evolve.
 */
export function Timeline({ periods, j, onChange, level }: Props) {
  const { tx, f } = useI18n();
  const [ref, width] = useWidth<HTMLDivElement>(800);
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const dragging = useRef(false);
  // useId may contain characters that break url(#…) references
  const clipId = `tl-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const n = periods.length;

  const dates = useMemo(() => periods.map((p) => new Date(p)), [periods]);
  const x = scaleUtc()
    .domain([dates[0], dates[n - 1]])
    .range([PAD, Math.max(PAD + 1, width - PAD)]);

  const levels = useMemo(() => dates.map((d, i) => ({ d, v: level[i] ?? 100 })), [dates, level]);

  const vs = levels.map((p) => p.v);
  const y = scaleLinear()
    .domain([Math.min(...vs), Math.max(...vs)])
    .range([H - 2, 8]);
  const areaPath = area<{ d: Date; v: number }>()
    .x((p) => x(p.d))
    .y0(H)
    .y1((p) => y(p.v))
    .curve(curveMonotoneX)(levels);
  const linePath = line<{ d: Date; v: number }>()
    .x((p) => x(p.d))
    .y((p) => y(p.v))
    .curve(curveMonotoneX)(levels);

  // Year ticks, thinned out so labels never collide (about 40px apart at least).
  const y0 = dates[0].getUTCFullYear() + 1;
  const y1 = dates[n - 1].getUTCFullYear();
  const perYear = (x(new Date(Date.UTC(y0 + 1, 0, 1))) - x(new Date(Date.UTC(y0, 0, 1)))) || 1;
  const every = [1, 2, 5, 10].find((k) => k * perYear >= 40) ?? 10;
  const years: Date[] = [];
  for (let yr = y0; yr <= y1; yr++) {
    if (yr % every === 0 || every === 1) years.push(new Date(Date.UTC(yr, 0, 1)));
  }

  // Playback: one quarter per step, stop at the end.
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (j >= n - 1) setPlaying(false);
      else onChange(j + 1);
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [playing, j, n, onChange]);

  const nearest = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return j;
    const t = x.invert(clientX - r.left).getTime();
    let best = 0;
    for (let i = 1; i < n; i++) {
      if (Math.abs(dates[i].getTime() - t) < Math.abs(dates[best].getTime() - t)) best = i;
    }
    return best;
  };

  const go = (k: number) => {
    setPlaying(false);
    onChange(Math.max(0, Math.min(n - 1, k)));
  };

  const togglePlay = () => {
    if (playing) return setPlaying(false);
    if (j >= n - 1) onChange(0);
    setPlaying(true);
  };

  const sx = x(dates[j]);
  // by date: snapshots are not always a quarter apart
  const quartersAgo = Math.round(monthsBetween(periods[j], periods[n - 1]) / 3);

  return (
    <div className="timeline">
      <div className="tl-head">
        <button
          type="button"
          className="tl-play"
          onClick={togglePlay}
          aria-label={playing ? tx("Metti in pausa", "Pause") : tx("Riproduci l'evoluzione nel tempo", "Play the evolution over time")}
          title={playing ? tx("Pausa", "Pause") : tx("Riproduci trimestre per trimestre", "Play quarter by quarter")}
        >
          {playing ? (
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <rect x="2.5" y="2" width="3" height="10" rx="1" fill="currentColor" />
              <rect x="8.5" y="2" width="3" height="10" rx="1" fill="currentColor" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3.5 2.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L4.4 1.7a.6.6 0 0 0-.9.5Z" fill="currentColor" />
            </svg>
          )}
        </button>
        <div className="tl-date">
          <strong>{f.day(periods[j])}</strong>
          <span className="muted">
            {j === n - 1
              ? tx("ultima fotografia", "latest snapshot")
              : quartersAgo <= 1
                ? tx("un trimestre fa", "one quarter ago")
                : tx(`${quartersAgo} trimestri fa`, `${quartersAgo} quarters ago`)}
          </span>
        </div>
        <div className="tl-steps">
          <button type="button" className="tl-step" onClick={() => go(j - 1)} disabled={j === 0} aria-label={tx("Fotografia precedente", "Previous snapshot")}>
            ‹
          </button>
          <button
            type="button"
            className="tl-step"
            onClick={() => go(j + 1)}
            disabled={j === n - 1}
            aria-label={tx("Fotografia successiva", "Next snapshot")}
          >
            ›
          </button>
        </div>
        <span className="tl-caption muted">
          {tx(
            "Sullo sfondo: andamento dei prezzi dell'indice in dollari, ricostruito dalle posizioni",
            "Background: index price trend in US dollars, rebuilt from the holdings",
          )}
        </span>
      </div>

      <div
        ref={ref}
        className="tl-track"
        role="slider"
        tabIndex={0}
        aria-label={tx("Data della fotografia", "Snapshot date")}
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={j}
        aria-valuetext={f.day(periods[j])}
        onKeyDown={(e) => {
          const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
          // a year back / forward, by date
          const year: Record<string, number> = { PageDown: -12, PageUp: 12 };
          if (e.key in step) go(j + step[e.key]);
          else if (e.key in year) go(periodShift(periods, j, year[e.key]));
          else if (e.key === "Home") go(0);
          else if (e.key === "End") go(n - 1);
          else return;
          e.preventDefault();
        }}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          go(nearest(e.clientX));
        }}
        onPointerMove={(e) => {
          const k = nearest(e.clientX);
          setHover(k);
          if (dragging.current && k !== j) go(k);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerLeave={() => setHover(null)}
      >
        <svg width={width} height={H + AXIS} aria-hidden="true">
          <defs>
            <clipPath id={clipId}>
              <rect x={0} y={0} width={Math.max(0, sx)} height={H} />
            </clipPath>
          </defs>
          <path d={areaPath ?? ""} className="tl-area" />
          <path d={areaPath ?? ""} className="tl-area past" clipPath={`url(#${clipId})`} />
          <path d={linePath ?? ""} className="tl-line" />
          <line x1={PAD} x2={width - PAD} y1={H} y2={H} className="tl-axis" />
          {years.map((d) => (
            <text key={d.getUTCFullYear()} x={x(d)} y={H + 17} textAnchor="middle" className="tl-year">
              {d.getUTCFullYear()}
            </text>
          ))}
          {hover != null && hover !== j && (
            <g className="tl-ghost">
              <line x1={x(dates[hover])} x2={x(dates[hover])} y1={4} y2={H} />
              <text x={x(dates[hover])} y={H + 17} textAnchor="middle">
                {f.month(periods[hover])}
              </text>
            </g>
          )}
          {dates.map((d, i) => (
            <circle key={i} cx={x(d)} cy={H} r={i === j ? 0 : 2.5} className={i <= j ? "tl-dot past" : "tl-dot"} />
          ))}
          <line x1={sx} x2={sx} y1={2} y2={H} className="tl-cursor" />
          <circle cx={sx} cy={H} r={6} className="tl-knob" />
        </svg>
      </div>
    </div>
  );
}
