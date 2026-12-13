import { scaleLinear } from "d3-scale";
import type { ColorMode, Leaf } from "./tree";

/**
 * Diverging scale: red (down) <- neutral gray -> blue (up). Blue/red instead
 * of green/red so the two poles stay distinguishable with color-vision
 * deficiencies; the legend and tooltip always carry the signed value too.
 */
const DIVERGING = ["#b3262a", "#e0686a", "#9a9a9a", "#5b9be6", "#1757ac"];

export const RANGE: Record<Exclude<ColorMode, "weight">, number> = { ret: 30, dw: 30 };

export function tileColor(mode: ColorMode, leaf: Leaf): string {
  if (mode === "weight") return "var(--seq-450)";
  const v = mode === "ret" ? leaf.ret : leaf.dw;
  if (v == null) return "var(--muted-mark)";
  const m = RANGE[mode];
  const s = scaleLinear<string>()
    .domain([-m, -m / 3, 0, m / 3, m])
    .range(DIVERGING)
    .clamp(true);
  return s(v);
}

export const legendStops = DIVERGING;

/** White text on dark fills, near-black on light ones. */
export function textOn(fill: string): string {
  if (fill.startsWith("var(")) return fill.includes("muted") ? "var(--text-primary)" : "#fff";
  const m = fill.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i) ?? fill.match(/rgb\((\d+), ?(\d+), ?(\d+)\)/);
  if (!m) return "#fff";
  const [r, g, b] = fill.startsWith("rgb")
    ? [Number(m[1]), Number(m[2]), Number(m[3])]
    : [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.6 ? "#111" : "#fff";
}
