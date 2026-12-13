const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Small country flag (SVG from flag-icons, copied to /public/flags at build time). */
export function Flag({ code }: { code: string | null | undefined }) {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  return (
    <span
      className="flag"
      aria-hidden="true"
      style={{ backgroundImage: `url(${BASE}/flags/${code.toLowerCase()}.svg)` }}
    />
  );
}
