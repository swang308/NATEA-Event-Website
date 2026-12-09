-- The newsletter is not live yet and nothing in the app writes to this table.
-- Remove the rule that let anyone on the internet add email addresses to it,
-- so strangers cannot get event announcements sent to other people's addresses.
-- When a newsletter is built, add subscribers from a server route instead.
drop policy if exists "Anyone can subscribe to newsletter" on public.newsletter_subscribers;
