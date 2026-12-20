-- One-time setup for the monthly-reports cron job. Not a migration: run by hand
-- (`supabase db query --linked -f supabase/monthly-reports-cron.sql`) once the
-- monthly-reports edge function is deployed.
--
-- Reuses the vault secret `reminder_cron_secret` (see payment-reminders-cron.sql), which must
-- match the REMINDER_CRON_SECRET function secret.
--
-- 06:10 UTC on the 1st: the previous month is complete in Cairo time by then. The function
-- reports on the month before "today" and skips users who already have that month's report,
-- so a retry is harmless. It runs twice: with the AI summary each report takes a few seconds,
-- the function stops before its time limit and says `partial`, and the second run picks up
-- whoever was left.
select cron.schedule(
  'monthly-reports',
  '10,40 6 1 * *',
  $$
  select net.http_post(
    url := 'https://qoaxxghhytqvuentfiuk.supabase.co/functions/v1/monthly-reports',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Reminder-Secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
