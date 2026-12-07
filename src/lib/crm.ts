/** Shared CRM types and small helpers (safe on the server and in the browser). */

export type Task = {
  id: string;
  created_at: string;
  contact_id: string | null;
  lead_id: string | null;
  title: string;
  due_at: string;
  done_at: string | null;
  author_email: string | null;
};

export type QuoteItem = { description: string; quantity: number; unit_cents: number };

export const QUOTE_STATUSES = ["draft", "sent", "invoiced", "paid", "void"] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Quote sent",
  invoiced: "Invoiced, unpaid",
  paid: "Paid",
  void: "Cancelled",
};

export type Quote = {
  id: string;
  number: number;
  created_at: string;
  contact_id: string;
  lead_id: string;
  items: QuoteItem[];
  tax_cents: number;
  total_cents: number;
  note: string | null;
  status: QuoteStatus;
  invoice_url: string | null;
  sent_at: string | null;
  invoiced_at: string | null;
  paid_at: string | null;
};

export type ContactStats = {
  contact_id: string;
  jobs: number;
  jobs_done: number;
  lifetime_cents: number;
  last_visit_at: string | null;
};

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usdRound = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function formatMoney(cents: number | null | undefined, round = false) {
  return (round ? usdRound : usd).format((cents ?? 0) / 100);
}

/** "$1,234.50" or "1234.5" → 123450 cents. Null if it isn't a sensible amount. */
export function parseMoney(input: string): number | null {
  const clean = input.replace(/[$,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export function quoteLabel(q: Pick<Quote, "number">) {
  return `Quote #${String(q.number).padStart(4, "0")}`;
}

/** Subtotal of the lines, the tax on it, and the total, all in cents. */
export function quoteTotals(items: QuoteItem[], taxRatePercent: number) {
  const subtotal = items.reduce((sum, i) => sum + Math.round(i.quantity * i.unit_cents), 0);
  const tax = Math.round((subtotal * taxRatePercent) / 100);
  return { subtotal, tax, total: subtotal + tax };
}

/** "VIP, repeat , Irving" → ["vip", "repeat", "irving"]: lowercase, no duplicates, max 20. */
export function parseTags(input: string) {
  const tags = input
    .split(/[,;\n]/)
    .map((t) => t.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 30))
    .filter(Boolean);
  return [...new Set(tags)].slice(0, 20);
}

// ── CSV ──────────────────────────────────────────────────────────────────────

function csvCell(value: unknown) {
  let s = value == null ? "" : String(value);
  // Stop spreadsheet apps from running a cell as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]) {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Small RFC 4180 parser: quoted cells, "" escapes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}
