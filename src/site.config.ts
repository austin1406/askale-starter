/**
 * Every piece of business info for this client lives here: name, contact details, hours,
 * services, copy, and which automations are switched on.
 * Pages, emails, texts and the LocalBusiness schema all read from this file.
 * Never hardcode the name, phone, prices or address anywhere else.
 *
 * New client? Work through docs/new-client-checklist.md; step 3 is filling in this file.
 * Everything below marked EXAMPLE is placeholder content for a made-up business.
 */

type Testimonial = { quote: string; name: string; detail: string };
type Faq = { q: string; a: string };
type Service = { title: string; body: string; icon: string };
type Hours = readonly [open: string, close: string] | null; // 24h "HH:MM" in site.timeZone, null = closed

export const site = {
  // ── Business ────────────────────────────────────────────────────────────────
  name: "Example Plumbing Co.", // EXAMPLE
  shortName: "Example Plumbing", // used in texts, keep it short
  /** Lowercase, dashes only. Names this site in Inngest and in shared Upstash keys. Never change it after launch. */
  slug: "example-plumbing",
  url: "https://example-plumbing.vercel.app", // the live domain once connected, no trailing slash
  tagline: "Fast, friendly plumbing in Richardson and Irving", // EXAMPLE
  description:
    "Licensed plumbers serving Richardson, Irving and the rest of Dallas–Fort Worth. Same-day repairs, water heaters and drain cleaning.", // EXAMPLE, ~150 characters, used by Google
  owner: "Sam", // first name used in emails and texts
  /**
   * The number customers call. With missed-call text-back on, this is the Twilio number,
   * which forwards to the real phone (TWILIO_FORWARD_TO). Use E.164: +1 then 10 digits.
   */
  phone: "+12145550123", // EXAMPLE
  /** True when `phone` can receive texts (the Twilio number, automation plans): /contact shows a "Text us" link. */
  phoneTakesTexts: false,
  email: "hello@example.com", // EXAMPLE, public contact email
  address: {
    // Leave street empty for service-area businesses that don't want a public address.
    street: "",
    city: "Richardson",
    region: "TX",
    postalCode: "75080",
    country: "US",
  },
  areaServed: ["Richardson, TX", "Irving, TX", "Dallas–Fort Worth"],
  /** Google Business Profile, used in the LocalBusiness schema and the footer. */
  googleProfileUrl: "",
  /** The "write a review" link from Google Business Profile (Ask for reviews → copy link). */
  googleReviewUrl: "https://g.page/r/EXAMPLE/review",
  /** schema.org type: Plumber, Electrician, HairSalon, Dentist, Restaurant, AutoRepair … or LocalBusiness. */
  schemaType: "Plumber",
  priceRange: "$$",
  socials: [] as readonly { label: string; href: string }[],

  // ── Hours ───────────────────────────────────────────────────────────────────
  timeZone: "America/Chicago",
  hours: {
    mon: ["08:00", "18:00"],
    tue: ["08:00", "18:00"],
    wed: ["08:00", "18:00"],
    thu: ["08:00", "18:00"],
    fri: ["08:00", "18:00"],
    sat: ["09:00", "14:00"],
    sun: null,
  } satisfies Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", Hours>,

  // ── Booking ─────────────────────────────────────────────────────────────────
  /** Where "Book now" buttons go. */
  bookingUrl: "/contact#book",
  /** Cal.com "username/event-slug". Empty hides the calendar on /contact. */
  calLink: "",
  ctaLabel: "Get a free quote",

  // ── Brand colours for emails and the share image (match src/app/globals.css) ──
  brand: { paper: "#f8f7f4", ink: "#1c1d21", accent: "#1f6feb", muted: "#5f6470", border: "#e3e2dd" },

  // ── Pages ───────────────────────────────────────────────────────────────────
  nav: [
    { href: "/services", label: "Services" },
    { href: "/about", label: "About" },
    { href: "/faq", label: "FAQ" },
    { href: "/contact", label: "Contact" },
  ],
  hero: {
    eyebrow: "Serving Richardson & Irving since 2012", // EXAMPLE
    title: "Plumbing fixed today, done right the first time.", // EXAMPLE
    body: "Leaks, clogs, water heaters and repipes. Upfront prices, tidy techs, and a real person on the phone.", // EXAMPLE
    points: ["Same-day appointments", "Upfront pricing", "Licensed & insured"], // EXAMPLE
  },
  services: [
    // EXAMPLE. icon: any lucide-react icon name listed in src/components/marketing/service-icons.ts
    { title: "Leak repair", body: "Dripping faucets, burst pipes and slab leaks found and fixed fast.", icon: "droplets" },
    { title: "Water heaters", body: "Tank and tankless repair or replacement, usually the same day.", icon: "flame" },
    { title: "Drain cleaning", body: "Kitchen, bath and main-line clogs cleared without the mess.", icon: "waves" },
    { title: "Emergency service", body: "Call any time. We pick up, and we tell you when we'll be there.", icon: "siren" },
  ] as readonly Service[],
  testimonials: [
    // EXAMPLE. Use real reviews only, with the customer's OK.
    { quote: "Showed up within two hours and fixed a leak two other companies couldn't find.", name: "Maria G.", detail: "Richardson" },
    { quote: "Fair price, explained everything, and cleaned up after. Our go-to plumber now.", name: "Derek T.", detail: "Irving" },
  ] as readonly Testimonial[],
  about: {
    title: "A local team that treats your home like ours", // EXAMPLE
    body: [
      "We're a family-owned plumbing company based in Richardson. Every job is done by our own licensed plumbers, never subcontractors.", // EXAMPLE
      "We give you the price before we start, and we stand behind the work with a one-year warranty.", // EXAMPLE
    ],
  },
  faqs: [
    // EXAMPLE
    { q: "Do you charge for estimates?", a: "No. We quote every job upfront, free, before any work starts." },
    { q: "Which areas do you serve?", a: "Richardson, Irving and most of Dallas–Fort Worth." },
    { q: "Are you licensed and insured?", a: "Yes. Every plumber on our team is licensed in Texas, and we carry full liability insurance." },
  ] as readonly Faq[],

  // ── Automations ($100/mo plan) ──────────────────────────────────────────────
  /**
   * Turn modules on or off per client. Each one also needs its service keys (see
   * docs/automations.md); a switched-on module without its keys simply does nothing.
   * Message templates: {first} = customer's first name, {business} = shortName,
   * {link} = review or booking link, {owner} = owner. Keep texts under 160 characters.
   */
  modules: {
    leadReply: {
      enabled: true,
      followUpAfterDays: 2,
      sms: "Hi {first}, thanks for reaching out to {business}! We got your message and will be in touch shortly.",
      followUpSms: "Hi {first}, just checking in from {business}. Still need a hand? Reply here or book: {link}",
    },
    bookingReminders: {
      enabled: true,
      hoursBefore: 24,
      sms: "Reminder from {business}: your appointment is {when}. Need to change it? {link}",
    },
    reviewRequests: {
      enabled: true,
      delayHours: 2,
      // Everyone gets the same Google link. Never send only happy customers to Google: Google's review
      // policy bans "selectively soliciting positive reviews" and the FTC bans suppressing bad ones.
      // Replies to this text reach the owner (forwarded email + inbox), so "how did we do?" still works.
      sms: "Thanks, {first}! How did {business} do? A quick review helps a lot: {link} Or reply here if we could do better.",
    },
    missedCallTextBack: {
      enabled: true,
      sms: "Sorry we missed your call! This is {business}. How can we help? Reply here and we'll get right back to you.",
    },
    afterHoursReply: {
      enabled: false,
      /**
       * With ANTHROPIC_API_KEY set, answer the text itself from this file's facts (like the chat)
       * and say when you open. Without the key, or if the AI call fails, the fixed text below goes.
       */
      ai: true,
      sms: "Thanks for your text! {business} is closed right now. We'll reply first thing when we open.",
    },
    rebookingReminders: {
      enabled: false,
      afterDays: 180,
      sms: "Hi {first}, it's been a while since your last visit with {business}. Want to book your next one? {link}",
    },
    referralAsk: {
      enabled: false,
      afterDays: 7,
      sms: "Hi {first}, glad we could help! If you know anyone who needs {business}, send them our way: {link}",
    },
    aiChat: {
      // Chat bubble on every public page. Answers only from this file (services, hours, area,
      // FAQs, contact details) and points visitors to the contact form or booking when it can't.
      // Needs ANTHROPIC_API_KEY (and Upstash for the limits). See docs/automations.md.
      enabled: false,
      greeting: "Hi! Ask me anything about {business}: services, hours, areas we cover.",
      /** Claude model. Haiku keeps chat at well under $1 a month per client at the cap below. */
      model: "claude-haiku-5-5",
      /** Visitor messages per month across the whole site. After this the chat asks people to call or use the form until the 1st. */
      monthlyMessageCap: 1000,
      /** Extra facts the bot may use (prices, brands, policies). Plain sentences, keep it short. */
      extraFacts: [] as readonly string[],
    },
    textAssistant: {
      // "Run it by text": the owner texts the business number from their own phone and an AI assistant
      // answers: "what's on today?", "any new leads?", "tell Maria I can come at 3", "move Maria to
      // 3 PM Thursday". Texts from any other number are handled as customers, as before.
      // Owner's number: ASSISTANT_OWNER_PHONES, else OWNER_ALERT_PHONE, else TWILIO_FORWARD_TO.
      // Anything that changes something (a text to a customer, moving a booking) waits for the owner to
      // text back a 4-digit code. Needs Twilio + Inngest; the Claude key for free-form requests
      // ("today", "tomorrow" and "leads" work without it); CAL_API_KEY to move bookings.
      // See docs/automations.md.
      enabled: false,
      /** Claude model that reads the owner's texts. */
      model: "claude-haiku-5-5",
      /** Owner texts the assistant will answer per month. After this it says to use /admin until the 1st. */
      monthlyCommandCap: 300,
      /** Whether the assistant's replies to the owner count toward smsMonthlyCap (texts to customers always do). */
      countsTowardTextCap: true,
      /** Minutes the owner has to text back the code before a pending change is dropped. */
      confirmMinutes: 15,
      /** After moving a booking, also text the customer the new time (when they gave a phone number). */
      textCustomerOnMove: true,
      moveSms: "Hi {first}, {business} here. Your appointment has moved to {when}. Reply here if that doesn't work for you.",
    },
  },
  /** Texts per month across all modules (plan cap). Sending stops for the month after this. */
  smsMonthlyCap: 500,

  // ── Alerts to the owner ─────────────────────────────────────────────────────
  ownerAlerts: {
    /**
     * Text the owner the moment a new lead comes in (name, phone, where from, first words).
     * Goes to OWNER_ALERT_PHONE, or TWILIO_FORWARD_TO if that's not set. Needs Twilio, so it's
     * for the automation plans; counts toward smsMonthlyCap. The lead email still goes too.
     */
    newLeadText: true,
    /**
     * Email the owner when a lead is still "New" on the pipeline this many hours after it came
     * in (counted from when the business is open, so nobody gets a 2 AM nudge). 0 = off.
     */
    staleLeadHours: 2,
  },

  // ── CRM in /admin ───────────────────────────────────────────────────────────
  /**
   * Customers, notes, the pipeline, tags, CSV export and tasks are in every plan and always on.
   * These switches are the extras (docs/setup-admin.md):
   *   inbox  = automation plans only ($100 and $75/mo). Texts count toward smsMonthlyCap.
   *   quotes, reports, import = paid upgrades, off unless the client pays for them.
   */
  crm: {
    /** Daily email to the business (CONTACT_TO_EMAIL) with today's and overdue tasks. Hour is 0-23 in timeZone. */
    taskDigest: { enabled: true, hour: 7 },
    /**
     * Results email to the business (CONTACT_TO_EMAIL) on the 1st of each month at this hour:
     * last month's leads, jobs done and, for modules that are on, bookings, review requests,
     * missed calls caught and texts used. Included in every plan.
     */
    monthlyReport: { enabled: true, hour: 8 },
    inbox: { enabled: true },
    quotes: {
      enabled: false,
      /** Sales tax added to quotes, e.g. 8.25. 0 = no tax line. */
      taxRatePercent: 0,
      /** Days the customer has to pay a Stripe invoice. */
      daysUntilDue: 7,
    },
    reports: { enabled: false },
    /**
     * One-tap starters in the message box on a customer's page (every plan that has the inbox).
     * {first} = customer's first name, {business}, {owner}, {link} = booking link, {review} = Google
     * review link. The owner can edit the text before sending. Ask Askale to change this list.
     */
    savedReplies: [
      { label: "Got it", text: "Hi {first}, this is {owner} from {business}. Got your message, I'll call you shortly." },
      { label: "Book a time", text: "Hi {first}, you can pick a time that works for you here: {link}" },
      { label: "On my way", text: "Hi {first}, {owner} from {business} here. I'm on my way and should be there in about 20 minutes." },
      { label: "Running late", text: "Hi {first}, sorry, we're running about 15 minutes behind. Thanks for your patience!" },
      { label: "Ask for a review", text: "Hi {first}, thanks again for choosing {business}! If you have a minute, a quick review really helps: {review}" },
    ] as readonly { label: string; text: string }[],
    import: { enabled: false },
  },

  // ── Before and after (docs/new-client-checklist.md, Phase 0 and "30 and 90 days") ──
  /**
   * The owner's own numbers from before launch, so the monthly report can show what changed.
   * Ask the four questions on the kickoff call and fill them in; leave any you didn't get as null
   * and that line is left out. The report words it as "since we launched", never "because of us".
   */
  results: {
    /** Go-live date, "YYYY-MM-DD". Empty = the "Since we launched" section stays hidden. */
    launchedOn: "",
    before: {
      /** When you asked, "YYYY-MM-DD". */
      collectedOn: "",
      /** Leads or calls asking for work, per month (their best guess). */
      leadsPerMonth: null as number | null,
      /** Calls they miss in a typical week. */
      missedCallsPerWeek: null as number | null,
      /** Google review count and star rating, from their Google Business Profile. */
      googleReviews: null as number | null,
      googleRating: null as number | null,
      /** Booked customers who don't show up, per month (only if they take bookings). */
      noShowsPerMonth: null as number | null,
    },
    /**
     * What you see or hear at each check-in (about 30 and 90 days after launch): look up the Google
     * review count and rating yourself, ask the owner about no-shows. Add one line per check-in, e.g.
     * { on: "2027-02-15", googleReviews: 31, googleRating: 4.7, noShowsPerMonth: 1 }.
     * The report uses the newest one.
     */
    checkIns: [] as readonly CheckIn[],
  },
} as const;

type CheckIn = { on: string; googleReviews?: number; googleRating?: number; noShowsPerMonth?: number };

export type Site = typeof site;
export type ModuleId = keyof Site["modules"];
