import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthForm, AuthFormLabels } from "@/components/AuthForm";
import { routing } from "@/i18n/routing";

type Props = { params: Promise<{ locale: string }> };
export const instant = false;
export function generateStaticParams() { return routing.locales.map((locale) => ({ locale })); }
export default async function SignupPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Routes.signup");
  return (
    <main className="grid min-h-screen place-items-center bg-bg2 px-5">
      <section className="w-full max-w-xl rounded-2xl border border-line bg-card p-8 shadow-sm">
        <h1 className="display text-4xl font-extrabold">{t("title")}</h1>
        <p className="mt-4 leading-7 text-muted">{t("description")}</p>
        <AuthForm mode="signup" locale={locale} labels={t.raw("form") as AuthFormLabels} />
      </section>
    </main>
  );
}
