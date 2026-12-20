import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendCohostInviteEmail } from "@/lib/brevo";
import { siteLink } from "@/lib/site";
import { formatDate } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

// POST — creator invites a co-host by email
export async function POST(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);

  const { email } = await request.json() as { email?: string };
  if (!email || !email.includes("@")) {
    return apiError("validEmailRequired", 400);
  }
  const invitedEmail = email.trim().toLowerCase();

  const admin = createAdminClient();
  const { data: event } = await admin.from("events").select("id, title, starts_at, organizer_id").eq("id", eventId).maybeSingle();
  if (!event) return apiError("eventNotFound", 404);
  if (event.organizer_id !== user.id) {
    return apiError("creatorOnly", 403);
  }
  if (invitedEmail === user.email?.toLowerCase()) {
    return apiError("alreadyCreator", 400);
  }

  const { data: profile } = await admin.from("profiles").select("id, email, display_name").eq("email", invitedEmail).maybeSingle();

  const { data: cohost, error } = await admin.from("event_cohosts").insert({
    event_id: eventId,
    user_id: profile?.id ?? null,
    invited_email: invitedEmail,
    invited_by: user.id,
    status: "pending",
  }).select("id, invite_token").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const { data: organizerProfile } = await admin.from("profiles").select("display_name, email").eq("id", user.id).maybeSingle();
  const eventDate = formatDate(event.starts_at, "dateTime");
  const { data: invitedProfile } = profile?.id ? await admin.from("profiles").select("preferred_language").eq("id", profile.id).maybeSingle() : { data: null };
  const acceptUrl = siteLink(`/events/${eventId}/cohosts/accept?token=${cohost.invite_token}`, invitedProfile?.preferred_language);

  try {
    await sendCohostInviteEmail({
      to: invitedEmail,
      eventTitle: event.title,
      eventDate,
      organizerName: organizerProfile?.display_name || organizerProfile?.email || "The organizer",
      acceptUrl,
    });
  } catch (caughtError) {
    console.error("Cohost invite email failed", caughtError);
  }

  return NextResponse.json({ ok: true, cohostId: cohost.id });
}

// DELETE — creator removes a co-host
export async function DELETE(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);

  const { cohostId } = await request.json() as { cohostId?: string };
  if (!cohostId) return apiError("badRequest", 400);

  const admin = createAdminClient();
  const { data: event } = await admin.from("events").select("organizer_id").eq("id", eventId).maybeSingle();
  if (!event || event.organizer_id !== user.id) {
    return apiError("creatorOnly", 403);
  }

  const { error } = await admin.from("event_cohosts").delete().eq("id", cohostId).eq("event_id", eventId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}