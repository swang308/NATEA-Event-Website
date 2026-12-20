import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendRsvpConfirmationEmail, sendRefundRequestedEmail, sendRsvpCancelledEmail, sendCancelConfirmationEmail, nameForEmail, placeForEmail } from "@/lib/brevo";
import { clearChoicesForRsvp } from "@/lib/choices";
import { siteLink } from "@/lib/site";
import { registrationClosed, rsvpAmount } from "@/lib/rules";
import { formatDate, formatCad } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

async function notifyOrganizerOfCancel(eventId: string, userId: string, userEmail: string | null, wasPaid: boolean, refundEmail: string | null = null) {
  try {
    const adminClient = createAdminClient();
    const { data: event } = await adminClient.from("events").select("title, organizer_id, starts_at").eq("id", eventId).single();
    const { data: attendee } = await adminClient.from("profiles").select("email, display_name").eq("id", userId).maybeSingle();
    const { data: organizer } = await adminClient.from("profiles").select("email, display_name, preferred_language").eq("id", event?.organizer_id).maybeSingle();
    const eventDate = event ? formatDate(event.starts_at, "fullDateTime") : "";
    if (event && organizer?.email) {
      await sendRsvpCancelledEmail({
        toEmail: organizer.email, toName: nameForEmail(organizer.display_name),
        attendeeName: attendee?.display_name ?? "An attendee",
        attendeeEmail: attendee?.email ?? userEmail ?? "",
        eventTitle: event.title, eventDate, wasPaid,
        eventUrl: siteLink(`/events/${eventId}`, organizer.preferred_language),
      });
    }
    const attendeeEmail = attendee?.email ?? userEmail;
    if (event && attendeeEmail) {
      await sendCancelConfirmationEmail({
        toEmail: attendeeEmail, toName: nameForEmail(attendee?.display_name),
        eventTitle: event.title, eventDate, wasPaid, refundEmail,
      });
    }
  } catch (emailError) { console.error("RSVP cancelled email failed:", emailError); }
}

