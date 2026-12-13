-- Event choices: a flexible form for paid or free attendees.
-- The organizer makes categories (for example Food, Drink, T-shirt size), each with a list of options.
-- Each category is either "pick one" or "pick one or more" (allow_multiple). Their guest (plus-one) can pick too.
-- All changes are made through the server (API routes), so these tables only get read policies.

alter table public.events add column if not exists choices_cutoff_at timestamptz;
alter table public.events add column if not exists choices_form_sent_at timestamptz;

create table if not exists public.event_choice_categories (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  allow_multiple boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.event_choice_options (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.event_choice_categories (id) on delete cascade,
  label text not null check (char_length(trim(label)) between 1 and 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  -- Lets the answers table prove that an option really belongs to its category.
  unique (id, category_id)
);

create table if not exists public.event_choice_answers (
  id uuid primary key default gen_random_uuid(),
  rsvp_id uuid not null references public.rsvps (id) on delete cascade,
  person text not null check (person in ('attendee', 'guest')),
  category_id uuid not null references public.event_choice_categories (id) on delete cascade,
  option_id uuid not null,
  updated_at timestamptz not null default now(),
  -- One row per option picked. For a "pick one" category the server keeps it to a single row.
  unique (rsvp_id, person, option_id),
  foreign key (option_id, category_id)
    references public.event_choice_options (id, category_id) on delete cascade
);

create table if not exists public.event_choice_notes (
  id uuid primary key default gen_random_uuid(),
  rsvp_id uuid not null references public.rsvps (id) on delete cascade,
  person text not null check (person in ('attendee', 'guest')),
  note text not null check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  unique (rsvp_id, person)
);

-- Safe if you already ran an earlier version of this file: add the new column and swap the old rule.
alter table public.event_choice_categories add column if not exists allow_multiple boolean not null default false;
alter table public.event_choice_answers drop constraint if exists event_choice_answers_rsvp_id_person_category_id_key;
create unique index if not exists event_choice_answers_one_per_option on public.event_choice_answers (rsvp_id, person, option_id);

create index if not exists event_choice_categories_event_idx on public.event_choice_categories (event_id);
create index if not exists event_choice_options_category_idx on public.event_choice_options (category_id);
create index if not exists event_choice_answers_rsvp_idx on public.event_choice_answers (rsvp_id);

alter table public.event_choice_categories enable row level security;
alter table public.event_choice_options enable row level security;
alter table public.event_choice_answers enable row level security;
alter table public.event_choice_notes enable row level security;

-- Who can read the categories and options: the organizer, admins, and people with an RSVP to that event.
drop policy if exists "Read event choice categories" on public.event_choice_categories;
create policy "Read event choice categories"
  on public.event_choice_categories for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.events e where e.id = event_choice_categories.event_id and e.organizer_id = (select auth.uid()))
    or exists (select 1 from public.rsvps r where r.event_id = event_choice_categories.event_id and r.user_id = (select auth.uid()))
  );

drop policy if exists "Read event choice options" on public.event_choice_options;
create policy "Read event choice options"
  on public.event_choice_options for select to authenticated
  using (
    exists (
      select 1 from public.event_choice_categories c
      where c.id = event_choice_options.category_id
        and (
          public.is_admin()
          or exists (select 1 from public.events e where e.id = c.event_id and e.organizer_id = (select auth.uid()))
          or exists (select 1 from public.rsvps r where r.event_id = c.event_id and r.user_id = (select auth.uid()))
        )
    )
  );

-- Answers and notes: the person who made the RSVP, the organizer, and admins.
drop policy if exists "Read event choice answers" on public.event_choice_answers;
create policy "Read event choice answers"
  on public.event_choice_answers for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.rsvps r
      where r.id = event_choice_answers.rsvp_id
        and (
          r.user_id = (select auth.uid())
          or exists (select 1 from public.events e where e.id = r.event_id and e.organizer_id = (select auth.uid()))
        )
    )
  );

drop policy if exists "Read event choice notes" on public.event_choice_notes;
create policy "Read event choice notes"
  on public.event_choice_notes for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.rsvps r
      where r.id = event_choice_notes.rsvp_id
        and (
          r.user_id = (select auth.uid())
          or exists (select 1 from public.events e where e.id = r.event_id and e.organizer_id = (select auth.uid()))
        )
    )
  );
