import type { Metadata } from "next";

import { site } from "@/site.config";

// Private area: keep it out of search results.
export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
  // "Add to Home Screen" on iPhone opens the dashboard full screen with this name.
  appleWebApp: { capable: true, title: site.shortName, statusBarStyle: "default" },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6">{children}</div>;
}
