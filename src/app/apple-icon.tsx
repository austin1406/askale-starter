import { appIcon } from "@/lib/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** iPhone home-screen icon (Add to Home Screen), built from site.config. */
export default function AppleIcon() {
  return appIcon(180);
}
