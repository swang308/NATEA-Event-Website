-- Gallery, part 2 (iPhone Photos style).
-- 1. Each photo also gets a small preview copy, so a grid with many photos loads fast.
-- 2. Each event can have a chosen album cover photo (if none is chosen, the first photo is used).

alter table public.event_photos add column if not exists thumb_path text;

alter table public.events
  add column if not exists gallery_cover_photo_id uuid references public.event_photos (id) on delete set null;
