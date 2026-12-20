import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attendedEvent, countMyPhotos, PHOTO_LIMIT, photoUploadWindow } from "@/lib/photos";
import { PHOTO_BUCKET, PHOTO_MAX_BYTES } from "@/lib/rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError, rawError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

// POST — an attendee asks to upload one photo. We check the rules, reserve a spot for it,
// and give back a one-time upload link. The browser then sends the file straight to storage.
export async function POST(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);

  const body = (await request.json().catch(() => null)) as { contentType?: unknown; size?: unknown } | null;
  const contentType = typeof body?.contentType === "string" ? body.contentType : "";
  const size = typeof body?.size === "number" ? body.size : 0;
  if (!TYPES[contentType]) return apiError("photoType");
  if (size <= 0 || size > PHOTO_MAX_BYTES) return apiError("photoTooBig");

  const admin = createAdminClient();
  const { data: event } = await admin.from("events").select("id, status, starts_at, ends_at").eq("id", eventId).maybeSingle();
  if (!event || event.status !== "published") return apiError("eventNotFound", 404);

  const uploadWindow = photoUploadWindow(event);
  if (uploadWindow.notYet) return apiError("photosNotYet");
  if (!uploadWindow.open) return apiError("photosClosed");
  if (!(await attendedEvent(admin, eventId, user.id))) return apiError("photosAttendeesOnly", 403);
  if ((await countMyPhotos(admin, eventId, user.id)) >= PHOTO_LIMIT) return apiError("photoLimit", 400, { max: PHOTO_LIMIT });

  const fileId = crypto.randomUUID();
  const path = `${eventId}/${user.id}/${fileId}.${TYPES[contentType]}`;
  const thumbPath = `${eventId}/${user.id}/${fileId}_thumb.jpg`;
  const [{ data: upload, error: uploadError }, { data: thumbUpload }] = await Promise.all([
    admin.storage.from(PHOTO_BUCKET).createSignedUploadUrl(path),
    admin.storage.from(PHOTO_BUCKET).createSignedUploadUrl(thumbPath),
  ]);
  if (uploadError || !upload) return uploadError ? rawError(uploadError.message, 500) : apiError("uploadStartFailed", 500);

  const { data: photo, error } = await admin
    .from("event_photos")
    .insert({ event_id: eventId, user_id: user.id, storage_path: path, thumb_path: thumbUpload ? thumbPath : null, status: "uploading" })
    .select("id")
    .single();
  if (error || !photo) return error ? rawError(error.message, 500) : apiError("uploadStartFailed", 500);

  return NextResponse.json({ photoId: photo.id, path, token: upload.token, thumbPath: thumbUpload ? thumbPath : null, thumbToken: thumbUpload?.token ?? null });
}
