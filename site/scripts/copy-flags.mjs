// Copy the SVG flags (flag-icons, MIT) of the countries present in the data
// into public/flags, so the static site ships only the ~50 it needs.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dataDir = join(root, "public/data");
const outDir = join(root, "public/flags");
const srcDir = join(root, "node_modules/flag-icons/flags/4x3");

const codes = new Set();
for (const f of readdirSync(dataDir)) {
  if (!f.endsWith(".json") || f === "meta.json") continue;
  const panel = JSON.parse(readFileSync(join(dataDir, f), "utf8"));
  for (const c of panel.companies) if (c.country) codes.add(c.country.toLowerCase());
}

mkdirSync(outDir, { recursive: true });
const missing = [];
for (const cc of codes) {
  const src = join(srcDir, `${cc}.svg`);
  if (existsSync(src)) copyFileSync(src, join(outDir, `${cc}.svg`));
  else missing.push(cc);
}
copyFileSync(join(root, "node_modules/flag-icons/LICENSE"), join(outDir, "LICENSE"));
console.log(`flags: ${codes.size - missing.length} copied${missing.length ? `, missing: ${missing.join(" ")}` : ""}`);
