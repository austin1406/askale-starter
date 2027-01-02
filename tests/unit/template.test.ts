import { describe, expect, it } from "vitest";

import { bookingLink, fill } from "@/lib/template";
import { site } from "@/site.config";

import { cfg } from "./helpers";

describe("fill (message templates)", () => {
  it("fills every placeholder", () => {
    const out = fill("Hi {first}, {owner} at {business}. Book: {link} on {when}. Review: {review}", {
      name: "Maria Lopez",
      link: "https://x.test/book",
      when: "Tue, Dec 2 at 3 PM",
    });
    expect(out).toBe(`Hi Maria, ${site.owner} at ${site.shortName}. Book: https://x.test/book on Tue, Dec 2 at 3 PM. Review: ${site.googleReviewUrl}`);
  });

  it("uses 'there' when the name is missing, blank or only spaces", () => {
    expect(fill("Hi {first}!", {})).toBe("Hi there!");
    expect(fill("Hi {first}!", { name: null })).toBe("Hi there!");
    expect(fill("Hi {first}!", { name: "   " })).toBe("Hi there!");
  });

  it("uses only the first word of the name, ignoring extra spaces and tabs", () => {
    expect(fill("Hi {first}!", { name: "  Jo\tAnne  Smith " })).toBe("Hi Jo!");
  });

  it("drops the space left before punctuation when a value is empty", () => {
    expect(fill("See you {when}.", {})).toBe("See you.");
    expect(fill("Book here {link} !", {})).toBe("Book here!");
  });

  it("keeps $ patterns in a customer's name exactly as typed", () => {
    expect(fill("Hi {first}!", { name: "$&" })).toBe("Hi $&!");
    expect(fill("Hi {first}, from {business}", { name: "$'x" })).toBe(`Hi $'x, from ${site.shortName}`);
    expect(fill("Hi {first}!", { name: "$$cash" })).toBe("Hi $$cash!");
  });

  it("doesn't expand placeholders typed into a customer's name", () => {
    expect(fill("Hi {first}, {link}", { name: "{link}", link: "https://x.test" })).toBe("Hi {link}, https://x.test");
  });

  it("leaves unknown placeholders alone", () => {
    expect(fill("Hi {nickname}")).toBe("Hi {nickname}");
  });

  it("every saved reply and module text in site.config fills with no leftover placeholders", () => {
    const texts = [
      ...site.crm.savedReplies.map((r) => r.text),
      ...Object.values(site.modules).flatMap((m) => ("sms" in m ? [m.sms as string] : [])),
      site.modules.aiChat.greeting,
    ];
    for (const t of texts) expect(fill(t, { name: "Ana", link: "https://x.test", when: "Mon at 9 AM" })).not.toMatch(/\{\w+\}/);
  });
});

describe("bookingLink", () => {
  it("makes a relative booking path absolute", () => {
    cfg.bookingUrl = "/contact#book";
    expect(bookingLink()).toBe(`${site.url}/contact#book`);
  });
  it("keeps a full Cal.com link as is", () => {
    cfg.bookingUrl = "https://cal.com/x/visit";
    expect(bookingLink()).toBe("https://cal.com/x/visit");
  });
});
