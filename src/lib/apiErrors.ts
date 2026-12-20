// Error messages that people see, in their own language.
// The text lives in messages/en.json and messages/zh-TW.json under "ApiErrors".
import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { createTranslator } from "next-intl";
import en from "../../messages/en.json";
import zhTW from "../../messages/zh-TW.json";
import { toSiteLocale, type SiteLocale } from "@/lib/site";

export type ApiErrorKey = keyof typeof en.ApiErrors;

// The visitor's language: the page that sent the request (/zh-TW/...), then the language cookie, else English.
export async function requestLocale(): Promise<SiteLocale> {
  const referer = (await headers()).get("referer");
  if (referer) {
    try {
      const first = new URL(referer).pathname.split("/")[1];
      if (first === "en" || first === "zh-TW") return first;
    } catch {
      // Not a valid address: use the cookie below.
    }
  }
  return toSiteLocale((await cookies()).get("NEXT_LOCALE")?.value);
}

// Technical messages from the database are passed through as they are (they are not ours to translate).
export function rawError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// An error response { error: "…" } with the message in the visitor's language.
// `values` fills in {placeholders}; `extra` adds fields next to error (for example a code the page checks).
export async function apiError(key: ApiErrorKey, status = 400, values?: Record<string, string | number>, extra?: Record<string, string>) {
  const locale = await requestLocale();
  const t = createTranslator({ locale, messages: (locale === "zh-TW" ? zhTW : en) as typeof en, namespace: "ApiErrors" });
  return NextResponse.json({ error: t(key, values), ...extra }, { status });
}
