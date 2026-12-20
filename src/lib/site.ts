// One place for the site's address, its languages, and shared links.

export type SiteLocale = "en" | "zh-TW";

// The site's own address, for links in emails and for Stripe. Set NEXT_PUBLIC_SITE_URL in Vercel.
// If it is missing, we use Vercel's own production address, and on a developer's computer localhost.
export function getSiteUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) {
    console.error("NEXT_PUBLIC_SITE_URL is not set. Using the Vercel address for links:", vercel);
    return `https://${vercel.replace(/\/+$/, "")}`;
  }
  if (process.env.NODE_ENV !== "production") return "http://localhost:3000";
  console.error("NEXT_PUBLIC_SITE_URL is not set. Links in emails will be broken until it is.");
  return "";
}

// The site's host name (for example toronto-natea.org), used where an ID needs a domain.
// If the address is missing, a plain name still keeps the ID unique.
export function getSiteHost(): string {
  try {
    return new URL(getSiteUrl()).host;
  } catch {
    return "natea";
  }
}

// Turns any saved language value into one the site supports (English if unknown).
export function toSiteLocale(value: string | null | undefined): SiteLocale {
  return value === "zh-TW" ? "zh-TW" : "en";
}

// A full link to a page, in the person's language. Example: siteLink("/my-events", "zh-TW").
export function siteLink(path: string, locale?: string | null): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${getSiteUrl()}/${toSiteLocale(locale)}${cleanPath}`;
}

// A Google Maps search link for an address.
export function googleMapsSearchUrl(place: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

// The NATEA LINE group. Can be changed with NEXT_PUBLIC_LINE_GROUP_URL in Vercel without touching the code.
export const LINE_GROUP_URL = process.env.NEXT_PUBLIC_LINE_GROUP_URL || "https://line.me/ti/g/M8agqVHJnT";
