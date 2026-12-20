-- Monthly spending reports for premium users, generated on the 1st by the monthly-reports
-- edge function (see supabase/monthly-reports-cron.sql) and read in the app.
--
-- Owner-readable only; every write is made by the service role, so a user cannot fabricate or
-- alter a report from the browser.

create table public.monthly_reports (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- First day of the reported month.
  month date not null check (extract(day from month) = 1),
  -- The finished report (totals, categories, tips); shape is MonthlyReport in src/lib/monthlyReport.ts.
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, month)
);

alter table public.monthly_reports enable row level security;

create policy "monthly reports are owner-readable" on public.monthly_reports
  for select using (auth.uid() = user_id);

revoke insert, update, delete, truncate, references, trigger on public.monthly_reports from anon, authenticated;
revoke all on public.monthly_reports from anon;
