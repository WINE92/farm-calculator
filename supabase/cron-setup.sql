-- Run after deploying dispatch-reminders and adding CRON_SECRET to Supabase Vault
-- with the secret name "farm_cron_secret". Replace only YOUR_PROJECT_REF.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'dispatch-farm-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/dispatch-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'farm_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
