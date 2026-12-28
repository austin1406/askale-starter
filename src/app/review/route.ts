import { site } from "@/site.config";

/**
 * Short review link for business cards, invoices, receipts and QR codes: <domain>/review
 * sends people to the Google "write a review" page (site.googleReviewUrl).
 */
export function GET() {
  if (!site.googleReviewUrl || site.googleReviewUrl.includes("EXAMPLE")) {
    return new Response("Not found", { status: 404 });
  }
  return Response.redirect(site.googleReviewUrl, 302);
}
