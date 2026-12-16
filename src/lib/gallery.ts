import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPhotos, type PhotoItem } from "@/lib/photos";

export type GalleryAlbum = {
  id: string;
  title: string;
  startsAt: string;
  photos: PhotoItem[];
  cover: PhotoItem | null;
};

// Published events that have approved photos, newest event first, each with its cover
// (the photo an admin chose, or else the first photo).
export async function loadAlbums(admin: SupabaseClient, onlyEventId?: string): Promise<GalleryAlbum[]> {
  const photos = await loadPhotos(admin, { statuses: ["approved"], ...(onlyEventId ? { eventIds: [onlyEventId] } : {}) });
  const eventIds = [...new Set(photos.map((photo) => photo.eventId))];
  if (eventIds.length === 0) return [];
  const { data: events } = await admin
    .from("events")
    .select("id, title, starts_at, gallery_cover_photo_id")
    .in("id", eventIds)
    .eq("status", "published")
    .order("starts_at", { ascending: false });
  return (events ?? []).map((event) => {
    const albumPhotos = photos.filter((photo) => photo.eventId === event.id);
    return {
      id: event.id,
      title: event.title,
      startsAt: event.starts_at,
      photos: albumPhotos,
      cover: albumPhotos.find((photo) => photo.id === event.gallery_cover_photo_id) ?? albumPhotos[0] ?? null,
    };
  });
}
