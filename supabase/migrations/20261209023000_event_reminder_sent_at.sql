-- The daily event reminder job marks each RSVP once it has been reminded.
-- This column was missing from the earlier migration files; add it if it does not exist yet.
alter table public.rsvps add column if not exists event_reminder_sent_at timestamptz;
