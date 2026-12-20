import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_EVENT_LENGTH_MS, PHOTO_BUCKET, PHOTO_LINK_SECONDS, PHOTO_UPLOAD_WINDOW_MS, PHOTOS_PER_PERSON, PHOTO_STUCK_UPLOAD_MS, ATTENDING_STATUSES } from "@/lib/rules";

export type PhotoStatus = "uploading" | "pending" | "approved" | "hidden";
export type PhotoItem = {
  id: string;
  eventId: string;
  userId: string;
  // Full-size photo (for the viewer) and the small preview (for grids; falls back to the full photo).
  url: string | null;
  thumbUrl: string | null;
  status: PhotoStatus;
  byName: string;
  createdAt: string;
};

export function getAdminClient(): SupabaseClient {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

// When an event ends (its end time, or 2 hours after it starts if no end time was set).
export function eventEndTime(event: { starts_at: string; ends_at?: string | null }): Date {
  return event.ends_at ? new Date(event.ends_at) : new Date(new Date(event.starts_at).getTime() + DEFAULT_EVENT_LENGTH_MS);
}

// Uploads are open from the end of the event until 30 days later.
export function photoUploadWindow(event: { starts_at: string; ends_at?: string | null }, now = new Date()) {
  const opensAt = eventEndTime(event);
  const closesAt = new Date(opensAt.getTime() + PHOTO_UPLOAD_WINDOW_MS);
  return { opensAt, closesAt, open: now >= opensAt && now < closesAt, notYet: now < opensAt };
}

// Did this person attend (paid, or had a free spot)?
export async function attendedEvent(admin: SupabaseClient, eventId: string, userId: string): Promise<boolean> {
  const { data } = await admin.from("rsvps").select("id").eq("event_id", eventId).eq("user_id", userId).in("payment_status", ATTENDING_STATUSES).maybeSingle();
  return Boolean(data);
}

// Photos that count toward the per-person limit (an upload that never finished stops counting after PHOTO_STUCK_UPLOAD_MS).
export async function countMyPhotos(admin: SupabaseClient, eventId: string, userId: string): Promise<number> {
  const stuckBefore = new Date(Date.now() - PHOTO_STUCK_UPLOAD_MS).toISOString();
  const { data } = await admin.from("event_photos").select("id, status, created_at").eq("event_id", eventId).eq("user_id", userId);
  return (data ?? []).filter((row) => row.status !== "uploading" || row.created_at > stuckBefore).length;
}

export const PHOTO_LIMIT = PHOTOS_PER_PERSON;

// Loads photos with short-lived links (full size and preview) and the uploader's name.
export async function loadPhotos(
  admin: SupabaseClient,
  filter: { eventIds?: string[]; userId?: string; statuses: PhotoStatus[] },
): Promise<PhotoItem[]> {
  let query = admin
    .from("event_photos")
    .select("id, event_id, user_id, storage_path, thumb_path, status, created_at")
    .in("status", filter.statuses)
    .order("created_at", { ascending: true });
  if (filter.eventIds) {
    if (filter.eventIds.length === 0) return [];
    query = query.in("event_id", filter.eventIds);
  }
  if (filter.userId) query = query.eq("user_id", filter.userId);
  const { data: rows } = await query;
  if (!rows?.length) return [];

  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const paths = rows.flatMap((row) => (row.thumb_path ? [row.storage_path, row.thumb_path] : [row.storage_path]));
  const [{ data: people }, { data: links }] = await Promise.all([
    admin.from("profiles").select("id, display_name").in("id", userIds),
    admin.storage.from(PHOTO_BUCKET).createSignedUrls(paths, PHOTO_LINK_SECONDS),
  ]);
  const nameById = new Map((people ?? []).map((person) => [person.id, person.display_name || "NATEA member"]));
  const urlByPath = new Map((links ?? []).map((link) => [link.path, link.signedUrl]));

  return rows.map((row) => {
    const url = urlByPath.get(row.storage_path) ?? null;
    return {
      id: row.id,
      eventId: row.event_id,
      userId: row.user_id,
      url,
      thumbUrl: (row.thumb_path ? urlByPath.get(row.thumb_path) : null) ?? url,
      status: row.status as PhotoStatus,
      byName: nameById.get(row.user_id) ?? "NATEA member",
      createdAt: row.created_at,
    };
  });
}
