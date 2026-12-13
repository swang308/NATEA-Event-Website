-- Event choices, part 2: details under an option.
-- Example: the option "Black Tea Milk Tea" gets the details "Sugar" (正常糖, 70%糖, ...) and "Ice" (正常冰, 少冰).
-- A detail can be required or optional. The attendee picks one value for each detail, shown as a dropdown.
-- All changes are made through the server (API routes), so these tables only get read policies.

create table if not exists public.event_choice_details (
  id uuid primary key default gen_random_uuid(),
  option_id uuid not null references public.event_choice_options (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 50),
  required boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.event_choice_detail_values (
  id uuid primary key default gen_random_uuid(),
  detail_id uuid not null references public.event_choice_details (id) on delete cascade,
  label text not null check (char_length(trim(label)) between 1 and 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  -- Lets the answers table prove that a value really belongs to its detail.
  unique (id, detail_id)
);

-- What a person chose for a detail, linked to their pick of the option.
create table if not exists public.event_choice_answer_details (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.event_choice_answers (id) on delete cascade,
  detail_id uuid not null,
  value_id uuid not null,
  unique (answer_id, detail_id),
  foreign key (value_id, detail_id)
    references public.event_choice_detail_values (id, detail_id) on delete cascade
);

create index if not exists event_choice_details_option_idx on public.event_choice_details (option_id);
create index if not exists event_choice_detail_values_detail_idx on public.event_choice_detail_values (detail_id);
create index if not exists event_choice_answer_details_answer_idx on public.event_choice_answer_details (answer_id);

alter table public.event_choice_details enable row level security;
alter table public.event_choice_detail_values enable row level security;
alter table public.event_choice_answer_details enable row level security;

-- Who can read the details and their values: the organizer, admins, and people with an RSVP to that event.
drop policy if exists "Read event choice details" on public.event_choice_details;
create policy "Read event choice details"
  on public.event_choice_details for select to authenticated
  using (
    exists (
      select 1
      from public.event_choice_options o
      join public.event_choice_categories c on c.id = o.category_id
      where o.id = event_choice_details.option_id
        and (
          public.is_admin()
          or exists (select 1 from public.events e where e.id = c.event_id and e.organizer_id = (select auth.uid()))
          or exists (select 1 from public.rsvps r where r.event_id = c.event_id and r.user_id = (select auth.uid()))
        )
    )
  );

drop policy if exists "Read event choice detail values" on public.event_choice_detail_values;
create policy "Read event choice detail values"
  on public.event_choice_detail_values for select to authenticated
  using (
    exists (
      select 1
      from public.event_choice_details d
      join public.event_choice_options o on o.id = d.option_id
      join public.event_choice_categories c on c.id = o.category_id
      where d.id = event_choice_detail_values.detail_id
        and (
          public.is_admin()
          or exists (select 1 from public.events e where e.id = c.event_id and e.organizer_id = (select auth.uid()))
          or exists (select 1 from public.rsvps r where r.event_id = c.event_id and r.user_id = (select auth.uid()))
        )
    )
  );

-- Detail answers: the person who made the RSVP, the organizer, and admins.
drop policy if exists "Read event choice answer details" on public.event_choice_answer_details;
create policy "Read event choice answer details"
  on public.event_choice_answer_details for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.event_choice_answers a
      join public.rsvps r on r.id = a.rsvp_id
      where a.id = event_choice_answer_details.answer_id
        and (
          r.user_id = (select auth.uid())
          or exists (select 1 from public.events e where e.id = r.event_id and e.organizer_id = (select auth.uid()))
        )
    )
  );
