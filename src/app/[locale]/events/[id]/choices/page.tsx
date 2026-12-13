import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { getEventChoices } from "@/lib/choices";
import { ChoicesForm } from "@/components/ChoicesForm";
import { TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ locale: string; id: string }> };

export const instant = false;

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-bg2 px-4 py-10 sm:px-6">
      <section className="mx-auto w-full max-w-2xl rounded-2xl border border-line bg-card p-8 md:p-12">
        <Link href="/" className="flex items-center gap-3">
          <span className="gradient-mix grid h-10 w-10 place-items-center rounded-xl text-lg font-bold text-white">N</span>
          <span className="display text-xl font-extrabold tracking-tight">NATEA</span>
        </Link>
        {children}
      </section>
    </main>
  );
}

export default async function EventChoicesPage({ params }: Props) {
  const { locale, id } = await params;
  await connection();
  setRequestLocale(locale);
  const now = new Date();
  const t = await getTranslations("Routes.choices");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const message = (text: string, linkHref: "/login" | "/my-events", linkLabel: string) => (
    <Card>
      <p className="mt-8 text-muted">{text}</p>
      <Link href={linkHref === "/login" ? { pathname: "/login", query: { next: `/${locale}/events/${id}/choices` } } : linkHref} className="mt-6 inline-flex rounded-full bg-teal px-6 py-3.5 font-bold text-white">{linkLabel}</Link>
    </Card>
  );

  if (!user) return message(t("loginRequired"), "/login", t("login"));

  const admin = createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: event } = await admin.from("events").select("id, title, status, choices_cutoff_at").eq("id", id).maybeSingle();
  if (!event || event.status !== "published") return message(t("notFound"), "/my-events", t("back"));

  const { data: rsvp } = await admin.from("rsvps").select("id, payment_status, plus_ones, plus_one_name").eq("event_id", id).eq("user_id", user.id).maybeSingle();
  if (!rsvp || !["paid", "free"].includes(rsvp.payment_status)) return message(t("notEligible"), "/my-events", t("back"));

  const categories = await getEventChoices(admin, id);
  if (categories.length === 0) return message(t("noChoices"), "/my-events", t("back"));

  const [{ data: answerRows }, { data: noteRows }] = await Promise.all([
    admin.from("event_choice_answers").select("id, person, category_id, option_id").eq("rsvp_id", rsvp.id),
    admin.from("event_choice_notes").select("person, note").eq("rsvp_id", rsvp.id),
  ]);

  const answerIds = (answerRows ?? []).map((row) => row.id);
  const { data: detailRows } = answerIds.length
    ? await admin.from("event_choice_answer_details").select("answer_id, detail_id, value_id").in("answer_id", answerIds)
    : { data: [] as { answer_id: string; detail_id: string; value_id: string }[] };

  const initial = {
    attendee: { selected: {} as Record<string, string[]>, details: {} as Record<string, Record<string, string>>, note: "" },
    guest: { selected: {} as Record<string, string[]>, details: {} as Record<string, Record<string, string>>, note: "" },
  };
  for (const row of answerRows ?? []) {
    const person = row.person === "guest" ? "guest" : "attendee";
    (initial[person].selected[row.category_id] ??= []).push(row.option_id);
    for (const detail of (detailRows ?? []).filter((item) => item.answer_id === row.id)) {
      (initial[person].details[row.option_id] ??= {})[detail.detail_id] = detail.value_id;
    }
  }
  // A category that is now "pick one" shows only one pick, even if more were saved earlier.
  for (const category of categories) {
    if (!category.allowMultiple) {
      for (const person of ["attendee", "guest"] as const) {
        const picks = initial[person].selected[category.id];
        if (picks && picks.length > 1) initial[person].selected[category.id] = picks.slice(0, 1);
      }
    }
  }
  for (const row of noteRows ?? []) initial[row.person === "guest" ? "guest" : "attendee"].note = row.note;

  const dateFormat = new Intl.DateTimeFormat(locale === "zh-TW" ? "zh-TW" : "en-CA", { timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short" });
  const cutoff = event.choices_cutoff_at ? new Date(event.choices_cutoff_at) : null;
  const closed = Boolean(cutoff && cutoff <= now);
  const intro = closed
    ? t("closed", { date: dateFormat.format(cutoff!) })
    : cutoff
      ? t("introWithCutoff", { date: dateFormat.format(cutoff) })
      : t("intro");
  const guestTitle = rsvp.plus_ones > 0 ? t("forGuest", { name: rsvp.plus_one_name || t("guestFallback") }) : null;

  return (
    <Card>
      <h1 className="display mt-8 text-3xl font-extrabold">{t("title", { event: event.title })}</h1>
      <p className="mt-3 text-muted">{intro}</p>
      <ChoicesForm
        eventId={id}
        categories={categories}
        guestTitle={guestTitle}
        initial={initial}
        readOnly={closed}
        labels={{
          forYou: t("forYou"),
          pickOne: t("pickOne"),
          pickMany: t("pickMany"),
          notes: t("notes"),
          save: t("save"),
          saving: t("saving"),
          saved: cutoff ? t("savedWithCutoff", { date: dateFormat.format(cutoff) }) : t("saved"),
          missing: t("missing"),
          missingDetail: t("missingDetail"),
          optional: t("detailOptional"),
          choose: t("detailChoose"),
          error: t("error"),
        }}
      />
      <Link href="/my-events" className="mt-8 inline-flex text-sm font-bold text-purple underline">{t("back")}</Link>
    </Card>
  );
}
