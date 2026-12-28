import type { MetadataRoute } from "next";

import { site } from "@/site.config";

/**
 * Lets the business owner add their dashboard to their phone's home screen ("Add to Home Screen"
 * on iPhone, "Install app" on Android). It opens /admin full screen like an app. Scoped to /admin,
 * so visitors to the public site never get an install prompt.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${site.shortName} dashboard`,
    short_name: site.shortName.length > 12 ? "Dashboard" : site.shortName,
    description: `Leads, customers and messages for ${site.shortName}.`,
    start_url: "/admin",
    scope: "/admin",
    display: "standalone",
    background_color: site.brand.paper,
    theme_color: site.brand.paper,
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
