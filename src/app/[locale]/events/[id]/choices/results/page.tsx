import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { getChoiceResults } from "@/lib/choiceResults";
import { SendChoicesEmailButton, type SendChoicesLabels } from "@/components/SendChoicesEmailButton";
import { TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ locale: string; id: string }> };

export const instant = false;

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-bg2 px-4 py-10 sm:px-6">
      <section className="mx-auto w-full max-w-4xl rounded-2xl border border-line bg-card p-6 md:p-10">
        <Link href="/" className="flex items-center gap-3">
          <span className="gradient-mix grid h-10 w-10 place-items-center rounded-xl text-lg font-bold text-white">N</span>
          <span className="display text-xl font-extrabold tracking-tight">NATEA</span>
        </Link>
        {children}
      </section>
    </main>
  );
}

// The organizer's page: totals per option, who picked what, notes, and who has not answered yet.
export default async function ChoicesResultsPage({ params }: Props) {
  const { locale, id } = await params;
  await connection();
  setRequestLocale(locale);
  const t = await getTranslations("Routes.choicesAdmin.results");
  const tAdmin = await getTranslations("Routes.choicesAdmin");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const message = (text: string, href: "/login" | "/my-events", label: string) => (
    <Card>
      <p className="mt-8 text-muted">{text}</p>
      <Link href={href === "/login" ? { pathname: "/login", query: { next: `/${locale}/events/${id}/choices/results` } } : { pathname: "/my-events", query: { tab: "organizing" } }} className="mt-6 inline-flex rounded-full bg-teal px-6 py-3.5 font-bold text-white">{label}</Link>
    </Card>
  );

  if (!user) return message(t("loginRequired"), "/login", t("login"));

  const admin = createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, id, user.id));
  if (!allowed) return message(t("noAccess"), "/my-events", t("back"));

  const results = await getChoiceResults(admin, id);
  if (!results) return message(t("notFound"), "/my-events", t("back"));

  const dateFormat = new Intl.DateTimeFormat(locale === "zh-TW" ? "zh-TW" : "en-CA", { timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short" });
  const answered = results.people.filter((person) => person.complete);
  const notAnswered = results.people.filter((person) => !person.complete);
  const cutoffPassed = Boolean(results.cutoffAt && new Date(results.cutoffAt) <= new Date());
  const withNotes = results.people.filter((person) => person.note);
  const personLabel = (person: { name: string; guestOf: string | null }) => (person.guestOf ? t("guestOf", { name: person.name, host: person.guestOf }) : person.name);

  return (
    <Card>
      <div className="mt-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="display text-3xl font-extrabold">{t("title", { event: results.eventTitle })}</h1>
          <p className="mt-2 text-sm text-muted">
            {results.startsAt ? `${dateFormat.format(new Date(results.startsAt))} · ` : ""}
            {results.cutoffAt ? t("cutoffUntil", { date: dateFormat.format(new Date(results.cutoffAt)) }) : t("noCutoff")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/events/${id}/choices/setup`} className="rounded-full border border-line bg-white px-5 py-2.5 text-sm font-bold text-purple">
            {tAdmin("page.editForm")}
          </Link>
          {results.categories.length > 0 && results.people.length > 0 && (
            <a href={`/api/events/${id}/choices/export`} className="rounded-full border border-purple px-5 py-2.5 text-sm font-bold text-purple">
              {t("downloadCsv")}
            </a>
          )}
        </div>
      </div>

      {results.categories.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line p-6 text-muted">
          {t("noForm")}
        </p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-bg2 p-4">
              <p className="text-sm text-muted">{t("peopleComing")}</p>
              <p className="display text-3xl font-extrabold">{results.people.length}</p>
            </div>
            <div className="rounded-xl bg-green-50 p-4">
              <p className="text-sm text-green-800">{t("answered")}</p>
              <p className="display text-3xl font-extrabold text-green-800">{answered.length}</p>
            </div>
            <div className="rounded-xl bg-amber-50 p-4">
              <p className="text-sm text-amber-800">{t("notYet")}</p>
              <p className="display text-3xl font-extrabold text-amber-800">{notAnswered.length}</p>
            </div>
          </div>

          <h2 className="display mt-10 text-2xl font-extrabold">{t("totals")}</h2>
          <p className="mt-1 text-sm text-muted">{t("totalsHint")}</p>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            {results.totals.map((category) => {
              const max = Math.max(1, ...category.options.map((option) => option.count));
              return (
                <div key={category.id} className="rounded-2xl border border-line bg-bg2 p-4">
                  <p className="font-bold">
                    {category.name} <span className="text-sm font-normal text-muted">({category.allowMultiple ? t("pickMany") : t("pickOne")})</span>
                  </p>
                  <ul className="mt-3 space-y-4">
                    {category.options.map((option) => (
                      <li key={option.id}>
                        <div className="flex items-center gap-3">
                          <span className="min-w-0 flex-1 text-sm">{option.label}</span>
                          <div className="h-3 w-24 rounded bg-white sm:w-32">
                            <div className="h-3 rounded bg-teal" style={{ width: `${(option.count / max) * 100}%` }} />
                          </div>
                          <span className="w-6 text-right text-sm font-bold">{option.count}</span>
                        </div>
                        {option.count > 0 && option.details.map((detail) => (
                          <p key={detail.name} className="mt-1 pl-3 text-xs text-muted">
                            {detail.name}:{" "}
                            {[
                              ...detail.values.filter((value) => value.count > 0).map((value) => `${value.label} ×${value.count}`),
                              ...(detail.none > 0 ? [`${t("notChosen")} ×${detail.none}`] : []),
                            ].join(", ") || "—"}
                          </p>
                        ))}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          <h2 className="display mt-10 text-2xl font-extrabold">{t("whoPicked")}</h2>
          {results.people.length === 0 ? (
            <p className="mt-3 text-muted">{t("nobody")}</p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-2xl border border-line">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-bg2 text-muted">
                  <tr>
                    <th className="px-3 py-2 font-bold">{t("colName")}</th>
                    {results.categories.map((category) => (
                      <th key={category.id} className="px-3 py-2 font-bold">{category.name}</th>
                    ))}
                    <th className="px-3 py-2 font-bold">{t("colNotes")}</th>
                  </tr>
                </thead>
                <tbody>
                  {results.people.map((person, index) => (
                    <tr key={`${person.rsvpId}-${index}`} className="border-t border-line align-top">
                      <td className="px-3 py-2">{personLabel(person)}</td>
                      {results.categories.map((category) => (
                        <td key={category.id} className="px-3 py-2">
                          {person.picks[category.id]?.length ? person.picks[category.id].map((pick) => <div key={pick}>{pick}</div>) : <span className="text-muted">—</span>}
                        </td>
                      ))}
                      <td className="px-3 py-2">{person.note || <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {withNotes.length > 0 && (
            <p className="mt-3 text-sm text-muted">{withNotes.length === 1 ? t("notesOne", { count: 1 }) : t("notesMany", { count: withNotes.length })}</p>
          )}

          {notAnswered.length > 0 && (
            <div className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="font-bold text-amber-900">{t("notAnsweredTitle", { count: notAnswered.length })}</p>
              <p className="mt-1 text-sm text-amber-900">{notAnswered.map(personLabel).join(" · ")}</p>
              {cutoffPassed ? (
                <p className="mt-3 text-sm text-amber-900">{t("deadlinePassed")}</p>
              ) : (
                <div className="mt-4">
                  <SendChoicesEmailButton
                    eventId={id}
                    count={new Set(notAnswered.map((person) => person.rsvpId)).size}
                    lastSent={results.formSentAt ? dateFormat.format(new Date(results.formSentAt)) : null}
                    labels={tAdmin.raw("send") as SendChoicesLabels}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}

      <Link href={{ pathname: "/my-events", query: { tab: "organizing" } }} className="mt-8 inline-flex text-sm font-bold text-purple underline">{t("back")}</Link>
    </Card>
  );
}
