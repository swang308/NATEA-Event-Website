import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);

  const { token } = await request.json() as { token?: string };
  if (!token) return apiError("badRequest", 400);

  const admin = createAdminClient();

  const { data: invite } = await admin.from("event_cohosts").select("id, event_id, invited_email, user_id, status").eq("event_id", eventId).eq("invite_token", token).maybeSingle();
  if (!invite) return apiError("inviteNotFound", 404);
  if (invite.status === "accepted") return NextResponse.json({ ok: true, alreadyAccepted: true });

  // Only the invited person can accept (by email or by linked user id)
  const isInvited = invite.user_id === user.id || invite.invited_email.toLowerCase() === user.email?.toLowerCase();
  if (!isInvited) {
    return apiError("inviteWrongEmail", 403);
  }

  const { error } = await admin.from("event_cohosts").update({ status: "accepted", user_id: user.id }).eq("id", invite.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}