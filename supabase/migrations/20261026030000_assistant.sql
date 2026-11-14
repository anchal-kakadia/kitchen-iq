create table public.assistant_requests (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  message text not null check(char_length(message) between 1 and 2000),
  context jsonb not null default '{}'::jsonb,
  status text not null default 'processing' check(status in ('processing','complete','failed')),
  response jsonb,
  created_at timestamptz not null default now()
);
create table public.assistant_proposals (
  id uuid primary key,
  request_id uuid unique not null references public.assistant_requests(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  kind text not null check(kind in ('pantry_status','shopping_add','recipe_replace')),
  payload jsonb not null,
  expires_at timestamptz not null default now()+interval '15 minutes',
  confirmed_at timestamptz
);
alter table public.assistant_requests enable row level security;
alter table public.assistant_proposals enable row level security;
grant select on public.assistant_requests,public.assistant_proposals to authenticated;
create policy "Read own assistant messages" on public.assistant_requests for select to authenticated using(user_id=auth.uid() and public.is_household_member(household_id));
create policy "Read own assistant proposals" on public.assistant_proposals for select to authenticated using(public.is_household_member(household_id));

create function public.start_assistant_request(p_id uuid,p_message text,p_context jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h uuid; result public.assistant_requests;
begin
  select household_id into h from public.household_members where user_id=auth.uid();
  if h is null then raise exception 'insufficient_privilege'; end if;
  perform 1 from public.households where id=h for update;
  select * into result from public.assistant_requests where id=p_id;
  if found then
    if result.household_id<>h or result.user_id<>auth.uid() then raise exception 'insufficient_privilege'; end if;
    if result.message<>p_message or result.context is distinct from p_context then raise exception 'Request identity mismatch'; end if;
    if result.status='complete' then return to_jsonb(result); end if;
    raise exception 'Request already processed; use a new request';
  end if;
  if (select count(*) from public.assistant_requests where household_id=h and created_at>now()-interval '1 hour')>=30 then raise exception 'Assistant hourly limit reached'; end if;
  insert into public.assistant_requests(id,household_id,user_id,message,context) values(p_id,h,auth.uid(),p_message,p_context) returning * into result;
  return to_jsonb(result);
end;
$$;
create function public.complete_assistant_request(p_id uuid,p_response jsonb,p_proposal jsonb default null)
returns void language plpgsql security definer set search_path=public as $$
declare row public.assistant_requests;
begin
  select * into row from public.assistant_requests where id=p_id for update;
  if row.id is null or row.status<>'processing' then raise exception 'Request unavailable'; end if;
  if p_proposal is not null then
    insert into public.assistant_proposals(id,request_id,household_id,kind,payload)
    values((p_proposal->>'id')::uuid,row.id,row.household_id,p_proposal->>'kind',p_proposal->'payload');
  end if;
  update public.assistant_requests set status='complete',response=p_response where id=p_id;
end;
$$;
create function public.fail_assistant_request(p_id uuid)
returns void language sql security definer set search_path=public as $$
  update public.assistant_requests set status='failed' where id=p_id and status='processing';
$$;
create function public.confirm_assistant_proposal(p_id uuid,p_confirmed boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare h uuid; proposal public.assistant_proposals; item public.pantry_items; plan public.meal_plans; entries jsonb;
begin
  if p_confirmed is distinct from true then raise exception 'Explicit confirmation required'; end if;
  select household_id into h from public.household_members where user_id=auth.uid();
  if h is null then raise exception 'insufficient_privilege'; end if;
  perform 1 from public.households where id=h for update;
  select * into proposal from public.assistant_proposals where id=p_id for update;
  if proposal.id is null or not public.is_household_member(proposal.household_id) then raise exception 'insufficient_privilege'; end if;
  if proposal.confirmed_at is not null then return true; end if;
  if proposal.expires_at<=now() then raise exception 'Proposal expired; ask again'; end if;
  if proposal.kind='pantry_status' then
    select * into item from public.pantry_items where id=(proposal.payload->>'item_id')::uuid and household_id=proposal.household_id for update;
    if item.id is null or to_jsonb(item) is distinct from proposal.payload->'before' then raise exception 'Pantry item changed; ask again'; end if;
    if proposal.payload->>'status' is distinct from 'consumed' then raise exception 'Unsupported pantry change'; end if;
    update public.pantry_items set status='consumed' where id=item.id;
  elsif proposal.kind='shopping_add' then
    perform public.confirm_shopping_batch(proposal.id,proposal.payload->'items',true,'assistant');
  elsif proposal.kind='recipe_replace' then
    select * into plan from public.meal_plans where id=(proposal.payload->>'plan_id')::uuid and household_id=proposal.household_id for update;
    if plan.id is null or plan.version<>(proposal.payload->>'version')::integer then raise exception 'Meal plan changed; ask again'; end if;
    entries:=proposal.payload->'entries';
    perform public.save_meal_plan(plan.week_start,entries,plan.version,true);
  end if;
  update public.assistant_proposals set confirmed_at=now() where id=p_id;
  return true;
end;
$$;
revoke all on function public.start_assistant_request(uuid,text,jsonb), public.complete_assistant_request(uuid,jsonb,jsonb), public.fail_assistant_request(uuid), public.confirm_assistant_proposal(uuid,boolean) from public,anon,authenticated;
grant execute on function public.start_assistant_request(uuid,text,jsonb), public.confirm_assistant_proposal(uuid,boolean) to authenticated;
grant execute on function public.complete_assistant_request(uuid,jsonb,jsonb), public.fail_assistant_request(uuid) to service_role;
