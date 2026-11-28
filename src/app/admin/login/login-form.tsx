"use client";

import { useActionState } from "react";
import { Loader2, MailCheck } from "lucide-react";

import { requestMagicLink, type LoginState } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm({ linkError }: { linkError?: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(requestMagicLink, {});

  if (state.sent) {
    return (
      <div className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-soft)]">
        <MailCheck className="size-6 text-success" />
        <p className="mt-3 font-medium">Check your email</p>
        <p className="mt-1 text-sm text-muted-foreground">
          If {state.email} has access, a sign-in link is on its way. It works once and expires in an hour.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="mt-8 space-y-5 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-soft)]">
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state.email} required />
      </div>
      {(state.error || linkError) && (
        <p role="alert" className="rounded-lg bg-muted px-3 py-2 text-sm text-destructive">
          {state.error ?? "That sign-in link has expired or was already used. Request a new one."}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" />}
        Email me a sign-in link
      </Button>
    </form>
  );
}
