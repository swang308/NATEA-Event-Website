import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendPhotoInviteEmail } from "@/lib/brevo";
import { eventEndTime, photoUploadWindow, PHOTO_LIMIT } from "@/lib/photos";
import { siteLink } from "@/lib/site";
import { TIME_ZONE, PHOTO_EMAIL_MAX_AGE_MS, PHOTO_UPLOAD_WINDOW_MS, ATTENDING_STATUSES } from "@/lib/rules";

// Runs once a day. After an event ends, emails everyone who attended (paid or free spot) a link to upload photos.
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

  // Events that started recently and have not had this email yet. The exact end time is checked below.
  const earliestStart = new Date(now.getTime() - PHOTO_EMAIL_MAX_AGE_MS - PHOTO_UPLOAD_WINDOW_MS).toISOString();
  const { data: events, error: eventError } = await supabase
    .from("events")
    .select("id, title, starts_at, ends_at")
    .eq("status", "published")
    .is("photo_email_sent_at", null)
    .lte("starts_at", now.toISOString())
    .gt("starts_at", earliestStart);
  if (eventError) return NextResponse.json({ error: eventError.message }, { status: 500 });

  let sent = 0;
  for (const event of events ?? []) {
    const endedAt = eventEndTime(event);
    // Only events that have ended, and ended recently.
    if (endedAt > now || now.getTime() - endedAt.getTime() > PHOTO_EMAIL_MAX_AGE_MS) continue;

    // Mark the event first, so a second run can never send the same emails again.
    const { data: claimed } = await supabase.from("events").update({ photo_email_sent_at: now.toISOString() }).eq("id", event.id).is("photo_email_sent_at", null).select("id");
    if (!claimed?.length) continue;

    const closesOn = new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeZone: TIME_ZONE }).format(photoUploadWindow(event, now).closesAt);
    const { data: rsvps, error: rsvpError } = await supabase.from("rsvps").select("user_id").eq("event_id", event.id).in("payment_status", ATTENDING_STATUSES);
    if (rsvpError) return NextResponse.json({ error: rsvpError.message }, { status: 500 });
    for (const rsvp of rsvps ?? []) {
      const { data: profile } = await supabase.from("profiles").select("email, display_name, preferred_language").eq("id", rsvp.user_id).maybeSingle();
      if (!profile?.email) continue;
      await sendPhotoInviteEmail({
        toEmail: profile.email,
        toName: profile.display_name || "there",
        eventTitle: event.title,
        closesOn,
        photoLimit: PHOTO_LIMIT,
        myEventsUrl: siteLink("/my-events", profile.preferred_language),
      });
      sent += 1;
    }
  }
  return NextResponse.json({ sent });
}
