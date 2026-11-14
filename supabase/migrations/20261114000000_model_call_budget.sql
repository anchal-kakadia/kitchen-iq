-- Daily cap on paid model calls, shared across API instances. Service-only.
create table public.model_call_budget (
  day date not null,
  operation text not null check (operation in ('scan', 'assistant', 'evaluation')),
  calls integer not null default 0 check (calls >= 0),
  primary key (day, operation)
);
alter table public.model_call_budget enable row level security;

-- Returns true and counts the call when today's total across operations is below p_daily_limit.
create function public.claim_model_call(p_operation text, p_daily_limit integer)
returns boolean language plpgsql security definer set search_path=public as $$
declare today date := (now() at time zone 'UTC')::date; used integer;
begin
  if p_daily_limit is null or p_daily_limit < 1 then raise exception 'Daily model call limit must be positive'; end if;
  perform pg_advisory_xact_lock(hashtextextended('model_call_budget', 0));
  select coalesce(sum(calls), 0) into used from public.model_call_budget where day=today;
  if used >= p_daily_limit then return false; end if;
  insert into public.model_call_budget(day, operation, calls) values(today, p_operation, 1)
  on conflict (day, operation) do update set calls=public.model_call_budget.calls+1;
  delete from public.model_call_budget where day<today-30;
  return true;
end;
$$;
revoke all on function public.claim_model_call(text, integer) from public, anon, authenticated;
grant execute on function public.claim_model_call(text, integer) to service_role;
