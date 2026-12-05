import Link from "next/link";

import { signOut } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/admin", label: "Pipeline", key: "pipeline" },
  { href: "/admin/contacts", label: "Customers", key: "contacts" },
] as const;

/** Title, who's signed in, the admin menu and Sign out. Shared by every admin page. */
export function AdminHeader({ title, email, current }: { title: string; email: string; current: (typeof NAV)[number]["key"] }) {
  return (
    <header>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as {email}</p>
        </div>
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
      <nav aria-label="Admin" className="mt-6 flex gap-1 border-b border-border">
        {NAV.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            aria-current={current === item.key ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              current === item.key ? "border-accent text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
