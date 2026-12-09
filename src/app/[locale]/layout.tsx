import { NextIntlClientProvider } from "next-intl";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { routing } from "@/i18n/routing";

export default async function LocaleLayout({
  children,
  params,
}: Readonly<{ children: React.ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  // Bots probe paths like /.env, which makes "locale" = ".env" (no messages file). Return 404 instead of crashing.
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) notFound();
  const messages = (await import(`../../../messages/${locale}.json`)).default;

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <SiteHeader locale={locale} />
      {children}
      <SiteFooter locale={locale} />
    </NextIntlClientProvider>
  );
}
