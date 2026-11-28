import type { MetadataRoute } from "next";

import { site } from "@/site.config";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/auth/"] },
    sitemap: `${site.url}/sitemap.xml`,
  };
}
