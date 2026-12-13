import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getEventChoices } from "@/lib/choices";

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
  } | null;
  if (!body || typeof body.answers !== "object" || body.answers === null) return fail("Missing answers.");

  const admin = getAdminClient();
  const { data: event } = await admin.from("events").select("id, status, choices_cutoff_at").eq("id", eventId).maybeSingle();
  if (!event || event.status !== "published") return fail("Event not found", 404);

  const { data: rsvp } = await admin.from("rsvps").select("id, payment_status, plus_ones").eq("event_id", eventId).eq("user_id", user.id).maybeSingle();
  if (!rsvp || !["paid", "free"].includes(rsvp.payment_status)) return fail("This form is only for people who have paid or have a free spot.", 403);

  if (event.choices_cutoff_at && new Date(event.choices_cutoff_at) <= new Date()) return fail("The deadline for changing picks has passed.", 403);

  const categories = await getEventChoices(admin, eventId);
  if (categories.length === 0) return fail("This event has no choices form.");

  // Check every pick: it must be a real option of that category, and "pick one" means one.
  const persons: Person[] = rsvp.plus_ones > 0 ? ["attendee", "guest"] : ["attendee"];
  const wanted: { person: Person; categoryId: string; optionId: string }[] = [];
  for (const person of persons) {
    const personAnswers = body.answers[person] ?? {};
    for (const category of categories) {
      const raw = personAnswers[category.id];
      const ids = [...new Set(Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : [])];
      if (ids.length === 0) return fail("Please answer every question.");
      if (!category.allowMultiple && ids.length > 1) return fail(`"${category.name}" allows only one pick.`);
      const validIds = new Set(category.options.map((option) => option.id));
      if (ids.some((optionId) => !validIds.has(optionId))) return fail("The form changed. Please reload the page.");
      for (const optionId of ids) wanted.push({ person, categoryId: category.id, optionId });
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

  // Notes (for example allergies). An empty note removes the old one.
  for (const person of ["attendee", "guest"] as Person[]) {
    const raw = persons.includes(person) ? body.notes?.[person] : "";
    const note = typeof raw === "string" ? raw.trim() : "";
    if (note.length > 500) return fail("A note can be up to 500 characters.");
    if (note) {
      const { error } = await admin.from("event_choice_notes").upsert({ rsvp_id: rsvp.id, person, note, updated_at: new Date().toISOString() }, { onConflict: "rsvp_id,person" });
      if (error) return fail(error.message);
    } else {
      await admin.from("event_choice_notes").delete().eq("rsvp_id", rsvp.id).eq("person", person);
    }
  }

  return NextResponse.json({ ok: true });
}
