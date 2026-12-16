-- Event photo gallery.
-- After an event ends, attendees (paid or free) can upload up to 10 photos each, for 30 days.
-- Admins choose which photos are shown in the public gallery.
-- Photos are stored in a private storage bucket; the website shows them with short-lived links.
-- All changes are made through the server (API routes), so the table only gets a read policy.

create table if not exists public.event_photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null unique,
  -- uploading: the file is on its way · pending: waiting for an admin · approved: in the gallery · hidden: not shown
  status text not null default 'uploading' check (status in ('uploading', 'pending', 'approved', 'hidden')),
  consent boolean not null default false,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);

create index if not exists event_photos_event_idx on public.event_photos (event_id, status);
create index if not exists event_photos_user_idx on public.event_photos (user_id);

alter table public.event_photos enable row level security;

-- Anyone can read approved photos; people can read their own; admins can read all.
drop policy if exists "Read event photos" on public.event_photos;
create policy "Read event photos"
  on public.event_photos for select to anon, authenticated
  using (
    status = 'approved'
    or user_id = (select auth.uid())
    or public.is_admin()
  );

-- The private bucket for the photo files (only the server can read or write them).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-photos', 'event-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
