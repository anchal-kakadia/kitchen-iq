create extension if not exists pgcrypto;

create type public.household_role as enum ('owner', 'member');
create type public.pantry_category as enum (
  'vegetables',
  'fruit',
  'dairy',
  'meat_seafood',
  'grains',
  'pantry_staples',
  'frozen',
  'beverages',
  'snacks',
  'other'
);
create type public.expiry_source as enum ('printed_label', 'user_entered', 'ai_inferred', 'default_rule');
create type public.pantry_item_status as enum ('active', 'consumed', 'discarded');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.households (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  name text not null default 'My kitchen' check (char_length(trim(name)) between 1 and 80),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'America/New_York',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.household_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id)
);

create table public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  added_by uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  name text not null check (char_length(trim(name)) between 1 and 160),
  category public.pantry_category not null,
  quantity numeric(10, 2),
  unit text check (unit is null or char_length(trim(unit)) between 1 and 32),
  added_on date not null default current_date,
  expiry_date date,
  expiry_source public.expiry_source,
  status public.pantry_item_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pantry_items_expiry_source_check check (
    (expiry_date is null and expiry_source is null)
    or (expiry_date is not null and expiry_source is not null)
  )
);

create index pantry_items_active_by_household_expiry
  on public.pantry_items (household_id, expiry_date)
  where status = 'active';

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute procedure public.set_updated_at();

create trigger households_set_updated_at
before update on public.households
for each row execute procedure public.set_updated_at();

create trigger pantry_items_set_updated_at
before update on public.pantry_items
for each row execute procedure public.set_updated_at();

create function public.create_household_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_household_id uuid;
begin
  insert into public.profiles (id, display_name)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''));

  insert into public.households (owner_id, name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'household_name', ''), 'My kitchen'))
  returning id into new_household_id;

  insert into public.household_members (household_id, user_id, role)
  values (new_household_id, new.id, 'owner');

  return new;
end;
$$;

create trigger create_household_for_new_user
after insert on auth.users
for each row execute procedure public.create_household_for_new_user();

create function public.is_household_member(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members
    where household_id = target_household_id
      and user_id = auth.uid()
  );
$$;

alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.pantry_items enable row level security;

grant select, update on public.profiles to authenticated;
grant select on public.households to authenticated;
grant select on public.household_members to authenticated;
grant select, insert, update, delete on public.pantry_items to authenticated;

create policy "Users can read their profile"
on public.profiles for select to authenticated
using (id = auth.uid());

create policy "Users can update their profile"
on public.profiles for update to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy "Household members can read their household"
on public.households for select to authenticated
using (public.is_household_member(id));

create policy "Household members can read members"
on public.household_members for select to authenticated
using (public.is_household_member(household_id));

create policy "Household members can read pantry items"
on public.pantry_items for select to authenticated
using (public.is_household_member(household_id));

create policy "Household members can add pantry items"
on public.pantry_items for insert to authenticated
with check (public.is_household_member(household_id) and added_by = auth.uid());

create policy "Household members can update pantry items"
on public.pantry_items for update to authenticated
using (public.is_household_member(household_id))
with check (public.is_household_member(household_id));

create policy "Household members can delete pantry items"
on public.pantry_items for delete to authenticated
using (public.is_household_member(household_id));
