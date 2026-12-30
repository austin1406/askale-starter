import { site } from "@/site.config";

/** Fills {first}, {business}, {owner}, {link}, {when}, {review} in a message template from site.config.ts. */
export function fill(template: string, vars: { name?: string | null; link?: string; when?: string } = {}) {
  const first = vars.name?.trim().split(/\s+/)[0] || "there";
  const values: Record<string, string> = {
    first,
    business: site.shortName,
    owner: site.owner,
    link: vars.link ?? "",
    when: vars.when ?? "",
    review: site.googleReviewUrl,
  };
  // One pass with a function replacer: a "$&" or "$'" in a customer's name is kept as typed
  // (a string replacement would treat it as a pattern), and a name like "{link}" isn't expanded.
  return template
    .replace(/\{(first|business|owner|link|when|review)\}/g, (_, key: string) => values[key])
    .replace(/\s+([.!?])/g, "$1")
    .trim();
}

/** Absolute booking link for texts and emails. */
export function bookingLink() {
  return site.bookingUrl.startsWith("http") ? site.bookingUrl : `${site.url}${site.bookingUrl}`;
}

/**
 * True once site.googleReviewUrl is the client's real link. Until then nothing sends the
 * placeholder to customers: review requests skip, /review is 404, the "review" saved reply hides.
 */
export function hasReviewLink() {
  return /^https:\/\//.test(site.googleReviewUrl) && !site.googleReviewUrl.includes("EXAMPLE");
}
