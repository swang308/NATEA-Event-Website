-- Fix: "infinite recursion detected in policy for relation event_cohosts".
-- The rule "Co-hosts see each other" looked inside event_cohosts to decide who can read event_cohosts,
-- so Postgres kept checking the same rule again and again.
-- A small helper function does that check without going through the rules (like public.is_admin()).

create or replace function public.is_event_cohost(target_event_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.event_cohosts
    where event_id = target_event_id
      and user_id = (select auth.uid())
      and status = 'accepted'
  );
$$;

revoke all on function public.is_event_cohost(uuid) from public;
grant execute on function public.is_event_cohost(uuid) to authenticated;

drop policy if exists "Co-hosts see each other" on public.event_cohosts;
create policy "Co-hosts see each other"
  on public.event_cohosts for select to authenticated
  using (public.is_event_cohost(event_id));

-- The invite rules read the person's email from auth.users, which logged-in users are not allowed to read.
-- Use the email from their login token instead.
drop policy if exists "Invited user reads own invite" on public.event_cohosts;
create policy "Invited user reads own invite"
  on public.event_cohosts for select to authenticated
  using (user_id = (select auth.uid()) or invited_email = (select auth.jwt() ->> 'email'));

drop policy if exists "Invited user accepts own invite" on public.event_cohosts;
create policy "Invited user accepts own invite"
  on public.event_cohosts for update to authenticated
  using (user_id = (select auth.uid()) or invited_email = (select auth.jwt() ->> 'email'))
  with check (status = 'accepted');
