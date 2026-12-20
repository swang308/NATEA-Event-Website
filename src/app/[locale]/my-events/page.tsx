import { connection } from "next/server";
import { Fragment } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { routing } from "@/i18n/routing";
import { PaymentButton } from "@/components/PaymentButton";
import { PaymentConfirmationList } from "@/components/PaymentConfirmationList";
import { CopyButton } from "@/components/CopyButton";
import { GuestNameEditor } from "@/components/GuestNameEditor";
import { RsvpButton } from "@/components/RsvpButton";
import { MyEventsTabs } from "@/components/MyEventsTabs";
import { RemindUnpaidButton, type RemindUnpaidLabels } from "@/components/RemindUnpaidButton";
import { UnpaidList, type UnpaidListLabels } from "@/components/UnpaidList";
import { PhotoUploader, type PhotoUploaderLabels } from "@/components/PhotoUploader";
import { loadPhotos, PHOTO_LIMIT, photoUploadWindow } from "@/lib/photos";
import { ATTENDING_STATUSES, rsvpAmount } from "@/lib/rules";
import { dateFormatter, formatDate, formatCad } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string }> };

export const instant = false;

export function generateStaticParams() { return routing.locales.map((locale) => ({ locale })); }

export default async function MyEventsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  const { tab } = await searchParams;
  await connection();
  const now = new Date();
  setRequestLocale(locale);
  const t = await getTranslations("Routes.myEvents");
  const tCommon = await getTranslations("Common");
  const tEventDetail = await getTranslations("EventDetail");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return <main className="grid min-h-screen place-items-center bg-bg2 px-5"><section className="w-full max-w-xl rounded-2xl border border-line bg-card p-8 text-center shadow-sm"><h1 className="display text-4xl font-extrabold">{t("title")}</h1><p className="mt-4 text-muted">{t("loginRequired")}</p><Link href={{ pathname: "/login", query: { next: `/${locale}/my-events` } }} className="mt-8 inline-flex rounded-full bg-teal px-6 py-3.5 font-bold text-white">{t("login")}</Link></section></main>;

  const [profileResult, hostedEventsResult, rsvpsResult] = await Promise.all([
    supabase.from("profiles").select("display_name, email, role, etransfer_email").eq("id", user.id).single(),
    supabase.from("events").select("id, title, starts_at, location, location_type, status, price_cad, organizer_id").eq("organizer_id", user.id).order("starts_at", { ascending: true }),
    supabase.from("rsvps").select("id, event_id, payment_status, plus_ones, plus_one_name, events(title, starts_at, ends_at, location, price_cad, etransfer_email, payment_deadline)").eq("user_id", user.id).order("created_at", { ascending: false }),
  ]);
  const profile = profileResult.data;
  const isAdmin = profile?.role === "admin";
  let hostedEvents = hostedEventsResult.data ?? [];
  // Also include events where this user is an accepted co-host
  // Use the admin client here, like the event detail page does,
  // so RLS on event_cohosts can't hide the row from My Events.
  const admin = createAdminClient();

  // Admin to-do: events waiting for approval and photos waiting for review (shown as a number on the Admin button).
  const [pendingEvents, pendingPhotos] = isAdmin
    ? await Promise.all([
        admin.from("events").select("id", { count: "exact", head: true }).eq("status", "pending"),
        admin.from("event_photos").select("id", { count: "exact", head: true }).eq("status", "pending"),
      ])
    : [{ count: 0 }, { count: 0 }];
  const adminTodo = { events: pendingEvents.count ?? 0, photos: pendingPhotos.count ?? 0 };
  const adminTodoTotal = adminTodo.events + adminTodo.photos;
  const adminTodoText = [
    adminTodo.events ? t("adminTodoEvents", { count: adminTodo.events }) : "",
    adminTodo.photos ? t("adminTodoPhotos", { count: adminTodo.photos }) : "",
  ].filter(Boolean).join(" · ");
  // Go straight to the page that has work waiting (events first).
  const adminHref = adminTodo.events === 0 && adminTodo.photos > 0 ? "/admin/photos" : "/admin/events";
  const { data: cohostRows } = await admin
    .from("event_cohosts")
    .select("event_id")
    .eq("user_id", user.id)
    .eq("status", "accepted");
  const cohostEventIds = (cohostRows ?? []).map((r) => r.event_id).filter((id) => !hostedEvents.some((e) => e.id === id));
  if (cohostEventIds.length) {
    const { data: cohostEvents } = await admin
      .from("events")
      .select("id, title, starts_at, location, location_type, status, price_cad, organizer_id")
      .in("id", cohostEventIds);
    hostedEvents = [...hostedEvents, ...(cohostEvents ?? [])].sort(
      (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()
    );
  }

  // Events I'm going to: soonest event first, later events after.
  const eventStart = (row: { events: unknown }) => {
    const info = (Array.isArray(row.events) ? row.events[0] : row.events) as { starts_at?: string } | null;
    return info?.starts_at ? new Date(info.starts_at).getTime() : Number.MAX_SAFE_INTEGER;
  };
  const rsvps = rsvpsResult.data ? [...rsvpsResult.data].sort((a, b) => eventStart(a) - eventStart(b)) : rsvpsResult.data;
  // The choices form (food, drink...): for each event I am going to, what is the state of my picks?
  const myRsvps = rsvps ?? [];
  const noRows = { data: [] as never[] };
  const [{ data: categoryRows }, { data: cutoffRows }, { data: answerRows }] = myRsvps.length
    ? await Promise.all([
        admin.from("event_choice_categories").select("id, event_id, name").in("event_id", myRsvps.map((row) => row.event_id)).order("sort_order", { ascending: true }),
        admin.from("events").select("id, choices_cutoff_at").in("id", myRsvps.map((row) => row.event_id)),
        admin.from("event_choice_answers").select("id, rsvp_id, person, category_id, option_id").in("rsvp_id", myRsvps.map((row) => row.id)),
      ])
    : [noRows, noRows, noRows];
  const optionIds = [...new Set((answerRows ?? []).map((row) => row.option_id))];
  const { data: optionRows } = optionIds.length
    ? await admin.from("event_choice_options").select("id, label").in("id", optionIds)
    : noRows;
  const optionLabel = new Map((optionRows ?? []).map((row) => [row.id, row.label]));
  // The details of each pick (for example sugar and ice), shown in brackets after the option.
  const pickedAnswerIds = (answerRows ?? []).map((row) => row.id);
  const { data: answerDetailRows } = pickedAnswerIds.length
    ? await admin.from("event_choice_answer_details").select("answer_id, detail_id, value_id").in("answer_id", pickedAnswerIds)
    : noRows;
  const valueIds = [...new Set((answerDetailRows ?? []).map((row) => row.value_id))];
  const { data: valueRows } = valueIds.length
    ? await admin.from("event_choice_detail_values").select("id, label").in("id", valueIds)
    : noRows;
  const valueLabel = new Map((valueRows ?? []).map((row) => [row.id, row.label]));
  const detailsText = (answerId: string) => {
    const labels = (answerDetailRows ?? []).filter((row) => row.answer_id === answerId).map((row) => valueLabel.get(row.value_id)).filter(Boolean);
    return labels.length ? ` (${labels.join(", ")})` : "";
  };
  const choiceDate = dateFormatter("dateTime", locale);

  const choiceInfo = new Map<string, { status: "todo" | "partial" | "done"; answered: number; needed: number; closed: boolean; cutoffText: string | null; lines: { who: string | null; items: string[] }[] }>();
  for (const row of myRsvps) {
    const categories = (categoryRows ?? []).filter((category) => category.event_id === row.event_id);
    if (!categories.length) continue;
    const hasGuest = ((row as { plus_ones?: number | null }).plus_ones ?? 0) > 0;
    const people = hasGuest ? (["attendee", "guest"] as const) : (["attendee"] as const);
    const mine = (answerRows ?? []).filter((answer) => answer.rsvp_id === row.id);
    let answered = 0;
    for (const person of people) for (const category of categories) if (mine.some((answer) => answer.person === person && answer.category_id === category.id)) answered += 1;
    const needed = people.length * categories.length;
    // One line per category, for example "Main: Duck noodles".
    const itemsFor = (person: "attendee" | "guest") => categories
      .map((category) => {
        const labels = mine
          .filter((answer) => answer.person === person && answer.category_id === category.id)
          .map((answer) => (optionLabel.get(answer.option_id) ? `${optionLabel.get(answer.option_id)}${detailsText(answer.id)}` : null))
          .filter(Boolean);
        return labels.length ? `${category.name}: ${labels.join(", ")}` : null;
      })
      .filter((item): item is string => Boolean(item));
    const lines = people.map((person) => ({
      who: person === "guest" ? ((row as { plus_one_name?: string | null }).plus_one_name || t("guest")) : hasGuest ? profile?.display_name || null : null,
      items: itemsFor(person),
    })).filter((line) => line.items.length > 0);
    const cutoffValue = (cutoffRows ?? []).find((event) => event.id === row.event_id)?.choices_cutoff_at;
    const cutoff = cutoffValue ? new Date(cutoffValue) : null;
    choiceInfo.set(row.event_id, {
      status: answered === 0 ? "todo" : answered >= needed ? "done" : "partial",
      answered,
      needed,
      closed: Boolean(cutoff && cutoff <= now),
      cutoffText: cutoff ? choiceDate.format(cutoff) : null,
      lines,
    });
  }

  const renderChoices = (row: { event_id: string; payment_status: string }) => {
    const info = choiceInfo.get(row.event_id);
    if (!info || !ATTENDING_STATUSES.includes(row.payment_status)) return null;
    const needsAction = !info.closed && info.status !== "done";
    const tone = info.status === "done" ? "border-green-200 bg-green-50" : info.closed ? "border-line bg-bg2" : "border-amber-300 bg-amber-50";
    const statusText = info.status === "done" ? t("choicesDone") : info.closed ? t("choicesMissed") : info.status === "partial" ? t("choicesPartial", { done: info.answered, total: info.needed }) : t("choicesTodo");
    const buttonLabel = info.closed ? t("choicesView") : info.status === "todo" ? t("choicesChooseNow") : info.status === "partial" ? t("choicesFinish") : t("choicesChange");
    const showButton = !(info.closed && info.answered === 0);
    return (
      <div className={`mt-4 rounded-xl border p-4 ${tone}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-ink">{t("choicesTitle")}</p>
            <p className="mt-0.5 text-sm text-muted">{statusText}</p>
          </div>
          {showButton && (
            <Link href={`/events/${row.event_id}/choices`} className={needsAction ? "rounded-full bg-teal px-5 py-2 text-sm font-bold text-white" : "rounded-full border border-line bg-white px-5 py-2 text-sm font-bold text-purple"}>
              {buttonLabel}
            </Link>
          )}
        </div>
        {info.lines.length > 0 && (
          <div className="mt-3 space-y-3 border-t border-black/5 pt-3 text-sm text-ink">
            {info.lines.map((line, index) => (
              <div key={index}>
                {line.who && <p className="font-bold">{line.who}</p>}
                <ul className="mt-0.5 space-y-0.5">
                  {line.items.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
            ))}
          </div>
        )}
        {info.cutoffText && <p className="mt-2 text-xs text-muted">{info.closed ? t("choicesClosedOn", { date: info.cutoffText }) : t("choicesUntil", { date: info.cutoffText })}</p>}
      </div>
    );
  };
  const hostedEventIds = (hostedEvents ?? []).map((event) => event.id);
  // Which of my hosted events already have a choices form? (one form per event)
  const { data: hostedFormRows } = hostedEventIds.length
    ? await admin.from("event_choice_categories").select("event_id").in("event_id", hostedEventIds)
    : { data: [] as { event_id: string }[] };
  const eventsWithForm = new Set((hostedFormRows ?? []).map((row) => row.event_id));
  // For "Remind unpaid people": how many people still have to pay, per hosted paid event.
  const paidHostedIds = (hostedEvents ?? []).filter((event) => event.price_cad > 0).map((event) => event.id);
  const [{ data: unpaidRows }, { data: reminderRows }] = paidHostedIds.length
    ? await Promise.all([
        admin.from("rsvps").select("id, event_id, user_id, plus_ones, created_at").in("event_id", paidHostedIds).eq("payment_status", "unpaid").order("created_at", { ascending: true }),
        admin.from("events").select("id, organizer_id, payment_deadline, payment_reminder_sent_at").in("id", paidHostedIds),
      ])
    : [{ data: [] as { id: string; event_id: string; user_id: string; plus_ones: number | null; created_at: string }[] }, { data: [] as { id: string; organizer_id: string; payment_deadline: string | null; payment_reminder_sent_at: string | null }[] }];
  const reminderInfo = new Map((reminderRows ?? []).map((row) => [row.id, row]));
  const unpaidCount = (eventId: string) => (unpaidRows ?? []).filter((row) => row.event_id === eventId && row.user_id !== reminderInfo.get(eventId)?.organizer_id).length;
  // Names for the "haven't paid yet" list
  const unpaidUserIds = [...new Set((unpaidRows ?? []).map((row) => row.user_id))];
  const { data: unpaidProfiles } = unpaidUserIds.length
    ? await admin.from("profiles").select("id, display_name, email").in("id", unpaidUserIds)
    : { data: [] as { id: string; display_name: string | null; email: string | null }[] };
  const unpaidProfileById = new Map((unpaidProfiles ?? []).map((row) => [row.id, row]));
  const unpaidDate = dateFormatter("date", locale);
  const unpaidPeople = (eventId: string, price: number) => (unpaidRows ?? [])
    .filter((row) => row.event_id === eventId && row.user_id !== reminderInfo.get(eventId)?.organizer_id)
    .map((row) => {
      const person = unpaidProfileById.get(row.user_id);
      return {
        rsvpId: row.id,
        name: person?.display_name || person?.email || "—",
        email: person?.email || "",
        amount: rsvpAmount(price, row.plus_ones),
        rsvpDate: row.created_at ? unpaidDate.format(new Date(row.created_at)) : null,
      };
    });
  const deadlinePassed = (eventId: string) => {
    const deadline = reminderInfo.get(eventId)?.payment_deadline;
    return Boolean(deadline && new Date(deadline) <= now);
  };
  const canRemind = (eventId: string) => {
    const deadline = reminderInfo.get(eventId)?.payment_deadline;
    return unpaidCount(eventId) > 0 && (!deadline || new Date(deadline) > now);
  };

  let hostedRsvpsResult;
  if (hostedEventIds.length) {
    const [pendingResult, paidResult] = await Promise.all([
      supabase
        .from("rsvps")
        .select("id, event_id, user_id, payment_status, created_at, plus_ones, profiles(display_name, email, avatar_url), events(title, price_cad)")
        .in("event_id", hostedEventIds)
        .in("payment_status", ["pending", "cancel_requested"])
        .order("created_at", { ascending: true }),
      supabase
        .from("rsvps")
        .select("id, event_id, user_id, payment_status, paid_at, plus_ones, profiles(display_name, email, avatar_url), events(title, price_cad)")
        .in("event_id", hostedEventIds)
        .eq("payment_status", "paid")
        .order("paid_at", { ascending: false }),
    ]);

    if (paidResult.error?.message.includes("paid_at")) {
      const paidWithoutDate = await supabase
        .from("rsvps")
        .select("id, event_id, user_id, payment_status, plus_ones, profiles(display_name, email, avatar_url), events(title, price_cad)")
        .in("event_id", hostedEventIds)
        .eq("payment_status", "paid")
        .order("created_at", { ascending: true });
      hostedRsvpsResult = { data: [...(pendingResult.data ?? []), ...(paidWithoutDate.data ?? []).map((row) => ({ ...row, paid_at: null }))], error: pendingResult.error ?? paidWithoutDate.error };
    } else {
      hostedRsvpsResult = { data: [...(pendingResult.data ?? []), ...(paidResult.data ?? [])], error: pendingResult.error ?? paidResult.error };
    }
  } else {
    hostedRsvpsResult = { data: null, error: null };
  }

  const hostedRsvps = (hostedRsvpsResult.data ?? []).map((rsvp) => {
    const profileInfo = Array.isArray(rsvp.profiles) ? rsvp.profiles[0] : rsvp.profiles;
    const eventInfo = Array.isArray(rsvp.events) ? rsvp.events[0] : rsvp.events;
    return {
      rsvp_id: rsvp.id,
      event_id: rsvp.event_id,
      user_id: rsvp.user_id,
      payment_status: rsvp.payment_status,
      paid_at: "paid_at" in rsvp && typeof rsvp.paid_at === "string" ? rsvp.paid_at : null,
      created_at: "created_at" in rsvp && typeof rsvp.created_at === "string" ? rsvp.created_at : null,
      event_title: eventInfo?.title ?? "",
      display_name: profileInfo?.display_name ?? "",
      email: profileInfo?.email ?? "",
      price_cad: eventInfo?.price_cad ?? 0,
      plus_ones: (rsvp as { plus_ones?: number | null }).plus_ones ?? 0,
    };
  });

  if (hostedRsvpsResult.error) {
    console.error("[NATEA hosted payment RSVPs query]", { auth_uid: user.id, event_ids: hostedEventIds, error: hostedRsvpsResult.error.message });
  } else {
    console.info("[NATEA hosted payment RSVPs]", {
      auth_uid: user.id,
      event_ids: hostedEventIds,
      pending: hostedRsvps.filter((rsvp) => rsvp.payment_status === "pending" && rsvp.user_id !== user.id),
    });
  }

  if (hostedEventsResult.error) {
    console.error("[NATEA hosted events query]", { auth_uid: user.id, error: hostedEventsResult.error.message });
  } else {
    console.info("[NATEA hosted events]", {
      auth_uid: user.id,
      count: hostedEvents?.length ?? 0,
      events: (hostedEvents ?? []).map((event) => ({ id: event.id, title: event.title, status: event.status })),
    });
  }
  // Who sees the tabs? People who host (creator or accepted co-host), and admins. Everyone else just sees the events they are going to.
  const isHost = hostedEvents.length > 0 || isAdmin;
  const createdEvents = hostedEvents.filter((event) => event.organizer_id === user.id);
  const showPaymentsTab = createdEvents.some((event) => event.price_cad > 0);
  const showTabs = isHost;
  const goingList = (rsvps ?? []).filter((rsvp) => rsvp.payment_status !== "refunded");
  // Upcoming events first (soonest on top), then past events (most recent on top) under a "Past events" heading.
  const isPastRsvp = (rsvp: { events: unknown }) => eventStart(rsvp) <= now.getTime();
  const goingOrdered = [...goingList.filter((rsvp) => !isPastRsvp(rsvp)), ...goingList.filter(isPastRsvp).reverse()];
  const firstPastIndex = goingOrdered.findIndex(isPastRsvp);

  // Photos: after an event I attended ends, I can upload up to 10 photos here (for 30 days).
  const photoWindows = new Map<string, ReturnType<typeof photoUploadWindow>>();
  for (const rsvp of goingList) {
    if (!ATTENDING_STATUSES.includes(rsvp.payment_status)) continue;
    const info = (Array.isArray(rsvp.events) ? rsvp.events[0] : rsvp.events) as { starts_at?: string; ends_at?: string | null } | null;
    if (!info?.starts_at) continue;
    const uploadWindow = photoUploadWindow({ starts_at: info.starts_at, ends_at: info.ends_at ?? null }, now);
    if (!uploadWindow.notYet) photoWindows.set(rsvp.event_id, uploadWindow);
  }
  const myPhotos = photoWindows.size
    ? await loadPhotos(admin, { eventIds: [...photoWindows.keys()], userId: user.id, statuses: ["pending", "approved", "hidden"] })
    : [];
  const photoDate = dateFormatter("date", locale);
  const renderPhotos = (eventId: string) => {
    const uploadWindow = photoWindows.get(eventId);
    if (!uploadWindow) return null;
    const mine = myPhotos.filter((photo) => photo.eventId === eventId);
    if (!uploadWindow.open && mine.length === 0) return null;
    return (
      <div className="mt-4">
        <PhotoUploader
          eventId={eventId}
          myPhotos={mine.map((photo) => ({ id: photo.id, url: photo.url, thumbUrl: photo.thumbUrl, status: photo.status }))}
          limit={PHOTO_LIMIT}
          closesOn={photoDate.format(uploadWindow.closesAt)}
          closed={!uploadWindow.open}
          labels={t.raw("photoUploader") as PhotoUploaderLabels}
        />
      </div>
    );
  };
  const goingToDo = goingList.filter((rsvp) => {
    const info = choiceInfo.get(rsvp.event_id);
    return Boolean(info && ATTENDING_STATUSES.includes(rsvp.payment_status) && !info.closed && info.status !== "done");
  }).length;
  // Things waiting for the organizer: e-Transfers to confirm and refund requests (only for events they created).
  const createdIds = new Set(createdEvents.map((event) => event.id));
  const organizingToReview = hostedRsvps.filter((rsvp) => createdIds.has(rsvp.event_id) && rsvp.user_id !== user.id && ["pending", "cancel_requested"].includes(rsvp.payment_status)).length;
  const tabList: { id: "going" | "organizing" | "payments"; label: string; badge?: { text: string; tone: "plain" | "warn" } }[] = [
    { id: "going", label: t("going"), badge: goingToDo > 0 ? { text: t("tabToDo", { count: goingToDo }), tone: "warn" } : goingList.length > 0 ? { text: String(goingList.length), tone: "plain" } : undefined },
    { id: "organizing", label: t("hosting"), badge: organizingToReview > 0 ? { text: t("tabToReview", { count: organizingToReview }), tone: "warn" } : hostedEvents.length > 0 ? { text: String(hostedEvents.length), tone: "plain" } : undefined },
    ...(showPaymentsTab ? [{ id: "payments" as const, label: t("paidSection.title") }] : []),
  ];
  const requestedTab = tab === "organizing" || tab === "payments" ? tab : "going";
  const initialTab = tabList.some((item) => item.id === requestedTab) ? requestedTab : "going";
  const goingPanel = (
    <div className="grid gap-4">{goingOrdered.length ? goingOrdered.map((rsvp, index) => {
        const eventInfo = Array.isArray(rsvp.events) ? rsvp.events[0] : rsvp.events; const isPaid = eventInfo?.price_cad > 0; const deadline = eventInfo?.payment_deadline ? new Date(eventInfo.payment_deadline) : null; const overdue = Boolean(deadline && deadline <= now && rsvp.payment_status === "unpaid");
        return <Fragment key={rsvp.event_id}>{index === firstPastIndex && <h3 className="display mt-6 text-xl font-extrabold text-muted">{t("pastEvents")}</h3>}<article className={`rounded-2xl border border-line bg-card p-5${isPastRsvp(rsvp) ? " opacity-80" : ""}`}><Link href={`/events/${rsvp.event_id}`} className="block"><h3 className="font-bold text-purple underline-offset-4 hover:underline">{eventInfo?.title}</h3><p className="mt-1 text-sm text-muted">{eventInfo?.starts_at ? formatDate(eventInfo.starts_at, "dateTime", locale) : ""}{eventInfo?.location ? ` · ${eventInfo.location}` : ""}</p>{isPaid && <p className="mt-1 text-sm font-bold text-ink">{formatCad(rsvpAmount(eventInfo.price_cad, (rsvp as { plus_ones?: number | null }).plus_ones))}</p>}</Link><div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted"><span>{overdue ? t("paymentOverdue") : t(rsvp.payment_status)}</span>{rsvp.payment_status !== "cancel_requested" && (<><span>·</span><RsvpButton eventId={rsvp.event_id} isRsvped={true} paymentStatus={rsvp.payment_status as "free" | "unpaid" | "pending" | "paid" | "refunded" | "cancel_requested" | null} priceCents={(eventInfo?.price_cad ?? 0) * 100} initialPlusOnes={(rsvp as { plus_ones?: number | null }).plus_ones ?? 0} initialPlusOneName={(rsvp as { plus_one_name?: string | null }).plus_one_name ?? null} initialEtransferEmail={(profile as { etransfer_email?: string | null })?.etransfer_email ?? null} showStatus={false} inline labels={tEventDetail.raw("rsvp") as never} /></>)}</div>{((rsvp as { plus_ones?: number | null }).plus_ones ?? 0) > 0 && rsvp.payment_status !== "cancel_requested" && (
          <GuestNameEditor
            eventId={rsvp.event_id}
            initialName={(rsvp as { plus_one_name?: string | null }).plus_one_name ?? null}
            labels={{
              guestName: t("guestName"),
              guestNamePlaceholder: t("guestNamePlaceholder"),
              guest: t("guest"),
              editGuest: t("editGuest"),
              addGuest: t("addGuest"),
              saveGuest: t("saveGuest"),
              cancelEdit: t("cancelEdit"),
              error: t("error"),
            }}
          />
        )}{renderChoices(rsvp)}{renderPhotos(rsvp.event_id)}{isPaid && rsvp.payment_status === "unpaid" && <div className="mt-4 rounded-xl border border-line bg-white p-4">
          <p className="text-sm font-bold text-ink">{t("payByEtransferTitle")}</p>
          <p className="mt-2 text-sm leading-6 text-muted">{t("paymentInstructions", { amount: formatCad(rsvpAmount(eventInfo.price_cad, (rsvp as { plus_ones?: number | null }).plus_ones)), email: eventInfo.etransfer_email || t("paymentEmailMissing") })}</p>
          {deadline && <p className="mt-2 text-xs font-bold text-muted">{t("paymentDeadline", { date: formatDate(deadline, "dateTime", locale) })}</p>}
          {overdue && <p className="mt-2 text-sm font-bold text-red-700">{t("paymentOverdue")}</p>}
          <div className="mt-3"><PaymentButton eventId={rsvp.event_id} rsvpId={rsvp.id} action="mark-sent" label={t("markSent")} working={t("working")} error={t("paymentError")} success={t("paymentSentConfirmation")} confirmation={t("paymentConfirmation")} /></div>
        </div>}

          {isPaid && rsvp.payment_status === "pending" && <p role="status" className="mt-4 rounded-xl bg-green-50 p-4 text-sm font-bold text-green-800">{t("paymentSentConfirmation")}</p>}</article></Fragment>;
      }) : <p className="rounded-2xl border border-dashed border-line bg-card p-8 text-muted">{t("noRsvps")}</p>}</div>
  );
  const organizingPanel = (
    <div className="grid gap-4">{hostedEvents?.length ? hostedEvents.map((event) => { const isCreator = event.organizer_id === user.id; const pending = (hostedRsvps ?? []).filter((rsvp) => rsvp.event_id === event.id && rsvp.payment_status === "pending" && rsvp.user_id !== user.id).map((rsvp) => ({ rsvpId: rsvp.rsvp_id, displayName: rsvp.display_name || rsvp.email, email: rsvp.email, amount: rsvpAmount(rsvp.price_cad, rsvp.plus_ones), dateSent: rsvp.created_at })); const cancelRequests = (hostedRsvps ?? []).filter((rsvp) => rsvp.event_id === event.id && rsvp.payment_status === "cancel_requested" && rsvp.user_id !== user.id).map((rsvp) => ({ rsvpId: rsvp.rsvp_id, displayName: rsvp.display_name || rsvp.email, email: rsvp.email, amount: rsvpAmount(rsvp.price_cad, rsvp.plus_ones), dateSent: rsvp.created_at })); const confirmedTotal = (hostedRsvps ?? []).filter((rsvp) => rsvp.event_id === event.id && rsvp.payment_status === "paid" && rsvp.user_id !== user.id).reduce((sum, rsvp) => sum + rsvpAmount(rsvp.price_cad, rsvp.plus_ones), 0); return <article key={event.id} className="rounded-2xl border border-line bg-card p-5"><div className="flex flex-wrap items-center justify-between gap-4"><div><h3 className="font-bold">{event.title}</h3><p className="mt-1 text-sm text-muted">{formatDate(event.starts_at, "dateTime", locale)} · {event.location_type === "online" ? t("online") : event.location}</p><span className="mt-2 inline-flex rounded-full bg-chip px-3 py-1 text-xs font-bold">{t(`status.${event.status}` as "status.draft")}</span></div></div><div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4"><Link href={`/events/${event.id}/edit`} className="inline-flex items-center gap-2 rounded-full bg-purple px-5 py-2.5 text-sm font-bold !text-white hover:bg-purple-d"><span aria-hidden="true">✎</span>{t("editEvent")}</Link>{eventsWithForm.has(event.id) ? <Link href={`/events/${event.id}/choices/results`} className="inline-flex items-center gap-2 rounded-full border-2 border-teal bg-white px-5 py-2 text-sm font-bold text-teal-d hover:bg-teal hover:!text-white"><span aria-hidden="true">☰</span>{t("choicesResults")}</Link> : <Link href={`/events/${event.id}/choices/setup`} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-5 py-2 text-sm font-bold text-ink hover:border-purple hover:text-purple"><span aria-hidden="true">+</span>{t("choicesSetup")}</Link>}</div><p className="mt-2 text-xs text-muted">{eventsWithForm.has(event.id) ? t("actionsHintWithForm") : t("actionsHintNoForm")}</p>{canRemind(event.id) && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-bold text-amber-900">{t("remindUnpaid.title", { count: unpaidCount(event.id) })}</p><p className="mt-1 text-xs text-amber-900">{t("remindUnpaid.hint")}</p><div className="mt-3"><RemindUnpaidButton eventId={event.id} count={unpaidCount(event.id)} lastSent={reminderInfo.get(event.id)?.payment_reminder_sent_at ? formatDate(reminderInfo.get(event.id)!.payment_reminder_sent_at!, "dateTime", locale) : null} labels={t.raw("remindUnpaid.labels") as RemindUnpaidLabels} /></div></div>}{unpaidCount(event.id) > 0 && <UnpaidList eventId={event.id} people={unpaidPeople(event.id, event.price_cad)} overdue={deadlinePassed(event.id)} labels={t.raw("unpaidList") as UnpaidListLabels} />}{isCreator && event.price_cad > 0 && <PaymentConfirmationList locale={locale} eventId={event.id} pendingPayments={pending} confirmedTotal={confirmedTotal} labels={t.raw("organizerPayments") as never} />}{isCreator && cancelRequests.length > 0 && (<div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-bold">{t("organizerPayments.cancelRequested")}</p>{cancelRequests.map((request) => (<div key={request.rsvpId} className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-sm">{request.displayName} — {formatCad(request.amount)}</p><PaymentButton eventId={event.id} rsvpId={request.rsvpId} action="refund" label={t("refundPayment")} working={t("working")} error={t("paymentError")} success={t("paymentUpdated")} /></div>))}</div>)}</article>; }) : <p className="rounded-2xl border border-dashed border-line bg-card p-8 text-muted">{t("noHosted")}</p>}</div>
  );
  const paymentsPanel = (
    <div className="grid gap-4">{(hostedEvents ?? []).filter((event) => event.organizer_id === user.id).length ? (hostedEvents ?? []).filter((event) => event.organizer_id === user.id).map((event) => { const paid = (hostedRsvps ?? []).filter((rsvp) => rsvp.event_id === event.id && rsvp.payment_status === "paid" && rsvp.user_id !== user.id); const confirmedTotal = paid.reduce((sum, rsvp) => sum + rsvpAmount(rsvp.price_cad, rsvp.plus_ones), 0); return <article key={event.id} className="rounded-2xl border border-line bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><h3 className="font-bold">{event.title}</h3><p className="text-sm font-bold text-green-700">{t("paidSection.confirmed", { amount: formatCad(confirmedTotal) })}</p></div><div className="mt-4 grid gap-3">{paid.length ? paid.map((rsvp) => { const paidDate = rsvp.paid_at ? formatDate(rsvp.paid_at, "dateTime", locale) : "—"; return <div key={rsvp.rsvp_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card p-4"><div><p className="font-bold">{rsvp.display_name || rsvp.email}</p><div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted"><span>{rsvp.email}</span>{rsvp.email && <CopyButton value={rsvp.email} label={t("paidSection.copy")} copiedLabel={t("paidSection.copied")} />}</div><p className="mt-1 text-sm font-bold text-ink">{formatCad(rsvpAmount(rsvp.price_cad, rsvp.plus_ones))}</p><p className="mt-1 text-xs font-bold text-green-700">{t("paidSection.paidOn", { date: paidDate })}</p></div><PaymentButton eventId={event.id} rsvpId={rsvp.rsvp_id} action="refund" label={t("refundPayment")} working={t("working")} error={t("paymentError")} success={t("paymentUpdated")} /></div>; }) : <p className="text-sm text-muted">{t("paidSection.empty")}</p>}</div></article>; }) : <p className="rounded-2xl border border-dashed border-line bg-card p-8 text-muted">{t("paidSection.empty")}</p>}</div>
  );
  return (
    <main className="min-h-screen bg-bg2 py-10"><div className="container">
      <div className="flex flex-wrap items-end justify-between gap-5"><div>
        <h1 className="display mt-10 text-4xl font-extrabold">{t("title")}</h1><p className="mt-2 text-muted">{t("greeting", { name: profile?.display_name || user.email || "" })}</p></div><div className="flex gap-3">{isAdmin && <Link href={adminHref} title={adminTodoText || undefined} className="inline-flex items-center gap-2 rounded-full border border-purple px-5 py-3 font-bold text-purple">{tCommon("admin")}{adminTodoTotal > 0 && <><span aria-hidden="true" className="grid h-6 min-w-6 place-items-center rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">{adminTodoTotal}</span><span className="sr-only">{adminTodoText}</span></>}</Link>}<Link href="/profile" className="rounded-full border border-purple px-5 py-3 font-bold text-purple">{t("profile")}</Link><Link href="/events/new" className="rounded-full bg-purple px-5 py-3 font-bold !text-white">{t("host")}</Link></div>
      </div>
      {showTabs ? (
        <MyEventsTabs tabs={tabList} initialTab={initialTab} going={goingPanel} organizing={organizingPanel} payments={paymentsPanel} />
      ) : (
        <section className="mt-12"><h2 className="display text-2xl font-extrabold">{t("going")}</h2><div className="mt-4">{goingPanel}</div></section>
      )}

    </div></main>);
}