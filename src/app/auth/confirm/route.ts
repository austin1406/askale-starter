import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabaseServer } from "@/lib/supabase/server";

/**
 * Where the magic link lands. Supports both link styles:
 *   ?token_hash=…&type=email  (custom email template, works on any device; see docs/setup-admin.md)
 *   ?code=…                   (Supabase's default template; works in the browser that asked for the link)
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const fail = NextResponse.redirect(new URL("/admin/login?error=link", request.url));

  const supabase = await getSupabaseServer();
  if (!supabase) return fail;

  const { error } = tokenHash && type
    ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    : code
      ? await supabase.auth.exchangeCodeForSession(code)
      : { error: new Error("missing token") };
  if (error) return fail;

  return NextResponse.redirect(new URL("/admin", request.url));
}
