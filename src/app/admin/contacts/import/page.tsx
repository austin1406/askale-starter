import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AdminHeader } from "@/app/admin/admin-header";
import { ImportForm } from "@/app/admin/crm-forms";
import { requireStaff } from "@/lib/admin-auth";
import { site } from "@/site.config";

export default function ImportPage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      <Import />
    </Suspense>
  );
}

async function Import() {
  const { email } = await requireStaff();
  if (!site.crm.import.enabled) notFound();
  return (
    <>
      <AdminHeader title="Import customers" email={email} current="contacts" />
      <p className="mt-4 text-sm">
        <Link href="/admin/contacts" className="text-muted-foreground underline underline-offset-4">
          ← All customers
        </Link>
      </p>
      <div className="mt-6 max-w-2xl space-y-4 text-sm leading-relaxed">
        <p>
          Upload a spreadsheet saved as <strong>CSV</strong> (Excel: File → Save As → CSV; Google Sheets: File → Download → CSV). The
          first row names the columns. We read <code>name</code>, <code>phone</code>, <code>email</code>, <code>tags</code> and{" "}
          <code>notes</code>; every row needs a phone or an email. Up to 1,000 customers per file.
        </p>
        <p className="text-muted-foreground">
          Customers you already have (same phone or email) aren&apos;t duplicated: they just get the new tags. Imported customers
          don&apos;t get any automatic texts or emails.
        </p>
        <ImportForm />
      </div>
    </>
  );
}
