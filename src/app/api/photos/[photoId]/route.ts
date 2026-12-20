import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { PHOTO_BUCKET } from "@/lib/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError } from "@/lib/apiErrors";

type Props = { params: Promise<{ photoId: string }> };

async function whoIsAsking() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, isAdmin: false, admin: createAdminClient() };
  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  return { user, isAdmin: profile?.role === "admin", admin };
}

// DELETE — the person who uploaded the photo (or an admin) deletes it, file and all.
export async function DELETE(_request: Request, { params }: Props) {
  const { photoId } = await params;
  const { user, isAdmin, admin } = await whoIsAsking();
  if (!user) return apiError("notSignedIn", 401);

  const { data: photo } = await admin.from("event_photos").select("id, user_id, storage_path, thumb_path").eq("id", photoId).maybeSingle();
  if (!photo) return apiError("photoNotFound", 404);
  if (photo.user_id !== user.id && !isAdmin) return apiError("deleteOwnPhotosOnly", 403);

  await admin.storage.from(PHOTO_BUCKET).remove(photo.thumb_path ? [photo.storage_path, photo.thumb_path] : [photo.storage_path]);
  const { error } = await admin.from("event_photos").delete().eq("id", photoId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

// PATCH — an admin shows the photo in the gallery ("approved") or hides it ("hidden").
export async function PATCH(request: Request, { params }: Props) {
  const { photoId } = await params;
  const { user, isAdmin, admin } = await whoIsAsking();
  if (!user) return apiError("notSignedIn", 401);
  if (!isAdmin) return apiError("adminOnly", 403);

  const body = (await request.json().catch(() => null)) as { status?: unknown } | null;
  const status = body?.status === "approved" || body?.status === "hidden" ? body.status : null;
  if (!status) return apiError("badRequest", 400);

  const { data: photo } = await admin.from("event_photos").select("id, status").eq("id", photoId).maybeSingle();
  if (!photo || photo.status === "uploading") return apiError("photoNotFound", 404);

  const { error } = await admin
    .from("event_photos")
    .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: user.id })
    .eq("id", photoId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
