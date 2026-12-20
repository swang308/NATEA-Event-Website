import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Props = { params: Promise<{ photoId: string }> };

// POST — an admin makes this photo the cover of its event's album in the gallery.
export async function POST(_request: Request, { params }: Props) {
  const { photoId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "Only admins can choose album covers." }, { status: 403 });

  const { data: photo } = await admin.from("event_photos").select("id, event_id, status").eq("id", photoId).maybeSingle();
  if (!photo) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  if (photo.status !== "approved") return NextResponse.json({ error: "Show the photo in the gallery first, then make it the cover." }, { status: 400 });

  const { error } = await admin.from("events").update({ gallery_cover_photo_id: photo.id }).eq("id", photo.event_id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
