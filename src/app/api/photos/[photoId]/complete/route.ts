import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { PHOTO_BUCKET } from "@/lib/rules";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = { params: Promise<{ photoId: string }> };

// POST — the browser says "the file is uploaded". We check it is really there, then it waits for an admin.
export async function POST(_request: Request, { params }: Props) {
  const { photoId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const admin = createAdminClient();
  const { data: photo } = await admin.from("event_photos").select("id, user_id, storage_path, thumb_path, status").eq("id", photoId).maybeSingle();
  if (!photo || photo.user_id !== user.id) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  if (photo.status !== "uploading") return NextResponse.json({ ok: true });

  const folder = photo.storage_path.split("/").slice(0, -1).join("/");
  const fileName = photo.storage_path.split("/").pop()!;
  const thumbName = photo.thumb_path ? photo.thumb_path.split("/").pop()! : null;
  const { data: files } = await admin.storage.from(PHOTO_BUCKET).list(folder, { limit: 1000 });
  const names = new Set((files ?? []).map((file) => file.name));
  if (!names.has(fileName)) {
    return NextResponse.json({ error: "The upload did not finish. Please try again." }, { status: 400 });
  }

  const { error } = await admin
    .from("event_photos")
    .update({ status: "pending", ...(thumbName && !names.has(thumbName) ? { thumb_path: null } : {}) })
    .eq("id", photoId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
