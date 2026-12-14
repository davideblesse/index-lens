import type { NextConfig } from "next";

// On GitHub Pages the site lives under /<repo-name>; set NEXT_PUBLIC_BASE_PATH
// at build time (e.g. "/index-lens"). Empty for local development.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  // Fully static site: `next build` writes plain HTML/JS/JSON into `out/`.
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  // the dev-mode badge sits on top of the sidebar footer (theme switch)
  devIndicators: false,
  // cacheComponents / partialPrefetching are not supported with static export.
  experimental: {
    // app/global-not-found.tsx: one 404 page (out/404.html) for both root layouts
    globalNotFound: true,
  },
};

export default nextConfig;
