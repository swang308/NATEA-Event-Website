import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { canEditEvent } from "@/lib/cohosts";
import { sendRsvpRemovedEmail, nameForEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { formatDate } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError, rawError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

// POST — the organizer (creator, accepted co-host, or admin) removes someone who RSVP'd but has not paid.
// Only "Payment to send" RSVPs can be removed here. People who clicked "I've sent it" must be confirmed or refunded instead.
export async function POST(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const body = (await request.json().catch(() => null)) as { rsvpId?: unknown } | null;
  if (!body || typeof body.rsvpId !== "string") return apiError("badRequest");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const allowed = profile?.role === "admin" || (await canEditEvent(admin, eventId, user.id));
  if (!allowed) return apiError("organizerOnly", 403);

  const { data: event } = await admin.from("events").select("id, title, starts_at, organizer_id, price_cad").eq("id", eventId).maybeSingle();
  if (!event) return apiError("eventNotFound", 404);

  const { data: rsvp } = await admin.from("rsvps").select("id, user_id, payment_status").eq("id", body.rsvpId).eq("event_id", eventId).maybeSingle();
  if (!rsvp) return apiError("rsvpNotFound", 404);
  if (rsvp.user_id === event.organizer_id) return apiError("organizerCantBeRemoved");
  if (rsvp.payment_status !== "unpaid") return apiError("onlyUnpaidRemovable");

  const { error } = await admin.from("rsvps").delete().eq("id", rsvp.id);
  if (error) return rawError(error.message);

  // Let the person know (if the email fails, the removal still stands).
  try {
    const { data: person } = await admin.from("profiles").select("email, display_name, preferred_language").eq("id", rsvp.user_id).maybeSingle();
    if (person?.email) {
      await sendRsvpRemovedEmail({
        toEmail: person.email,
        toName: nameForEmail(person.display_name),
        eventTitle: event.title,
        eventDate: formatDate(event.starts_at, "fullDateTime"),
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
