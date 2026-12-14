import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { sendPaymentReminderEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { PAYMENT_REMINDER_WAIT_MS, TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ id: string }> };

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// POST — the organizer (creator, accepted co-host, or admin) emails everyone who RSVP'd but has not paid yet.
// People who clicked "I've sent it" are waiting for the organizer to confirm, so they are not included.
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

  const { data: event } = await admin
    .from("events")
    .select("id, title, status, price_cad, starts_at, payment_deadline, organizer_id, etransfer_email, payment_reminder_sent_at")
    .eq("id", eventId)
    .maybeSingle();
  if (!event || event.status !== "published") return fail("Event not found", 404);
  if (event.price_cad <= 0) return fail("This event is free, so there is nothing to pay.");
  const now = new Date();
  if (new Date(event.starts_at) <= now) return fail("This event has already started.");
  if (event.payment_deadline && new Date(event.payment_deadline) <= now) return fail("The payment deadline has passed.");
  if (event.payment_reminder_sent_at && now.getTime() - new Date(event.payment_reminder_sent_at).getTime() < PAYMENT_REMINDER_WAIT_MS) {
    return fail("A reminder was just sent. Please wait a little before sending again.", 429);
  }

  const { data: rsvps } = await admin
    .from("rsvps")
    .select("id, user_id, plus_ones")
    .eq("event_id", eventId)
    .eq("payment_status", "unpaid")
    .neq("user_id", event.organizer_id);
  if (!rsvps?.length) return NextResponse.json({ ok: true, sent: 0, failed: 0 });

  const { data: people } = await admin.from("profiles").select("id, email, display_name, preferred_language").in("id", rsvps.map((row) => row.user_id));
  const personById = new Map((people ?? []).map((row) => [row.id, row]));
  const deadlineText = event.payment_deadline
    ? new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(event.payment_deadline))
    : "before the event";

  // The event's e-Transfer email, or else the organizer's.
  const { data: organizer } = await admin.from("profiles").select("email, etransfer_email").eq("id", event.organizer_id).maybeSingle();
  const etransferEmail = event.etransfer_email || organizer?.etransfer_email || organizer?.email || null;

  let sent = 0;
  let failed = 0;
  for (const rsvp of rsvps) {
    const person = personById.get(rsvp.user_id);
    if (!person?.email) {
      failed += 1;
      continue;
    }
    try {
      await sendPaymentReminderEmail({
        toEmail: person.email,
        toName: person.display_name || "there",
        eventTitle: event.title,
        amount: `$${event.price_cad * (1 + (rsvp.plus_ones ?? 0))} CAD`,
        deadline: deadlineText,
        eventUrl: siteLink(`/events/${event.id}`, person.preferred_language),
        etransferEmail,
      });
      sent += 1;
    } catch (error) {
      console.error("Payment reminder email failed:", error);
      failed += 1;
    }
  }

  if (sent > 0) await admin.from("events").update({ payment_reminder_sent_at: now.toISOString() }).eq("id", eventId);
  return NextResponse.json({ ok: true, sent, failed });
}
