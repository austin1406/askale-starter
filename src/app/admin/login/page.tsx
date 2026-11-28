import { Suspense } from "react";

import { site } from "@/site.config";
import { LoginForm } from "./login-form";

export default function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="font-display text-3xl font-semibold">Sign in</h1>
      <p className="mt-2 text-sm text-muted-foreground">For the {site.name} team. We&apos;ll email you a link, no password needed.</p>
      <Suspense fallback={<LoginForm />}>
        <LoginFormWithError searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginFormWithError({ searchParams }: { searchParams: PageProps<"/admin/login">["searchParams"] }) {
  const { error } = await searchParams;
  return <LoginForm linkError={error === "link"} />;
}
