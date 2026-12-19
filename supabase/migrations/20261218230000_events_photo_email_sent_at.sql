-- When the "share your photos" email was sent for this event (it is sent once, after the event ends).
alter table public.events add column if not exists photo_email_sent_at timestamptz;
