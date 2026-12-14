-- When an organizer last pressed "Remind unpaid people" for this event.
-- Used to stop the same reminder being sent twice by mistake (a short wait between sends).
alter table public.events add column if not exists payment_reminder_sent_at timestamptz;
