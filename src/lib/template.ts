import { site } from "@/site.config";

/** Fills {first}, {business}, {owner}, {link}, {when}, {review} in a message template from site.config.ts. */
export function fill(template: string, vars: { name?: string | null; link?: string; when?: string } = {}) {
  const first = vars.name?.trim().split(/\s+/)[0] || "there";
  return template
    .replaceAll("{first}", first)
    .replaceAll("{business}", site.shortName)
    .replaceAll("{owner}", site.owner)
    .replaceAll("{link}", vars.link ?? "")
    .replaceAll("{when}", vars.when ?? "")
    .replaceAll("{review}", site.googleReviewUrl)
    .replace(/\s+([.!?])/g, "$1")
    .trim();
}

/** Absolute booking link for texts and emails. */
export function bookingLink() {
  return site.bookingUrl.startsWith("http") ? site.bookingUrl : `${site.url}${site.bookingUrl}`;
}
