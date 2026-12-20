import type { SupabaseClient } from "@supabase/supabase-js";
import { getEventChoices, type ChoiceCategory } from "@/lib/choices";
import { ATTENDING_STATUSES } from "@/lib/rules";

export type ResultPerson = {
  rsvpId: string;
  name: string;
  // For a guest: the name of the person who brought them.
  guestOf: string | null;
  // category id -> readable picks, for example "Black Tea Milk Tea (Sugar: 70%, Ice: less)"
  picks: Record<string, string[]>;
  note: string;
  // Answered every category?
  complete: boolean;
};

export type OptionTotal = {
  id: string;
  label: string;
  count: number;
  details: { name: string; values: { label: string; count: number }[]; none: number }[];
};
export type CategoryTotal = { id: string; name: string; allowMultiple: boolean; options: OptionTotal[] };

export type ChoiceResults = {
  eventTitle: string;
  startsAt: string | null;
  cutoffAt: string | null;
  // When the organizer last emailed the form (null if never)
  formSentAt: string | null;
  categories: ChoiceCategory[];
  totals: CategoryTotal[];
  people: ResultPerson[];
};

// Everything the organizer needs to read the choices: totals per option, and who picked what.
// Only people who paid or have a free spot are included (a guest counts as their own person).
export async function getChoiceResults(admin: SupabaseClient, eventId: string): Promise<ChoiceResults | null> {
  const { data: event } = await admin.from("events").select("id, title, starts_at, choices_cutoff_at, choices_form_sent_at").eq("id", eventId).maybeSingle();
  if (!event) return null;

  const categories = await getEventChoices(admin, eventId);
  const { data: rsvps } = await admin
    .from("rsvps")
    .select("id, user_id, plus_ones, plus_one_name, created_at")
    .eq("event_id", eventId)
    .in("payment_status", ATTENDING_STATUSES)
    .order("created_at", { ascending: true });
  const rsvpList = rsvps ?? [];

  const userIds = [...new Set(rsvpList.map((row) => row.user_id).filter(Boolean))];
  const { data: profiles } = userIds.length
    ? await admin.from("profiles").select("id, display_name, email").in("id", userIds)
    : { data: [] as { id: string; display_name: string | null; email: string | null }[] };
  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

  const rsvpIds = rsvpList.map((row) => row.id);
  const [{ data: answers }, { data: notes }] = rsvpIds.length
    ? await Promise.all([
        admin.from("event_choice_answers").select("id, rsvp_id, person, category_id, option_id").in("rsvp_id", rsvpIds),
        admin.from("event_choice_notes").select("rsvp_id, person, note").in("rsvp_id", rsvpIds),
      ])
    : [{ data: [] as { id: string; rsvp_id: string; person: string; category_id: string; option_id: string }[] }, { data: [] as { rsvp_id: string; person: string; note: string }[] }];
  const answerIds = (answers ?? []).map((row) => row.id);
  const { data: answerDetails } = answerIds.length
    ? await admin.from("event_choice_answer_details").select("answer_id, detail_id, value_id").in("answer_id", answerIds)
    : { data: [] as { answer_id: string; detail_id: string; value_id: string }[] };

  const optionById = new Map(categories.flatMap((category) => category.options.map((option) => [option.id, option] as const)));
  const chosenValueId = (answerId: string, detailId: string) =>
    (answerDetails ?? []).find((row) => row.answer_id === answerId && row.detail_id === detailId)?.value_id;

  // Who is coming: each RSVP is one person, plus a guest when they bring one.
  const people: ResultPerson[] = [];
  const personAnswers = new Map<string, NonNullable<typeof answers>>();
  for (const rsvp of rsvpList) {
    const profile = profileById.get(rsvp.user_id);
    const hostName = profile?.display_name || profile?.email || "Unknown";
    const list: { person: "attendee" | "guest"; name: string; guestOf: string | null }[] = [{ person: "attendee", name: hostName, guestOf: null }];
    if ((rsvp.plus_ones ?? 0) > 0) list.push({ person: "guest", name: rsvp.plus_one_name || "Guest", guestOf: hostName });

    for (const item of list) {
      const mine = (answers ?? []).filter((answer) => answer.rsvp_id === rsvp.id && answer.person === item.person);
      personAnswers.set(`${rsvp.id}:${item.person}`, mine);
      const picks: Record<string, string[]> = {};
      for (const category of categories) {
        const texts: string[] = [];
        for (const answer of mine.filter((row) => row.category_id === category.id)) {
          const option = optionById.get(answer.option_id);
          if (!option) continue;
          const parts: string[] = [];
          for (const detail of option.details) {
            const valueId = chosenValueId(answer.id, detail.id);
            const value = detail.values.find((entry) => entry.id === valueId);
            if (value) parts.push(`${detail.name}: ${value.label}`);
          }
          texts.push(parts.length ? `${option.label} (${parts.join(", ")})` : option.label);
        }
        if (texts.length) picks[category.id] = texts;
      }
      people.push({
        rsvpId: rsvp.id,
        name: item.name,
        guestOf: item.guestOf,
        picks,
        note: (notes ?? []).find((row) => row.rsvp_id === rsvp.id && row.person === item.person)?.note ?? "",
        complete: categories.length > 0 && categories.every((category) => (picks[category.id]?.length ?? 0) > 0),
      });
    }
  }

  // Totals per option, with a breakdown for each detail (for example how many chose each sugar level).
  const allAnswers = [...personAnswers.values()].flat();
  const totals: CategoryTotal[] = categories.map((category) => ({
    id: category.id,
    name: category.name,
    allowMultiple: category.allowMultiple,
    options: category.options.map((option) => {
      const picked = allAnswers.filter((answer) => answer.option_id === option.id);
      return {
        id: option.id,
        label: option.label,
        count: picked.length,
        details: option.details.map((detail) => {
          const values = detail.values.map((value) => ({
            label: value.label,
            count: picked.filter((answer) => chosenValueId(answer.id, detail.id) === value.id).length,
          }));
          return { name: detail.name, values, none: picked.length - values.reduce((sum, value) => sum + value.count, 0) };
        }),
      };
    }),
  }));

  return { eventTitle: event.title, startsAt: event.starts_at, cutoffAt: event.choices_cutoff_at, formSentAt: event.choices_form_sent_at, categories, totals, people };
}
