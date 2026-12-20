import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getEventChoices } from "@/lib/choices";
import { CHOICE_NOTE_MAX, ATTENDING_STATUSES } from "@/lib/rules";

type Props = { params: Promise<{ id: string }> };

type Person = "attendee" | "guest";

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createSupabaseClient(url, serviceKey);
}

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// PUT — an attendee (who has paid, or has a free spot) saves their picks, and their guest's picks.
export async function PUT(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Not signed in", 401);

  const body = (await request.json().catch(() => null)) as {
    answers?: Partial<Record<Person, Record<string, unknown>>>;
    notes?: Partial<Record<Person, unknown>>;
    // For each person: option id -> detail id -> chosen value id
    details?: Partial<Record<Person, Record<string, Record<string, unknown>>>>;
  } | null;
  if (!body || typeof body.answers !== "object" || body.answers === null) return fail("Missing answers.");

  const admin = getAdminClient();
  const { data: event } = await admin.from("events").select("id, status, choices_cutoff_at").eq("id", eventId).maybeSingle();
  if (!event || event.status !== "published") return fail("Event not found", 404);

  const { data: rsvp } = await admin.from("rsvps").select("id, payment_status, plus_ones").eq("event_id", eventId).eq("user_id", user.id).maybeSingle();
  if (!rsvp || !ATTENDING_STATUSES.includes(rsvp.payment_status)) return fail("This form is only for people who have paid or have a free spot.", 403);

  if (event.choices_cutoff_at && new Date(event.choices_cutoff_at) <= new Date()) return fail("The deadline for changing picks has passed.", 403);

  const categories = await getEventChoices(admin, eventId);
  if (categories.length === 0) return fail("This event has no choices form.");

  // Check every pick: it must be a real option of that category, and "pick one" means one.
  const persons: Person[] = rsvp.plus_ones > 0 ? ["attendee", "guest"] : ["attendee"];
  const wanted: { person: Person; categoryId: string; optionId: string; detailValues: { detailId: string; valueId: string }[] }[] = [];
  for (const person of persons) {
    const personAnswers = body.answers[person] ?? {};
    for (const category of categories) {
      const raw = personAnswers[category.id];
      const ids = [...new Set(Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : [])];
      if (ids.length === 0) return fail("Please answer every question.");
      if (!category.allowMultiple && ids.length > 1) return fail(`"${category.name}" allows only one pick.`);
      const validIds = new Set(category.options.map((option) => option.id));
      if (ids.some((optionId) => !validIds.has(optionId))) return fail("The form changed. Please reload the page.");
      for (const optionId of ids) {
        // The details (Sugar, Ice...) of this option: each must be a real value, and required ones must be chosen.
        const option = category.options.find((item) => item.id === optionId)!;
        const chosenDetails = body.details?.[person]?.[optionId] ?? {};
        const detailValues: { detailId: string; valueId: string }[] = [];
        for (const detail of option.details) {
          const valueId = chosenDetails[detail.id];
          if (typeof valueId !== "string" || !valueId) {
            if (detail.required) return fail(`Please choose "${detail.name}" for "${option.label}".`);
            continue;
          }
          if (!detail.values.some((value) => value.id === valueId)) return fail("The form changed. Please reload the page.");
          detailValues.push({ detailId: detail.id, valueId });
        }
        wanted.push({ person, categoryId: category.id, optionId, detailValues });
      }
    }
  }

  // Save: add the new picks first, then remove the old ones that are no longer picked.
  const { data: existing } = await admin.from("event_choice_answers").select("id, person, option_id").eq("rsvp_id", rsvp.id);
  const key = (person: string, optionId: string) => `${person}:${optionId}`;
  const existingKeys = new Set((existing ?? []).map((row) => key(row.person, row.option_id)));
  const wantedKeys = new Set(wanted.map((row) => key(row.person, row.optionId)));

  const toAdd = wanted
    .filter((row) => !existingKeys.has(key(row.person, row.optionId)))
    .map((row) => ({ rsvp_id: rsvp.id, person: row.person, category_id: row.categoryId, option_id: row.optionId }));
  if (toAdd.length) {
    const { error } = await admin.from("event_choice_answers").insert(toAdd);
    if (error) return fail(error.message);
  }
  const toRemove = (existing ?? []).filter((row) => !wantedKeys.has(key(row.person, row.option_id))).map((row) => row.id);
  if (toRemove.length) {
    const { error } = await admin.from("event_choice_answers").delete().in("id", toRemove);
    if (error) return fail(error.message);
  }

  // Details: replace what was saved for each picked option with what was just chosen.
  const { data: savedAnswers } = await admin.from("event_choice_answers").select("id, person, option_id").eq("rsvp_id", rsvp.id);
  const answerIdByKey = new Map((savedAnswers ?? []).map((row) => [key(row.person, row.option_id), row.id]));
  const answerIds = wanted.map((row) => answerIdByKey.get(key(row.person, row.optionId))).filter((id): id is string => Boolean(id));
  if (answerIds.length) {
    const { error } = await admin.from("event_choice_answer_details").delete().in("answer_id", answerIds);
    if (error) return fail(error.message);
  }
  const detailRows = wanted.flatMap((row) => {
    const answerId = answerIdByKey.get(key(row.person, row.optionId));
    return answerId ? row.detailValues.map((item) => ({ answer_id: answerId, detail_id: item.detailId, value_id: item.valueId })) : [];
  });
  if (detailRows.length) {
    const { error } = await admin.from("event_choice_answer_details").insert(detailRows);
    if (error) return fail(error.message);
  }

  // Notes (for example allergies). An empty note removes the old one.
  for (const person of ["attendee", "guest"] as Person[]) {
    const raw = persons.includes(person) ? body.notes?.[person] : "";
    const note = typeof raw === "string" ? raw.trim() : "";
    if (note.length > CHOICE_NOTE_MAX) return fail(`A note can be up to ${CHOICE_NOTE_MAX} characters.`);
    if (note) {
      const { error } = await admin.from("event_choice_notes").upsert({ rsvp_id: rsvp.id, person, note, updated_at: new Date().toISOString() }, { onConflict: "rsvp_id,person" });
      if (error) return fail(error.message);
    } else {
      await admin.from("event_choice_notes").delete().eq("rsvp_id", rsvp.id).eq("person", person);
    }
  }

  return NextResponse.json({ ok: true });
}
