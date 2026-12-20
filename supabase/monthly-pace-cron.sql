-- One-time setup for the monthly-pace cron job. Not a migration: run by hand
-- (`supabase db query --linked -f supabase/monthly-pace-cron.sql`) once the monthly-pace edge
-- function is deployed. Reuses the vault secret `reminder_cron_secret`, like the other jobs.
--
-- 07:20 UTC on the 15th. The function records one notice per user per month, so a rerun is harmless.
select cron.schedule(
  'monthly-pace',
  '20 7 15 * *',
  $$
  select net.http_post(
    url := 'https://qoaxxghhytqvuentfiuk.supabase.co/functions/v1/monthly-pace',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Reminder-Secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
