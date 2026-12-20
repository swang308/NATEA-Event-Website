import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { getEventChoices } from "@/lib/choices";
import { ChoicesManager, type ChoicesManagerLabels } from "@/components/ChoicesManager";
import { toTorontoInputValue } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = { params: Promise<{ locale: string; id: string }> };

export const instant = false;

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-bg2 px-4 py-10 sm:px-6">
      <section className="mx-auto w-full max-w-2xl rounded-2xl border border-line bg-card p-6 md:p-10">
        {children}
      </section>
    </main>
  );
}

// The organizer builds the choices form (food, drink, anything) on its own page, away from the event details.
export default async function ChoicesSetupPage({ params }: Props) {
  const { locale, id } = await params;
  await connection();
  setRequestLocale(locale);
  const t = await getTranslations("Routes.choicesAdmin");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const message = (text: string, href: "/login" | "/my-events", label: string) => (
    <Card>
      <p className="text-muted">{text}</p>
      <Link href={href === "/login" ? { pathname: "/login", query: { next: `/${locale}/events/${id}/choices/setup` } } : { pathname: "/my-events", query: { tab: "organizing" } }} className="mt-6 inline-flex rounded-full bg-teal px-6 py-3.5 font-bold text-white">{label}</Link>
    </Card>
  );

  if (!user) return message(t("results.loginRequired"), "/login", t("results.login"));

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, id, user.id));
  if (!allowed) return message(t("results.noAccess"), "/my-events", t("results.back"));

  const { data: event } = await admin.from("events").select("id, title, choices_cutoff_at").eq("id", id).maybeSingle();
  if (!event) return message(t("results.notFound"), "/my-events", t("results.back"));

  const categories = await getEventChoices(admin, id);
  const cutoff = event.choices_cutoff_at ? toTorontoInputValue(event.choices_cutoff_at) : "";

  return (
    <Card>
      <h1 className="display text-3xl font-extrabold">{t("page.title", { event: event.title })}</h1>
      <div className="mt-4 flex flex-wrap gap-3 text-sm font-bold">
        <Link href={`/events/${id}/choices/results`} className="rounded-full border border-line bg-white px-4 py-2 text-purple">{t("page.viewResults")}</Link>
        <Link href={`/events/${id}/edit`} className="rounded-full border border-line bg-white px-4 py-2 text-purple">{t("page.backToEvent")}</Link>
      </div>
      <ChoicesManager labels={t.raw("setup") as ChoicesManagerLabels} eventId={id} initialCategories={categories} initialCutoff={cutoff} />
    </Card>
  );
}
