import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { sendRsvpRemovedEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { TIME_ZONE } from "@/lib/rules";

type Props = { params: Promise<{ id: string }> };

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// POST — the organizer (creator, accepted co-host, or admin) removes someone who RSVP'd but has not paid.
// Only "Payment to send" RSVPs can be removed here. People who clicked "I've sent it" must be confirmed or refunded instead.
export async function POST(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const body = (await request.json().catch(() => null)) as { rsvpId?: unknown } | null;
  if (!body || typeof body.rsvpId !== "string") return fail("Missing RSVP.");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Not signed in", 401);

  const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, eventId, user.id));
  if (!allowed) return fail("Only the organizer or a co-host can remove people.", 403);

  const { data: event } = await admin.from("events").select("id, title, starts_at, organizer_id, price_cad").eq("id", eventId).maybeSingle();
  if (!event) return fail("Event not found", 404);

  const { data: rsvp } = await admin.from("rsvps").select("id, user_id, payment_status").eq("id", body.rsvpId).eq("event_id", eventId).maybeSingle();
  if (!rsvp) return fail("This RSVP was not found. Please reload the page.", 404);
  if (rsvp.user_id === event.organizer_id) return fail("The organizer can't be removed.");
  if (rsvp.payment_status !== "unpaid") return fail("Only people who haven't paid can be removed. Reload the page — they may have just paid.");

  const { error } = await admin.from("rsvps").delete().eq("id", rsvp.id);
  if (error) return fail(error.message);

  // Let the person know (if the email fails, the removal still stands).
  try {
    const { data: person } = await admin.from("profiles").select("email, display_name, preferred_language").eq("id", rsvp.user_id).maybeSingle();
    if (person?.email) {
      await sendRsvpRemovedEmail({
        toEmail: person.email,
        toName: person.display_name || "there",
        eventTitle: event.title,
        eventDate: new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, dateStyle: "full", timeStyle: "short" }).format(new Date(event.starts_at)),
        eventUrl: siteLink(`/events/${event.id}`, person.preferred_language),
      });
    }
  } catch (emailError) {
    console.error("RSVP removed email failed:", emailError);
  }

  // The freed seats go to people on the waitlist (a guest frees a second seat, so try a few times).
  let promoted = 0;
  try {
    const { promoteNextWaitlisted } = await import("@/lib/waitlist");
    for (let i = 0; i < 5; i += 1) {
      const next = await promoteNextWaitlisted(eventId);
      if (!next) break;
      promoted += 1;
    }
  } catch (waitlistError) {
    console.error("Waitlist promotion after removal failed:", waitlistError);
  }

  return NextResponse.json({ ok: true, promoted });
}
