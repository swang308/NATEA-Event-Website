// One place for how dates and prices look, on the site and in emails.
// (Safe for both server and browser code.)
import { TIME_ZONE } from "@/lib/rules";

// Chinese pages show dates the Taiwanese way; everything else (and every email) uses Canadian English.
export function dateLocale(locale?: string | null): string {
  return locale === "zh-TW" ? "zh-TW" : "en-CA";
}

export type DateStyleName = "fullDateTime" | "dateTime" | "longDate" | "date" | "time";

// Examples are in English; Chinese pages get the same parts in Chinese.
const DATE_STYLES: Record<DateStyleName, Intl.DateTimeFormatOptions> = {
  fullDateTime: { dateStyle: "full", timeStyle: "short" }, // Saturday, December 19, 2026 at 7:00 p.m.
  dateTime: { dateStyle: "medium", timeStyle: "short" }, // Dec 19, 2026, 7:00 p.m.
  longDate: { dateStyle: "long" }, // December 19, 2026
  date: { dateStyle: "medium" }, // Dec 19, 2026
  time: { timeStyle: "short" }, // 7:00 p.m.
};

// A reusable formatter in Toronto time, for code that formats many dates.
// Pass a style name, or your own options for a special layout. Leave out locale for emails.
export function dateFormatter(style: DateStyleName | Intl.DateTimeFormatOptions, locale?: string | null): Intl.DateTimeFormat {
  const options = typeof style === "string" ? DATE_STYLES[style] : style;
  return new Intl.DateTimeFormat(dateLocale(locale), { timeZone: TIME_ZONE, ...options });
}

// Formats one date in Toronto time. Leave out locale for emails (always English).
export function formatDate(value: string | number | Date, style: DateStyleName | Intl.DateTimeFormatOptions, locale?: string | null): string {
  return dateFormatter(style, locale).format(new Date(value));
}

// A Toronto time as "YYYY-MM-DDTHH:mm", the value a datetime-local input expects.
// The server runs in UTC, so the time zone must be given explicitly.
export function toTorontoInputValue(value: string | Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

// Prices are whole Canadian dollars on the site: "$40 CAD".
export function formatCad(dollars: number): string {
  return `$${dollars} CAD`;
}

// Card payments (Stripe) count in cents: 4000 → "$40.00 CAD".
export function formatCadCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)} CAD`;
}
