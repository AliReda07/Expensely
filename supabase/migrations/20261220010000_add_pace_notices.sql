-- One row per user per month once the mid-month "on pace to overspend" push has gone out, so
-- re-running the monthly-pace job can never notify twice. Written only by the service role
-- (the edge function); users have no access to it at all.

create table public.pace_notices (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- First day of the month the notice was about.
  month date not null check (extract(day from month) = 1),
  created_at timestamptz not null default now(),
  primary key (user_id, month)
);

alter table public.pace_notices enable row level security;

revoke all on public.pace_notices from anon, authenticated;
