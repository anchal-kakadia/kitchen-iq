-- Account membership stays separate from the people for whom a household cooks.
-- Member preferences are a bounded JSON document: read and written atomically
-- with the survey. Each member carries their own allergen and diet constraints.
create table public.household_preferences (
  household_id uuid primary key references public.households(id) on delete cascade,
  profile jsonb not null,
  onboarding_completed boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint profile_object check (jsonb_typeof(profile) = 'object'),
  constraint members_array check (
    jsonb_typeof(profile->'members') = 'array'
    and jsonb_array_length(profile->'members') between 1 and 20
  )
);

create function public.validate_household_profile()
returns trigger language plpgsql set search_path = public as $$
declare member jsonb;
begin
  if not (new.profile ?& array['members', 'cuisines', 'dietaryPatterns', 'prepTime', 'cheatDays', 'budgetWeekly', 'goals', 'customCuisine', 'bodyGoals']) then
    raise exception 'Incomplete household preferences';
  end if;
  if jsonb_typeof(new.profile->'cuisines') <> 'array'
     or jsonb_typeof(new.profile->'dietaryPatterns') <> 'array'
     or jsonb_typeof(new.profile->'cheatDays') <> 'array'
     or jsonb_typeof(new.profile->'goals') <> 'array'
     or jsonb_typeof(new.profile->'prepTime') <> 'object' then
    raise exception 'Invalid household preferences';
  end if;
  if not ((new.profile->'prepTime'->>'minimumMinutes')::integer between 15 and 180)
     or not ((new.profile->'prepTime'->>'maximumMinutes')::integer between 15 and 180)
     or (new.profile->'prepTime'->>'minimumMinutes')::integer > (new.profile->'prepTime'->>'maximumMinutes')::integer then
    raise exception 'Invalid preparation time';
  end if;
  if new.profile->>'budgetWeekly' is not null and not ((new.profile->>'budgetWeekly')::numeric between 0 and 100000) then
    raise exception 'Invalid budget';
  end if;
  for member in select value from jsonb_array_elements(new.profile->'members') loop
    if not (member ?& array['name', 'ageGroup', 'allergens', 'dietaryPatterns', 'notes'])
       or coalesce(char_length(trim(member->>'name')), 0) not between 1 and 80
       or member->>'ageGroup' not in ('Child', 'Teen', 'Adult', 'Older adult')
       or jsonb_typeof(member->'allergens') <> 'array'
       or jsonb_typeof(member->'dietaryPatterns') <> 'array'
       or char_length(member->>'notes') > 500 then
      raise exception 'Invalid household member';
    end if;
  end loop;
  new.updated_at = now();
  return new;
end;
$$;
create trigger validate_household_profile before insert or update on public.household_preferences
for each row execute function public.validate_household_profile();

alter table public.household_preferences enable row level security;
grant select, insert, update on public.household_preferences to authenticated;
create policy "Members can read preferences" on public.household_preferences for select to authenticated
using (public.is_household_member(household_id));
create policy "Members can create preferences" on public.household_preferences for insert to authenticated
with check (public.is_household_member(household_id));
create policy "Members can update preferences" on public.household_preferences for update to authenticated
using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));

alter table public.pantry_items add constraint pantry_quantity_positive check (quantity is null or quantity > 0);
create function public.protect_pantry_identity()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.household_id <> old.household_id or new.added_by <> old.added_by or new.id <> old.id then
    raise exception 'Pantry ownership and attribution cannot be changed';
  end if;
  return new;
end;
$$;
create trigger protect_pantry_identity before update on public.pantry_items
for each row execute function public.protect_pantry_identity();
