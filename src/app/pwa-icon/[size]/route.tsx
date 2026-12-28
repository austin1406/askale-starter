import { appIcon } from "@/lib/app-icon";

const SIZES = ["192", "512"] as const;

export function generateStaticParams() {
  return SIZES.map((size) => ({ size }));
}

/** PNG icons for the web app manifest (src/app/manifest.ts). */
export async function GET(_request: Request, { params }: RouteContext<"/pwa-icon/[size]">) {
  const { size } = await params;
  if (!(SIZES as readonly string[]).includes(size)) return new Response("Not found", { status: 404 });
  return appIcon(Number(size));
}
