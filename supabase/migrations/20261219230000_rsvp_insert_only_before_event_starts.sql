-- Nobody can create an RSVP once the event has started (this also covers calls that skip the website).
drop policy if exists "Members can create their RSVPs" on public.rsvps;
create policy "Members can create their RSVPs"
  on public.rsvps for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.events
      where events.id = rsvps.event_id and events.starts_at > now()
    )
  );
