import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { apiError } from "@/lib/apiErrors";

type Props = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return apiError("notSignedIn", 401);
  const { data, error } = await supabase.from("events").update({ status: "cancelled" }).eq("id", id).eq("organizer_id", user.id).eq("status", "published").select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (!data) return apiError("eventNotFound", 404);
  return NextResponse.json({ ok: true });
}
