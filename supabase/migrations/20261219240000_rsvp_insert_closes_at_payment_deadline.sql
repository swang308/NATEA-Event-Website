-- New RSVPs close when the event starts, and (for paid events) when the payment deadline passes.
drop policy if exists "Members can create their RSVPs" on public.rsvps;
create policy "Members can create their RSVPs"
  on public.rsvps for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.events
      where events.id = rsvps.event_id
        and events.starts_at > now()
        and (events.price_cad = 0 or events.payment_deadline is null or events.payment_deadline > now())
    )
  );
