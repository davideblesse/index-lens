import type { MetadataRoute } from "next";
import { absUrl } from "@/lib/site";

// Static export: written once at build time as out/robots.txt.
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: absUrl("/sitemap.xml"),
  };
}
