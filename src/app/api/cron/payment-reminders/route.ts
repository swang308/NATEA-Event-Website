import { NextResponse } from "next/server";
import { sendPaymentReminderEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { REMINDER_WINDOW_MS, rsvpAmount } from "@/lib/rules";
import { formatDate, formatCad } from "@/lib/format";
import { getAdminClientOrNull } from "@/lib/supabase/admin";
import { isCronRequest } from "@/lib/cron";

export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = getAdminClientOrNull();
  if (!supabase) return NextResponse.json({ error: "Server database configuration is incomplete." }, { status: 500 });
  const now = new Date();
  const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_MS);
  const { data: events, error: eventError } = await supabase.from("events").select("id, title, price_cad, etransfer_email, payment_deadline, organizer_id").eq("status", "published").gt("payment_deadline", now.toISOString()).lte("payment_deadline", windowEnd.toISOString());
  if (eventError) return NextResponse.json({ error: eventError.message }, { status: 500 });

  let sent = 0;
  for (const event of events ?? []) {
    // The event's e-Transfer email, or else the organizer's.
    const { data: organizer } = await supabase.from("profiles").select("email, etransfer_email").eq("id", event.organizer_id).maybeSingle();
    const etransferEmail = event.etransfer_email || organizer?.etransfer_email || organizer?.email || null;
    const { data: rsvps, error: rsvpError } = await supabase.from("rsvps").select("id, user_id, plus_ones, payment_reminder_sent_at").eq("event_id", event.id).eq("payment_status", "unpaid").is("payment_reminder_sent_at", null);
    if (rsvpError) return NextResponse.json({ error: rsvpError.message }, { status: 500 });
    for (const rsvp of rsvps ?? []) {
      const { data: profile } = await supabase.from("profiles").select("email, display_name, preferred_language").eq("id", rsvp.user_id).maybeSingle();
      if (!profile || !event.payment_deadline) continue;
      await sendPaymentReminderEmail({
        toEmail: profile.email,
        toName: profile.display_name,
        eventTitle: event.title,
        // The amount includes their guest, if they bring one.
        amount: formatCad(rsvpAmount(event.price_cad, rsvp.plus_ones)),
        deadline: formatDate(event.payment_deadline, "dateTime"),
        eventUrl: siteLink(`/events/${event.id}`, profile.preferred_language),
        etransferEmail,
      });
      await supabase.from("rsvps").update({ payment_reminder_sent_at: now.toISOString() }).eq("id", rsvp.id);
      sent += 1;
    }
  }
  return NextResponse.json({ sent });
}
