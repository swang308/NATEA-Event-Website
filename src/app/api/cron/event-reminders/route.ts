import { NextResponse } from "next/server";
import { sendEventReminderEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { REMINDER_WINDOW_MS, ATTENDING_STATUSES } from "@/lib/rules";
import { formatDate } from "@/lib/format";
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
  const { data: events, error: eventError } = await supabase.from("events").select("id, title, starts_at, ends_at, location").eq("status", "published").gt("starts_at", now.toISOString()).lte("starts_at", windowEnd.toISOString());
  if (eventError) return NextResponse.json({ error: eventError.message }, { status: 500 });

  let sent = 0;
  for (const event of events ?? []) {
    const { data: rsvps, error: rsvpError } = await supabase.from("rsvps").select("id, user_id, plus_one_name").eq("event_id", event.id).in("payment_status", ATTENDING_STATUSES).is("event_reminder_sent_at", null);
    if (rsvpError) return NextResponse.json({ error: rsvpError.message }, { status: 500 });
    for (const rsvp of rsvps ?? []) {
      const { data: profile } = await supabase.from("profiles").select("email, display_name, preferred_language").eq("id", rsvp.user_id).maybeSingle();
      if (!profile) continue;
      const eventDate = formatDate(event.starts_at, "fullDateTime");
      await sendEventReminderEmail({
        toEmail: profile.email,
        toName: profile.display_name,
        eventTitle: event.title,
        eventDate,
        eventLocation: event.location,
        eventUrl: siteLink(`/events/${event.id}`, profile.preferred_language),
        guestName: rsvp.plus_one_name ?? null,
      });
      await supabase.from("rsvps").update({ event_reminder_sent_at: now.toISOString() }).eq("id", rsvp.id);
      sent += 1;
    }
  }
  return NextResponse.json({ sent });
}
