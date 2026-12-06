import type { MetadataRoute } from "next";
import { absoluteUrl, indexingAllowed, PRIVATE_PATHS } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** robots.txt (§8): fora de produção, nada é rastreado. */
export default function robots(): MetadataRoute.Robots {
  if (!indexingAllowed()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS, "/api/"] },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
