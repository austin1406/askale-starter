import type { MetadataRoute } from "next";

import { site } from "@/site.config";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["", ...site.nav.map((n) => n.href), "/privacy"];
  return [...new Set(paths)].map((path) => ({
    url: `${site.url}${path}`,
    changeFrequency: "monthly",
    priority: path === "" ? 1 : path === "/contact" ? 0.8 : 0.6,
  }));
}