export async function POST(request: Request, { params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return apiError("notSignedIn", 401);

  const body = await request.json().catch(() => ({})) as { plus_ones?: number; plus_one_name?: string | null };
  const plusOnes = body.plus_ones === 1 ? 1 : 0;
  const plusOneName = typeof body.plus_one_name === "string" ? body.plus_one_name.trim() || null : null;

  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("id, title, location, location_type, organizer_id, price_cad, status, starts_at, capacity, payment_deadline")
    .eq("id", id)
    .eq("status", "published")
    .single();
  if (eventError || !event || new Date(event.starts_at) <= new Date()) {
    return apiError("eventNotOpen", 400);
  }
  if (registrationClosed(event)) {
    return apiError("registrationClosed", 400);
  }

  // Count with the admin client (bypasses RLS) so the count sees ALL
  // RSVPs, not just the current user's own rows — otherwise a full
  // event looks empty and overbooks.
  const adminClient = createAdminClient();
  const { data: existingRsvps } = await adminClient
    .from("rsvps")
    .select("plus_ones, payment_status")
    .eq("event_id", id)
    .neq("payment_status", "refunded");
  const currentCount = (existingRsvps ?? []).reduce(
    (sum, row) => sum + 1 + ((row as { plus_ones?: number | null }).plus_ones ?? 0),
    0
  );
  const seatsLeft = event.capacity - currentCount;
  if (1 + plusOnes > seatsLeft) {
    // One seat left but they want to bring a guest: say that, instead of "full".
    if (plusOnes > 0 && seatsLeft === 1) {
      return apiError("noRoomForGuest", 400, undefined, { code: "no_room_for_guest" });
    }
    return apiError("eventFull", 400);
  }

  // If this person had an RSVP before (for example one that was refunded), the same row is reused.
  // Remember it, so their old food/drink picks can be cleared and they start like a new attendee.
  const { data: previousRsvp } = await adminClient.from("rsvps").select("id").eq("event_id", id).eq("user_id", user.id).maybeSingle();

  const { error } = await supabase.from("rsvps").upsert({
    event_id: event.id,
    user_id: user.id,
    payment_status: event.price_cad === 0 ? "free" : "unpaid",
    plus_ones: plusOnes,
    plus_one_name: plusOneName,
    paid_at: null,
  }, { onConflict: "event_id,user_id" });

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (previousRsvp) await clearChoicesForRsvp(adminClient, previousRsvp.id);

  try {
    const { data: attendeeProfile } = await supabase
      .from("profiles")
      .select("email, display_name, preferred_language")
      .eq("id", user.id)
      .maybeSingle();
    const { data: organizerProfile } = await adminClient
      .from("profiles")
      .select("email, etransfer_email")
      .eq("id", event.organizer_id)
      .maybeSingle();

    const attendeeEmail = attendeeProfile?.email ?? user.email ?? null;
    if (attendeeEmail) {
      await sendRsvpConfirmationEmail({
        toEmail: attendeeEmail,
        toName: nameForEmail(attendeeProfile?.display_name),
        eventTitle: event.title,
        eventDate: formatDate(event.starts_at, "fullDateTime"),
        eventLocation: placeForEmail(event.location_type, event.location),
        eventUrl: siteLink(`/events/${event.id}`, attendeeProfile?.preferred_language),
        totalCents: event.price_cad * 100 * (1 + plusOnes),
        guestName: plusOnes > 0 ? plusOneName : null,
        etransferEmail: organizerProfile?.etransfer_email ?? organizerProfile?.email ?? null,
        deadline: event.payment_deadline ? formatDate(event.payment_deadline, "fullDateTime") : null,
      });
    }
  } catch (emailError) {
    console.error("RSVP confirmation email failed:", emailError);
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function PATCH(request: Request, { params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return apiError("notSignedIn", 401);

  const body = await request.json().catch(() => ({})) as { action?: string; plus_one_name?: string | null; etransfer_email?: string };
  if (body.action !== "request-cancel" && body.action !== "update-guest") {
    return apiError("badRequest", 400);
  }

  const { data: rsvp, error: rsvpError } = await supabase
    .from("rsvps")
    .select("payment_status, plus_ones")
    .eq("event_id", id)
    .eq("user_id", user.id)
    .single();
  if (rsvpError || !rsvp) return apiError("rsvpNotFound", 404);

  // Edit guest name — no cancel, no payment change
  if (body.action === "update-guest") {
    if (rsvp.plus_ones !== 1) return apiError("noGuest", 400);
    if (rsvp.payment_status === "refunded") return apiError("rsvpRefunded", 400);
    const guestName = typeof body.plus_one_name === "string" ? body.plus_one_name.trim() || null : null;
    const { error } = await supabase
      .from("rsvps")
      .update({ plus_one_name: guestName })
      .eq("event_id", id)
      .eq("user_id", user.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  // Paid / pending: don't delete — mark as cancel requested, host confirms + refunds
  if (rsvp.payment_status === "paid" || rsvp.payment_status === "pending") {
    const refundEmail = typeof body.etransfer_email === "string" ? body.etransfer_email.trim() : "";
    if (!refundEmail || !refundEmail.includes("@")) return apiError("refundEmailRequired", 400);
    await supabase.from("profiles").update({ etransfer_email: refundEmail }).eq("id", user.id);
    const { error } = await supabase
      .from("rsvps")
      .update({ payment_status: "cancel_requested" })
      .eq("event_id", id)
      .eq("user_id", user.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    try {
      const adminClient = createAdminClient();
      const { data: event } = await adminClient.from("events").select("title, organizer_id, price_cad, starts_at").eq("id", id).single();
      const { data: attendee } = await adminClient.from("profiles").select("email, display_name").eq("id", user.id).maybeSingle();
      const { data: organizer } = await adminClient.from("profiles").select("email, display_name, preferred_language").eq("id", event?.organizer_id).maybeSingle();
      if (event && organizer?.email) {
        await sendRefundRequestedEmail({
          toEmail: organizer.email, toName: nameForEmail(organizer.display_name),
          attendeeName: attendee?.display_name ?? "An attendee", attendeeEmail: attendee?.email ?? user.email ?? "",
          refundEmail, eventTitle: event.title,
          eventDate: formatDate(event.starts_at, "fullDateTime"),
          amount: formatCad(rsvpAmount(event.price_cad, rsvp.plus_ones)),
          reviewUrl: siteLink("/my-events?tab=organizing", organizer.preferred_language),
        });
      }
      // Attendee confirmation only (host already got the refund email above)
      const attendeeEmail = attendee?.email ?? user.email;
      if (event && attendeeEmail) {
        await sendCancelConfirmationEmail({
          toEmail: attendeeEmail, toName: nameForEmail(attendee?.display_name),
          eventTitle: event.title,
          eventDate: formatDate(event.starts_at, "fullDateTime"),
          wasPaid: true, refundEmail,
        });
      }
    } catch (emailError) { console.error("Refund requested email failed:", emailError); }
    return NextResponse.json({ ok: true, requested: true });
  }

  // Free / unpaid: delete immediately
  const { error } = await supabase.from("rsvps").delete().eq("event_id", id).eq("user_id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  try {
    const { promoteNextWaitlisted } = await import("@/lib/waitlist");
    await promoteNextWaitlisted(id);
  } catch (promoteError) {
    console.error("Waitlist promotion failed:", promoteError);
  }
  await notifyOrganizerOfCancel(id, user.id, user.email ?? null, false);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return apiError("notSignedIn", 401);

  const { error } = await supabase.from("rsvps").delete().eq("event_id", id).eq("user_id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  try {
    const { promoteNextWaitlisted } = await import("@/lib/waitlist");
    await promoteNextWaitlisted(id);
  } catch (promoteError) {
    console.error("Waitlist promotion failed:", promoteError);
  }
  await notifyOrganizerOfCancel(id, user.id, user.email ?? null, false);
  return NextResponse.json({ ok: true });
}