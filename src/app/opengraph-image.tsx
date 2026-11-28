import { ImageResponse } from "next/og";

import { site } from "@/site.config";

export const alt = `${site.name}: ${site.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Social share card built from site.config.ts: name, tagline, phone.
export default function OpengraphImage() {
  const b = site.brand;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: b.ink,
          color: b.paper,
          padding: "72px 80px",
        }}
      >
        <div style={{ fontSize: 56, fontWeight: 700, letterSpacing: -2 }}>{site.name}</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 68, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>{site.tagline}</div>
          <div style={{ display: "flex", marginTop: 28, height: 8, width: 160, background: b.accent }} />
        </div>
        <div style={{ fontSize: 30, opacity: 0.7 }}>{site.areaServed.slice(0, 2).join(" · ")}</div>
      </div>
    ),
    size,
  );
}
