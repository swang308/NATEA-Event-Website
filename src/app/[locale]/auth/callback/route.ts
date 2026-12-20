import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safeNext";
import { NEW_SIGNUP_FIRST_LOGIN_GAP_MS, NEW_SIGNUP_RECENT_MS } from "@/lib/rules";

type Props = { request: Request };

export async function GET(request: Props["request"]) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const locale = url.pathname.split("/")[1] || "en";
  const next = url.searchParams.get("next");

  if (!code) {
    return NextResponse.redirect(new URL(`/${locale}/login?error=oauth_callback`, url.origin));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(new URL(`/${locale}/login?error=oauth_callback`, url.origin));
  }

  // New Google sign-up? Send them to complete their profile.
  // First login: created_at and last_sign_in_at are close together (see NEW_SIGNUP_* in rules.ts).
  // Returning login: last_sign_in_at is well after created_at.
  if (!next) {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const createdAt = user.created_at ? new Date(user.created_at).getTime() : 0;
      const lastSignIn = user.last_sign_in_at ? new Date(user.last_sign_in_at).getTime() : 0;
      const isNewUser =
        Date.now() - createdAt < NEW_SIGNUP_RECENT_MS &&
        Math.abs(lastSignIn - createdAt) < NEW_SIGNUP_FIRST_LOGIN_GAP_MS;

      if (isNewUser) {
        return NextResponse.redirect(new URL(`/${locale}/profile`, url.origin));
      }
    }
  }

  const cookieStore = await cookies();
  let savedNext: string | null = null;
  try {
    savedNext = decodeURIComponent(cookieStore.get("natea_next")?.value ?? "");
  } catch {
    savedNext = null;
  }
  const redirectTo = safeNext(next) ?? safeNext(savedNext) ?? `/${locale}`;
  const response = NextResponse.redirect(new URL(redirectTo, url.origin));
  response.cookies.delete("natea_next");
  return response;
}
