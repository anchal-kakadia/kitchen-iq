create table public.grocery_scans (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references public.profiles(id),
  task_id uuid not null,
  attempt_number integer not null check (attempt_number between 1 and 3),
  status text not null default 'pending' check (status in ('pending','processing','failed','ready','confirmed')),
  image_path text not null unique,
  result jsonb,
  schema_version text not null default '1',
  model_version text,
  analysis_attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  confirmed_items jsonb,
  created_at timestamptz not null default now(),
  unique (task_id, attempt_number)
);
create index grocery_scans_household_created on public.grocery_scans(household_id, created_at desc);
create table public.scan_candidates (
  scan_id uuid not null references public.grocery_scans(id) on delete cascade,
  candidate_index integer not null,
  household_id uuid not null references public.households(id) on delete cascade,
  candidate jsonb not null,
  primary key(scan_id, candidate_index)
);
alter table public.pantry_items add column scan_id uuid references public.grocery_scans(id);
alter table public.pantry_items add column expiry_assumption text;
alter table public.pantry_items add constraint pantry_expiry_assumption_length
  check (expiry_assumption is null or char_length(expiry_assumption) between 1 and 300);

alter table public.grocery_scans enable row level security;
alter table public.scan_candidates enable row level security;
grant select on public.grocery_scans, public.scan_candidates to authenticated;
create policy "Members read scans" on public.grocery_scans for select to authenticated using (public.is_household_member(household_id));
create policy "Members read candidates" on public.scan_candidates for select to authenticated using (public.is_household_member(household_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('grocery-images', 'grocery-images', false, 6291456, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "Members upload grocery images" on storage.objects for insert to authenticated
with check (bucket_id = 'grocery-images'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
  and public.is_household_member(((storage.foldername(name))[1])::uuid));
create policy "Members read grocery images" on storage.objects for select to authenticated
using (bucket_id = 'grocery-images' and public.is_household_member(((storage.foldername(name))[1])::uuid));
create policy "Members delete grocery images" on storage.objects for delete to authenticated
using (bucket_id = 'grocery-images' and public.is_household_member(((storage.foldername(name))[1])::uuid));

create function public.start_grocery_scan(p_id uuid, p_household_id uuid, p_task_id uuid, p_attempt integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare existing public.grocery_scans;
begin
  if auth.uid() is null or not public.is_household_member(p_household_id) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_household_id::text, 0));
  select * into existing from public.grocery_scans where id = p_id;
  if found then
    if existing.household_id <> p_household_id or existing.task_id <> p_task_id or existing.attempt_number <> p_attempt then
      raise insufficient_privilege;
    end if;
    return to_jsonb(existing);
  end if;
  if p_attempt not between 1 and 3 then raise exception 'Attempt limit exceeded'; end if;
  if p_attempt > 1 and not exists (
    select 1 from public.grocery_scans where task_id = p_task_id and household_id = p_household_id
    and attempt_number = p_attempt - 1 and status in ('ready','failed')
  ) then raise exception 'Previous attempt required'; end if;
  if (select count(*) from public.grocery_scans where household_id = p_household_id and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Hourly scan limit exceeded';
  end if;
  if not exists(select 1 from storage.objects where bucket_id = 'grocery-images' and name = p_household_id::text || '/' || p_id::text || '.jpg') then
    raise exception 'Upload required';
  end if;
  insert into public.grocery_scans(id, household_id, created_by, task_id, attempt_number, image_path)
  values (p_id, p_household_id, auth.uid(), p_task_id, p_attempt, p_household_id::text || '/' || p_id::text || '.jpg') returning * into existing;
  return to_jsonb(existing);
end;
$$;

create function public.claim_grocery_scan(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare lease uuid;
begin
  update public.grocery_scans set status = 'processing', lease_id = gen_random_uuid(),
    lease_until = now() + interval '3 minutes', analysis_attempts = analysis_attempts + 1
  where id = p_id and analysis_attempts < 3
    and (status in ('pending','failed') or (status = 'processing' and lease_until < now()))
  returning lease_id into lease;
  return lease;
end;
$$;

create function public.complete_grocery_scan(p_id uuid, p_lease uuid, p_result jsonb, p_model text)
returns void language plpgsql security definer set search_path = public as $$
declare household uuid;
begin
  if jsonb_typeof(p_result->'items') is distinct from 'array' or jsonb_array_length(p_result->'items') > 50 then
    raise exception 'Invalid analysis';
  end if;
  update public.grocery_scans set status = 'ready', result = p_result, model_version = p_model, lease_until = null
  where id = p_id and status = 'processing' and lease_id = p_lease returning household_id into household;
  if not found then raise exception 'Analysis lease expired'; end if;
  insert into public.scan_candidates(scan_id, candidate_index, household_id, candidate)
  select p_id, (ordinality - 1)::integer, household, value from jsonb_array_elements(p_result->'items') with ordinality;
end;
$$;

create function public.fail_grocery_scan(p_id uuid, p_lease uuid)
returns void language sql security definer set search_path = public as $$
  update public.grocery_scans set status = 'failed', lease_until = null
  where id = p_id and status = 'processing' and lease_id = p_lease;
$$;

create function public.confirm_grocery_scan(p_id uuid, p_items jsonb, p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare scan public.grocery_scans; item jsonb; inserted public.pantry_items; saved jsonb := '[]'::jsonb;
begin
  select * into scan from public.grocery_scans where id = p_id for update;
  if not found or auth.uid() is null or not public.is_household_member(scan.household_id) then raise insufficient_privilege; end if;
  if p_confirmed is distinct from true then raise exception 'Explicit confirmation required'; end if;
  if scan.status = 'confirmed' then return scan.confirmed_items; end if;
  if scan.status <> 'ready' then raise exception 'Scan is not ready'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Choose 1 to 50 items'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if item->>'expiry_source' = 'ai_inferred' and coalesce(char_length(trim(item->>'expiry_assumption')), 0) = 0 then
      raise exception 'Estimated dates require a storage assumption';
    end if;
    insert into public.pantry_items(household_id, added_by, name, category, quantity, unit, expiry_date, expiry_source, expiry_assumption, scan_id)
    values(scan.household_id, auth.uid(), trim(item->>'name'), (item->>'category')::public.pantry_category,
      (item->>'quantity')::numeric, nullif(trim(item->>'unit'), ''), (item->>'expiry_date')::date,
      (item->>'expiry_source')::public.expiry_source, nullif(trim(item->>'expiry_assumption'), ''), p_id)
    returning * into inserted;
    saved := saved || jsonb_build_array(to_jsonb(inserted));
  end loop;
  update public.grocery_scans set status = 'confirmed', confirmed_items = saved where id = p_id;
  return saved;
end;
$$;

revoke all on function public.start_grocery_scan(uuid,uuid,uuid,integer) from public, anon;
revoke all on function public.confirm_grocery_scan(uuid,jsonb,boolean) from public, anon;
grant execute on function public.start_grocery_scan(uuid,uuid,uuid,integer), public.confirm_grocery_scan(uuid,jsonb,boolean) to authenticated;
revoke all on function public.claim_grocery_scan(uuid), public.complete_grocery_scan(uuid,uuid,jsonb,text), public.fail_grocery_scan(uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_grocery_scan(uuid), public.complete_grocery_scan(uuid,uuid,jsonb,text), public.fail_grocery_scan(uuid,uuid) to service_role;
