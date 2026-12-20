import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attendedEvent, countMyPhotos, PHOTO_LIMIT, photoUploadWindow } from "@/lib/photos";
import { PHOTO_BUCKET, PHOTO_MAX_BYTES } from "@/lib/rules";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = { params: Promise<{ id: string }> };

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

// POST — an attendee asks to upload one photo. We check the rules, reserve a spot for it,
// and give back a one-time upload link. The browser then sends the file straight to storage.
export async function POST(request: Request, { params }: Props) {
  const { id: eventId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Please log in to upload photos.", 401);

  const body = (await request.json().catch(() => null)) as { contentType?: unknown; size?: unknown } | null;
  const contentType = typeof body?.contentType === "string" ? body.contentType : "";
  const size = typeof body?.size === "number" ? body.size : 0;
  if (!TYPES[contentType]) return fail("Please choose a JPG, PNG or WebP photo.");
  if (size <= 0 || size > PHOTO_MAX_BYTES) return fail("This photo is too big. Please choose a smaller one.");

  const admin = createAdminClient();
  const { data: event } = await admin.from("events").select("id, status, starts_at, ends_at").eq("id", eventId).maybeSingle();
  if (!event || event.status !== "published") return fail("Event not found", 404);

  const uploadWindow = photoUploadWindow(event);
  if (uploadWindow.notYet) return fail("You can upload photos after the event ends.");
  if (!uploadWindow.open) return fail("Photo uploads for this event are closed.");
  if (!(await attendedEvent(admin, eventId, user.id))) return fail("Only people who attended this event can upload photos.", 403);
  if ((await countMyPhotos(admin, eventId, user.id)) >= PHOTO_LIMIT) return fail(`You can upload up to ${PHOTO_LIMIT} photos for this event.`);

  const fileId = crypto.randomUUID();
  const path = `${eventId}/${user.id}/${fileId}.${TYPES[contentType]}`;
  const thumbPath = `${eventId}/${user.id}/${fileId}_thumb.jpg`;
  const [{ data: upload, error: uploadError }, { data: thumbUpload }] = await Promise.all([
    admin.storage.from(PHOTO_BUCKET).createSignedUploadUrl(path),
    admin.storage.from(PHOTO_BUCKET).createSignedUploadUrl(thumbPath),
  ]);
  if (uploadError || !upload) return fail(uploadError?.message ?? "Could not start the upload.", 500);

  const { data: photo, error } = await admin
    .from("event_photos")
    .insert({ event_id: eventId, user_id: user.id, storage_path: path, thumb_path: thumbUpload ? thumbPath : null, status: "uploading" })
    .select("id")
    .single();
  if (error || !photo) return fail(error?.message ?? "Could not start the upload.", 500);

  return NextResponse.json({ photoId: photo.id, path, token: upload.token, thumbPath: thumbUpload ? thumbPath : null, thumbToken: thumbUpload?.token ?? null });
}
