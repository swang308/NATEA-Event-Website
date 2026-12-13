import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { getChoiceResults } from "@/lib/choiceResults";
import { sendChoicesFormEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { TIME_ZONE, CHOICES_EMAIL_WAIT_MS } from "@/lib/rules";

type Props = { params: Promise<{ id: string }> };

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// POST — the organizer emails the choices form to everyone (paid or free) who has not finished it yet.
// Each person gets one email, even when they bring a guest.
export async function POST(_request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Not signed in", 401);

  const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, eventId, user.id));
  if (!allowed) return fail("Only the organizer or a co-host can send this.", 403);

  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) return fail("Email is not set up on the server.", 500);

  const { data: event } = await admin.from("events").select("id, status, starts_at").eq("id", eventId).maybeSingle();
  if (!event || event.status !== "published") return fail("Event not found", 404);
  if (new Date(event.starts_at) <= new Date()) return fail("This event has already started.");

  const results = await getChoiceResults(admin, eventId);
  if (!results) return fail("Event not found", 404);
  if (results.categories.length === 0) return fail("Add the choices form first (use “Edit the form” on the results page).");
  if (results.cutoffAt && new Date(results.cutoffAt) <= new Date()) return fail("The deadline for picks has passed. Change the cutoff date first.");

  // A safety net against double clicks: at most one send every 10 minutes.
  if (results.formSentAt && Date.now() - new Date(results.formSentAt).getTime() < CHOICES_EMAIL_WAIT_MS) {
    return fail("The form was just emailed a few minutes ago. Please wait a little before sending again.", 429);
  }

  const rsvpIds = [...new Set(results.people.filter((person) => !person.complete).map((person) => person.rsvpId))];
  if (rsvpIds.length === 0) return NextResponse.json({ ok: true, sent: 0, failed: 0 });

  const { data: rsvps } = await admin.from("rsvps").select("id, user_id, plus_ones").in("id", rsvpIds);
  const userIds = [...new Set((rsvps ?? []).map((row) => row.user_id))];
  const { data: profiles } = await admin.from("profiles").select("id, email, display_name, preferred_language").in("id", userIds);
  const profileById = new Map((profiles ?? []).map((row) => [row.id, row]));

  const dateText = new Intl.DateTimeFormat("en-CA", { dateStyle: "full", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(event.starts_at));
  const cutoffText = results.cutoffAt
    ? new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(results.cutoffAt))
    : null;

  let sent = 0;
  let failed = 0;
  for (const rsvp of rsvps ?? []) {
    const person = profileById.get(rsvp.user_id);
    if (!person?.email) {
      failed += 1;
      continue;
    }
    try {
      await sendChoicesFormEmail({
        toEmail: person.email,
        toName: person.display_name || "there",
        eventTitle: results.eventTitle,
        eventDate: dateText,
        choicesUrl: siteLink(`/events/${eventId}/choices`, person.preferred_language),
        cutoffText,
        hasGuest: (rsvp.plus_ones ?? 0) > 0,
        isReminder: Boolean(results.formSentAt),
      });
      sent += 1;
    } catch (error) {
      console.error("Choices form email failed:", error);
      failed += 1;
    }
  }

  if (sent > 0) await admin.from("events").update({ choices_form_sent_at: new Date().toISOString() }).eq("id", eventId);
  return NextResponse.json({ ok: true, sent, failed });
}
