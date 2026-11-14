-- Shared across API instances. One lookup uses at most two provider requests.
create table public.store_lookup_budget (
  day date primary key,
  lookups integer not null default 0,
  last_started timestamptz not null default '-infinity'
);
alter table public.store_lookup_budget enable row level security;
create function public.claim_store_lookup()
returns boolean language plpgsql security definer set search_path=public as $$
declare today date := (now() at time zone 'UTC')::date; quota public.store_lookup_budget;
begin
  insert into public.store_lookup_budget(day) values(today) on conflict do nothing;
  select * into quota from public.store_lookup_budget where day=today for update;
  if quota.lookups>=1200 or quota.last_started>clock_timestamp()-interval '1 second' then return false; end if;
  update public.store_lookup_budget set lookups=lookups+1,last_started=clock_timestamp() where day=today;
  delete from public.store_lookup_budget where day<today-7;
  return true;
end;
$$;
revoke all on function public.claim_store_lookup() from public,anon,authenticated;
grant execute on function public.claim_store_lookup() to service_role;
