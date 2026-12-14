"use client";

import { useI18n } from "@/lib/i18n";
import { scaleLinear, scaleLog, scaleUtc } from "d3-scale";
import { line as d3line } from "d3-shape";
import { useId, useRef, useState } from "react";
import { useWidth } from "./useWidth";

export interface LineSeries {
  id: string;
  label: string;
  color: string; // CSS color or var(--series-n)
  points: { x: Date; y: number }[];
}

interface Props {
  series: LineSeries[];
  height?: number;
  yFormat: (v: number) => string;
  xFormat: (d: Date) => string;
  /** include this value in the y-domain (e.g. 0 or 100) */
  baseline?: number;
  ariaLabel: string;
  /** logarithmic y axis: equal distances = equal percentage changes */
  log?: boolean;
}


const M = { top: 10, right: 108, bottom: 34, left: 48 };

export function LineChart({ series, height = 260, yFormat, xFormat, baseline, ariaLabel, log = false }: Props) {
  const { tx, f } = useI18n();
  const shortMonth = f.monthTick;
  const longDate = f.dayShort;
  const [ref, width] = useWidth<HTMLDivElement>();
  // Point under the crosshair (index into the x values), from the pointer or the arrow keys.
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = useId();
  const summaryId = `${clipId}-summary`;

  const all = series.flatMap((s) => s.points);
  const xsMap = new Map<number, Date>();
  for (const p of all) xsMap.set(p.x.getTime(), p.x);
  const xs = [...xsMap.values()].sort((a, b) => a.getTime() - b.getTime());

  if (!all.length) return <div ref={ref} className="chart" style={{ height }} />;

  const innerW = Math.max(10, width - M.left - M.right);
  const innerH = height - M.top - M.bottom;
  const x = scaleUtc()
    .domain([xs[0], xs[xs.length - 1]])
    .range([0, innerW]);
  let yMin = Math.min(...all.map((p) => p.y));
  let yMax = Math.max(...all.map((p) => p.y));
  if (baseline != null) {
    yMin = Math.min(yMin, baseline);
    yMax = Math.max(yMax, baseline);
  }
  const pad = (yMax - yMin) * 0.06 || 1;
  const yLin = scaleLinear()
    .domain([yMin - (baseline != null && yMin === baseline ? 0 : pad), yMax + pad])
    .nice(5)
    .range([innerH, 0]);
  const lo = Math.max(1e-6, yMin) / 1.08;
  const hi = yMax * 1.08;
  const y = log && yMin > 0 ? scaleLog().domain([lo, hi]).range([innerH, 0]) : yLin;
  const yTicks = log && yMin > 0 ? logTicks(lo, hi) : yLin.ticks(5);
  const xTicks = x.ticks(Math.max(2, Math.floor(innerW / 90)));
  // Short spans: label months instead of repeating the same year.
  const spanYears = (xs[xs.length - 1].getTime() - xs[0].getTime()) / 3.156e10;
  const tickFormat = spanYears < 2.5 ? shortMonth : xFormat;
  const path = d3line<{ x: Date; y: number }>()
    .x((p) => x(p.x))
    .y((p) => y(p.y));

  const hoverDate = hoverIdx != null && hoverIdx < xs.length ? xs[hoverIdx] : null;

  // End labels, nudged apart to avoid collisions.
  const ends = series
    .filter((s) => s.points.length)
    .map((s) => {
      const last = s.points[s.points.length - 1];
      return { s, last, ty: y(last.y) };
    })
    .sort((a, b) => a.ty - b.ty);
  // Each label is two lines (value + name) when there is more than one series.
  const gap = series.length > 1 ? 28 : 14;
  for (let i = 1; i < ends.length; i++) {
    if (ends[i].ty - ends[i - 1].ty < gap) ends[i].ty = ends[i - 1].ty + gap;
  }
  // If the stack runs past the bottom, push it back up (keeping the spacing).
  const lastLine = series.length > 1 ? 12 : 0;
  const overflow = ends.length ? ends[ends.length - 1].ty + lastLine - innerH : 0;
  if (overflow > 0) {
    for (let i = ends.length - 1; i >= 0; i--) {
      const limit = i === ends.length - 1 ? innerH - lastLine : ends[i + 1].ty - gap;
      ends[i].ty = Math.min(ends[i].ty, limit);
    }
  }

  // Nearest x for the crosshair.
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left - M.left;
    let best = 0;
    for (let k = 1; k < xs.length; k++) if (Math.abs(x(xs[k]) - px) < Math.abs(x(xs[best]) - px)) best = k;
    setHoverIdx(best);
  };

  // Keyboard: arrows step through the points and show the same tooltip.
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const n = xs.length;
    const cur = hoverDate ? (hoverIdx as number) : null;
    const big = Math.max(1, Math.round(n / 10));
    const moves: Record<string, () => number> = {
      ArrowRight: () => (cur == null ? n - 1 : cur + 1),
      ArrowLeft: () => (cur == null ? n - 1 : cur - 1),
      PageUp: () => (cur ?? n - 1) + big,
      PageDown: () => (cur ?? n - 1) - big,
      Home: () => 0,
      End: () => n - 1,
    };
    if (e.key === "Escape" && cur != null) {
      e.preventDefault(); // handled: the page's Esc shortcuts skip it
      setHoverIdx(null);
      return;
    }
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    setHoverIdx(Math.max(0, Math.min(n - 1, move())));
  };

  // What the tooltip shows, also read out to screen readers.
  const valuesAt = (d: Date) =>
    series.map((s) => {
      const p = s.points.find((q) => q.x.getTime() === d.getTime());
      return { s, text: p ? yFormat(p.y) : "—" };
    });
  const summary = series
    .filter((s) => s.points.length)
    .map((s) => {
      const a = s.points[0];
      const b = s.points[s.points.length - 1];
      return `${s.label}: ${yFormat(a.y)} (${longDate(a.x)}) → ${yFormat(b.y)} (${longDate(b.x)})`;
    })
    .join("; ");

  const tipLeft = hoverDate ? M.left + x(hoverDate) : 0;
  const flip = tipLeft > width - 200;

  return (
    <div
      ref={ref}
      className="chart"
      style={{ height }}
      tabIndex={0}
      role="group"
      aria-label={ariaLabel}
      aria-describedby={summaryId}
      onKeyDown={onKey}
      onBlur={() => setHoverIdx(null)}
    >
      <p id={summaryId} className="sr-only">
        {summary}.{" "}
        {tx("Usa le frecce per scorrere i valori.", "Use the arrow keys to step through the values.")}
      </p>
      <p className="sr-only" aria-live="polite">
        {hoverDate
          ? `${longDate(hoverDate)}: ${valuesAt(hoverDate)
              .map(({ s, text }) => `${s.label} ${text}`)
              .join(", ")}`
          : ""}
      </p>
      {series.length > 1 && (
        <div className="legend" aria-hidden>
          {series.map((s) => (
            <span key={s.id}>
              <span className="swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <svg
        ref={svgRef}
        width={width}
        height={height - (series.length > 1 ? 26 : 0)}
        aria-hidden="true"
        viewBox={`0 0 ${width} ${height - (series.length > 1 ? 26 : 0)}`}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={-4} y={-4} width={innerW + 8} height={innerH + 8} />
          </clipPath>
        </defs>
        <g transform={`translate(${M.left},${M.top})`}>
          {yTicks.map((t) => (
            <g key={t} transform={`translate(0,${y(t)})`}>
              <line x2={innerW} stroke="var(--grid)" strokeWidth={1} />
              <text x={-8} dy="0.32em" textAnchor="end">
                {yFormat(t)}
              </text>
            </g>
          ))}
          {baseline != null && y(baseline) >= 0 && y(baseline) <= innerH && (
            <line x2={innerW} y1={y(baseline)} y2={y(baseline)} stroke="var(--axis)" strokeWidth={1} />
          )}
          {xTicks.map((t) => (
            <text key={t.getTime()} x={x(t)} y={innerH + 18} textAnchor="middle">
              {tickFormat(t)}
            </text>
          ))}
          <g clipPath={`url(#${clipId})`}>
            {series.map((s) => (
              <path
                key={s.id}
                d={path(s.points) ?? undefined}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </g>
          {ends.map(({ s, last, ty }) => (
            <g key={s.id}>
              <circle cx={x(last.x)} cy={y(last.y)} r={4} fill={s.color} stroke="var(--surface-1)" strokeWidth={2} />
              <text x={innerW + 8} y={ty} dy="0.32em" className="label-strong">
                {yFormat(last.y)}
              </text>
              {series.length > 1 && (
                <text x={innerW + 8} y={ty + 12} dy="0.32em">
                  {s.label.length > 18 ? `${s.label.slice(0, 17)}…` : s.label}
                </text>
              )}
            </g>
          ))}
          {hoverDate && (
            <g pointerEvents="none">
              <line x1={x(hoverDate)} x2={x(hoverDate)} y2={innerH} stroke="var(--axis)" strokeWidth={1} />
              {series.map((s) => {
                const p = s.points.find((q) => q.x.getTime() === hoverDate.getTime());
                return p ? (
                  <circle
                    key={s.id}
                    cx={x(p.x)}
                    cy={y(p.y)}
                    r={4.5}
                    fill={s.color}
                    stroke="var(--surface-1)"
                    strokeWidth={2}
                  />
                ) : null;
              })}
            </g>
          )}
          <rect
            width={innerW}
            height={innerH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHoverIdx(null)}
          />
        </g>
      </svg>
      {hoverDate && (
        <div
          className="tooltip"
          aria-hidden="true"
          style={{
            top: (series.length > 1 ? 26 : 0) + M.top,
            left: flip ? undefined : tipLeft + 12,
            right: flip ? width - tipLeft + 12 : undefined,
          }}
        >
          <div className="t-title">{longDate(hoverDate)}</div>
          {valuesAt(hoverDate).map(({ s, text }) => (
            <div className="t-row" key={s.id}>
              <span>
                <span className="swatch" style={{ background: s.color }} />
                {s.label}
              </span>
              <span>{text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Round" values (1-2-5 per decade) inside [lo, hi], thinned to at most ~6. */
function logTicks(lo: number, hi: number): number[] {
  // Wide ranges: only the decades (100, 1.000, 10.000), evenly spaced on a log axis.
  const decades: number[] = [];
  for (let e = Math.ceil(Math.log10(lo)); 10 ** e <= hi; e++) decades.push(10 ** e);
  if (decades.length >= 3) return decades;
  // More than a decade: 1-2-5 steps; within a decade, finer ones.
  const steps = hi / lo >= 10 ? [1, 2, 5] : [1, 1.5, 2, 3, 5, 7];
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of steps) {
      const v = m * 10 ** e;
      if (v >= lo && v <= hi) out.push(v);
    }
  }
  while (out.length > 7) {
    // keep every other tick, always keeping the round decades
    const kept = out.filter((v, k) => k % 2 === 0 || Number.isInteger(Math.log10(v)));
    if (kept.length === out.length) break;
    out.splice(0, out.length, ...kept);
  }
  return out;
}
