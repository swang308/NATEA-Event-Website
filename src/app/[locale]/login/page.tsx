import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthForm, AuthFormLabels } from "@/components/AuthForm";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { NateaLogo } from "@/components/NateaLogo";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ confirmed?: string }> };
export const instant = false;
export function generateStaticParams() { return routing.locales.map((locale) => ({ locale })); }
export default async function LoginPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { confirmed } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations("Routes.login");
  const tCommon = await getTranslations("Common");
  return (
    <main className="grid min-h-screen place-items-center bg-bg2 px-5">
      <section className="w-full max-w-xl rounded-2xl border border-line bg-card p-8 shadow-sm">
        <Link href="/" className="flex items-center gap-3">
          <NateaLogo />
          <span className="display text-xl font-extrabold tracking-tight">NATEA</span>
        </Link>

        <h1 className="display mt-8 text-4xl font-extrabold">{t("title")}</h1>
        <p className="mt-4 leading-7 text-muted">{t("description")}</p>
        {confirmed && <p role="status" className="mt-6 rounded-xl bg-green-50 px-4 py-3 text-sm font-bold text-green-800">{t("emailConfirmed")}</p>}
        <AuthForm mode="login" locale={locale} labels={t.raw("form") as AuthFormLabels} />
        <p className="mt-4 text-center text-sm text-muted">{t("noAccount")} <Link href="/signup" className="font-bold text-purple underline">{t("signUpLink")}</Link></p>
        <div className="mt-6 flex items-center justify-between">
          <Link href="/forgot-password" className="font-bold text-teal-d">{tCommon("forgotPassword")}</Link>
          <Link href="/" className="font-bold text-purple">{t("back")}</Link>
        </div>
      </section>
    </main>
  );
}
