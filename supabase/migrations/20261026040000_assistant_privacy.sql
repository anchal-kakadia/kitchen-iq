-- Keep a content-free request envelope for rate limits after user deletion.
alter table public.assistant_requests add column cleared_at timestamptz;
create index assistant_requests_household_time on public.assistant_requests(household_id,created_at);
create index assistant_requests_retention on public.assistant_requests(created_at);

create function public.clear_assistant_history(p_confirmed boolean)
returns void language plpgsql security definer set search_path=public as $$
declare h uuid;
begin
  if p_confirmed is distinct from true then raise exception 'Explicit confirmation required'; end if;
  select household_id into h from public.household_members where user_id=auth.uid();
  if h is null then raise exception 'insufficient_privilege'; end if;
  -- Same lock order as confirmation/start. Complete-request locks a request row
  -- and cannot restore content after this update changes processing to failed.
  perform 1 from public.households where id=h for update;
  update public.assistant_requests set message='[cleared]',context='{}',response=null,status='failed',cleared_at=now()
    where user_id=auth.uid() and household_id=h;
  delete from public.assistant_proposals p using public.assistant_requests r
    where p.request_id=r.id and r.user_id=auth.uid() and r.household_id=h;
end;
$$;

create function public.dismiss_assistant_proposal(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare h uuid;
begin
  select household_id into h from public.household_members where user_id=auth.uid();
  if h is null then raise exception 'insufficient_privilege'; end if;
  perform 1 from public.households where id=h for update;
  -- Keep confirmed proposals for idempotent retries. Expiring a pending proposal
  -- revokes confirmation even from another open screen or cached API response.
  update public.assistant_proposals set expires_at=least(expires_at,now())
    where id=p_id and household_id=h and confirmed_at is null;
end;
$$;

create function public.purge_assistant_history()
returns integer language plpgsql security definer set search_path=public as $$
declare removed integer;
begin
  -- Cascades proposal snapshots. Confirmed pantry/list/plan mutations remain.
  delete from public.assistant_requests where created_at < now()-interval '30 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke all on function public.clear_assistant_history(boolean),public.dismiss_assistant_proposal(uuid),public.purge_assistant_history() from public,anon,authenticated;
grant execute on function public.clear_assistant_history(boolean),public.dismiss_assistant_proposal(uuid) to authenticated;
grant execute on function public.purge_assistant_history() to service_role;
