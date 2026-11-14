-- Run on the linked project only after deploying expiry-reminders and creating
-- Vault secrets named kitchen_iq_project_url and kitchen_iq_reminder_job_secret.
-- The latter must equal the function's REMINDER_JOB_SECRET environment value.
-- Enable pg_cron, pg_net and Supabase Vault in the Dashboard first.
select cron.schedule(
  'kitchen-iq-expiry-reminders',
  '*/15 * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'kitchen_iq_project_url') || '/functions/v1/expiry-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'kitchen_iq_reminder_job_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);
