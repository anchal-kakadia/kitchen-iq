-- Catalog writes are administrative. AI-authored seeds remain drafts until reviewed.
create table public.recipes (
  id text primary key check (id ~ '^[a-z0-9-]{1,80}$'),
  title text not null,
  cuisine text not null,
  prep_minutes integer not null check (prep_minutes between 1 and 480),
  servings integer not null check (servings between 1 and 20),
  cost_band text not null check (cost_band in ('low','medium','high')),
  allergen_tags text[] not null,
  diet_tags text[] not null,
  meal_slots text[] not null check (cardinality(meal_slots)>0 and meal_slots <@ array['breakfast','lunch','dinner']),
  ingredients jsonb not null check (jsonb_typeof(ingredients)='array' and jsonb_array_length(ingredients)>0),
  instructions jsonb not null check (jsonb_typeof(instructions)='array' and jsonb_array_length(instructions)>0),
  source text not null default 'KitchenIQ original, AI-assisted',
  status text not null default 'draft' check (status in ('draft','published','retired')),
  reviewed_by text,
  reviewed_at timestamptz,
  check (status <> 'published' or (nullif(trim(reviewed_by),'') is not null and reviewed_at is not null))
);
alter table public.recipes enable row level security;
grant select on public.recipes to authenticated;
create policy "Read published recipes" on public.recipes for select to authenticated using(status='published');

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  week_start date not null,
  version integer not null default 1,
  entries jsonb not null check (jsonb_typeof(entries)='array' and jsonb_array_length(entries)<=21),
  updated_at timestamptz not null default now(),
  unique(household_id,week_start)
);
create table public.shopping_batches (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  batch_id uuid not null references public.shopping_batches(id),
  name text not null check (char_length(trim(name)) between 1 and 160),
  quantity numeric not null check (quantity>0 and quantity<100000000),
  unit text not null check (char_length(unit) between 1 and 32),
  source text not null default 'recipe' check (source in ('recipe','assistant','manual')),
  checked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.meal_plans enable row level security;
alter table public.shopping_batches enable row level security;
alter table public.shopping_list_items enable row level security;
grant select on public.meal_plans, public.shopping_list_items to authenticated;
grant update(checked), delete on public.shopping_list_items to authenticated;
create policy "Read own plans" on public.meal_plans for select to authenticated using(public.is_household_member(household_id));
create policy "Read own shopping" on public.shopping_list_items for select to authenticated using(public.is_household_member(household_id));
create policy "Check own shopping" on public.shopping_list_items for update to authenticated using(public.is_household_member(household_id)) with check(public.is_household_member(household_id));
create policy "Delete own shopping" on public.shopping_list_items for delete to authenticated using(public.is_household_member(household_id));

create function public.recipe_fits_profile(p_recipe public.recipes, p_profile jsonb, p_slot text)
returns boolean language plpgsql immutable set search_path=public as $$
declare person jsonb; tag text;
begin
  if p_profile is null or p_recipe.status <> 'published' or p_slot is null or not (p_slot=any(p_recipe.meal_slots)) then return false; end if;
  for tag in select jsonb_array_elements_text(p_profile->'dietaryPatterns') loop
    if not(tag=any(p_recipe.diet_tags)) then return false; end if;
  end loop;
  for person in select jsonb_array_elements(p_profile->'members') loop
    -- Free-form restrictions need clarification before automated suggestions.
    if nullif(trim(person->>'notes'),'') is not null then return false; end if;
    for tag in select jsonb_array_elements_text(person->'allergens') loop
      if tag not in ('Milk','Eggs','Fish','Shellfish','Tree nuts','Peanuts','Wheat','Soy','Sesame') or tag=any(p_recipe.allergen_tags) then return false; end if;
    end loop;
    for tag in select jsonb_array_elements_text(person->'dietaryPatterns') loop
      if not(tag=any(p_recipe.diet_tags)) then return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;

create function public.save_meal_plan(p_week date, p_entries jsonb, p_version integer, p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h uuid; profile jsonb; entry jsonb; recipe public.recipes; result public.meal_plans; seen text[] := '{}'; key text;
begin
  if p_confirmed is distinct from true then raise exception 'Explicit confirmation required'; end if;
  select household_id into h from public.household_members where user_id=auth.uid();
  if h is null then raise exception 'insufficient_privilege'; end if;
  -- Serialize first saves as well as updates, while checking the client's revision.
  perform 1 from public.households where id=h for update;
  select * into result from public.meal_plans where household_id=h and week_start=p_week;
  if coalesce(result.version,0) <> p_version then raise exception 'Plan changed; reload before saving'; end if;
  if p_week is null or jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries)>21 then raise exception 'Invalid plan'; end if;
  select hp.profile into profile from public.household_preferences hp where household_id=h and onboarding_completed;
  for entry in select jsonb_array_elements(p_entries) loop
    if not(entry ?& array['date','meal_slot','recipe_id']) or entry->>'date' is null or entry->>'recipe_id' is null or (entry->>'date')::date < p_week or (entry->>'date')::date > p_week+6 then raise exception 'Invalid plan date'; end if;
    key := (entry->>'date') || ':' || (entry->>'meal_slot');
    if key is null or key=any(seen) then raise exception 'Duplicate or invalid meal slot'; end if;
    seen := array_append(seen,key);
    select * into recipe from public.recipes where id=entry->>'recipe_id';
    if recipe.id is null or not public.recipe_fits_profile(recipe,profile,entry->>'meal_slot') then raise exception 'Recipe conflicts with current preferences or is unavailable'; end if;
  end loop;
  insert into public.meal_plans(household_id,week_start,entries) values(h,p_week,p_entries)
  on conflict(household_id,week_start) do update set entries=excluded.entries,version=meal_plans.version+1,updated_at=now() returning * into result;
  return to_jsonb(result);
end;
$$;

create function public.confirm_shopping_batch(p_id uuid, p_items jsonb, p_confirmed boolean, p_source text default 'recipe')
returns integer language plpgsql security definer set search_path=public as $$
declare h uuid; item jsonb; count integer;
begin
  if p_confirmed is distinct from true then raise exception 'Explicit confirmation required'; end if;
  select household_id into h from public.household_members where user_id=auth.uid();
  if h is null then raise exception 'insufficient_privilege'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid shopping items'; end if;
  insert into public.shopping_batches(id,household_id) values(p_id,h) on conflict do nothing;
  if not found then
    if not exists(select 1 from public.shopping_batches where id=p_id and household_id=h) then raise exception 'insufficient_privilege'; end if;
    select count(*) into count from public.shopping_list_items where batch_id=p_id; return count;
  end if;
  for item in select jsonb_array_elements(p_items) loop
    insert into public.shopping_list_items(household_id,batch_id,name,quantity,unit,source)
    values(h,p_id,item->>'name',(item->>'quantity')::numeric,item->>'unit',p_source);
  end loop;
  return jsonb_array_length(p_items);
end;
$$;
revoke all on function public.save_meal_plan(date,jsonb,integer,boolean), public.confirm_shopping_batch(uuid,jsonb,boolean,text) from public,anon;
grant execute on function public.save_meal_plan(date,jsonb,integer,boolean), public.confirm_shopping_batch(uuid,jsonb,boolean,text) to authenticated;
