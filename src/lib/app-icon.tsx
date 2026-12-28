import { ImageResponse } from "next/og";

import { site } from "@/site.config";

/**
 * Square app icon built from site.config: the business's first letter on its ink colour.
 * Used for the phone home-screen shortcut to /admin (and the Apple touch icon).
 * Swap for the client's real logo mark if they have one.
 */
export function appIcon(size: number) {
  const b = site.brand;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: b.ink,
          color: b.paper,
          fontSize: size * 0.56,
          fontWeight: 700,
        }}
      >
        {site.shortName.charAt(0).toUpperCase()}
      </div>
    ),
    { width: size, height: size },
  );
}
