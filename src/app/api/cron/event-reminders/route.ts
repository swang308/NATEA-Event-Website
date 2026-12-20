import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendEventReminderEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { TIME_ZONE, REMINDER_WINDOW_MS, ATTENDING_STATUSES } from "@/lib/rules";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "Server email configuration is incomplete." }, { status: 500 });
  const supabase = createClient(url, serviceKey);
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
      const eventDate = new Intl.DateTimeFormat("en-CA", { dateStyle: "full", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(event.starts_at));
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
