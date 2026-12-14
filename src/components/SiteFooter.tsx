import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { NateaLogo } from "@/components/NateaLogo";
import { LINE_GROUP_URL } from "@/lib/site";

export async function SiteFooter({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "Common" });
  return (
    <footer className="border-t border-line bg-card py-10">
      <div className="container flex flex-wrap items-center justify-between gap-6">
        <Link href="/" className="flex items-center gap-3">
          <NateaLogo />
          <span className="display text-xl font-extrabold tracking-tight">NATEA</span>
        </Link>
        <p className="text-sm text-muted">{t("footerTagline")}</p>
        <div className="flex items-center gap-5 text-sm font-bold">
          <Link href="/events" className="text-ink hover:text-purple">{t("events")}</Link>
          <a href={LINE_GROUP_URL} target="_blank" rel="noreferrer" className="text-ink hover:text-purple">Line</a>
        </div>
      </div>
    </footer>
  );
}