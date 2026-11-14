-- Enable pg_cron first. Run only in the intended deployed Supabase project.
-- Daily cadence means deletion occurs between 30 and 31 days after creation.
select cron.schedule(
  'kitchen-iq-assistant-retention',
  '17 3 * * *',
  $job$select public.purge_assistant_history();$job$
);
