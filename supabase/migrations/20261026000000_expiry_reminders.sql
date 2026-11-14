create table public.reminder_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  enabled boolean not null default false,
  reminder_days integer[] not null default array[3,1],
  timezone text not null default 'America/New_York',
  check (reminder_days <@ array[1,3] and cardinality(reminder_days) between 1 and 2)
);
create table public.push_devices (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  token text unique not null check (token ~ '^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$'),
  updated_at timestamptz not null default now()
);
create table public.notification_events (
  id uuid primary key default gen_random_uuid(),
  pantry_item_id uuid not null references public.pantry_items(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  expiry_date date not null,
  reminder_days integer not null check (reminder_days in (1,3)),
  scheduled_for timestamptz not null default now(),
  delivery_status text not null default 'queued' check (delivery_status in ('queued','claimed','sending','accepted','delivered','failed','unknown','cancelled')),
  token text,
  ticket_id text,
  claimed_at timestamptz,
  attempted_at timestamptz,
  sent_at timestamptz,
  receipt_checked_at timestamptz,
  error_code text,
  unique (pantry_item_id, expiry_date, reminder_days, user_id)
);
create index notification_events_pending on public.notification_events(delivery_status, scheduled_for);
alter table public.reminder_preferences enable row level security;
alter table public.push_devices enable row level security;
alter table public.notification_events enable row level security;
grant select on public.reminder_preferences, public.push_devices, public.notification_events to authenticated;
create policy "Read own reminder preferences" on public.reminder_preferences for select to authenticated using (user_id = auth.uid());
create policy "Read own push device" on public.push_devices for select to authenticated using (user_id = auth.uid());
create policy "Read own reminder history" on public.notification_events for select to authenticated using (user_id = auth.uid());

create function public.save_reminder_preferences(p_enabled boolean, p_days integer[], p_timezone text)
returns void language plpgsql security definer set search_path = public as $$
declare household uuid;
begin
  select household_id into household from public.household_members where user_id = auth.uid();
  if household is null then raise insufficient_privilege; end if;
  if not exists(select 1 from pg_timezone_names where name = p_timezone) then raise exception 'Invalid timezone'; end if;
  insert into public.reminder_preferences(user_id, household_id, enabled, reminder_days, timezone)
  values(auth.uid(), household, p_enabled, p_days, p_timezone)
  on conflict(user_id) do update set enabled = excluded.enabled, reminder_days = excluded.reminder_days, timezone = excluded.timezone;
  if not p_enabled then
    update public.notification_events set delivery_status = 'cancelled' where user_id = auth.uid() and delivery_status = 'queued';
  end if;
end;
$$;
create function public.register_push_device(p_token text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  -- V1 delivers to the most recently enabled device per account. A device switching
  -- accounts must stop receiving the previous account's notifications.
  delete from public.push_devices where token = p_token and user_id <> auth.uid();
  insert into public.push_devices(user_id,token) values(auth.uid(),p_token)
  on conflict(user_id) do update set token = excluded.token, updated_at = now();
end;
$$;
create function public.unregister_push_device(p_token text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  delete from public.push_devices where user_id = auth.uid() and (p_token is null or token = p_token);
end;
$$;

create function public.enqueue_expiry_reminders(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare inserted integer;
begin
  insert into public.notification_events(pantry_item_id,household_id,user_id,expiry_date,reminder_days,scheduled_for)
  select item.id,item.household_id,pref.user_id,item.expiry_date,days,p_now
  from public.pantry_items item
  join public.reminder_preferences pref on pref.household_id = item.household_id and pref.enabled
  join public.push_devices device on device.user_id = pref.user_id
  cross join lateral unnest(pref.reminder_days) as days
  where item.status = 'active'
    and item.expiry_date - (p_now at time zone pref.timezone)::date = days
    and extract(hour from p_now at time zone pref.timezone) between 9 and 20
  on conflict (pantry_item_id,expiry_date,reminder_days,user_id) do nothing;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create function public.claim_expiry_reminders(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare claimed jsonb;
begin
  -- A crash after submission has an ambiguous outcome. Never automatically resend
  -- it: Expo does not offer an idempotency key for the send endpoint.
  update public.notification_events set delivery_status = 'queued'
  where delivery_status = 'claimed' and claimed_at < p_now - interval '10 minutes';
  update public.notification_events set delivery_status = 'unknown', error_code = 'WorkerInterrupted'
  where delivery_status = 'sending' and attempted_at < p_now - interval '10 minutes';
  update public.notification_events event set delivery_status = 'cancelled'
  where event.delivery_status = 'queued' and not exists (
    select 1 from public.pantry_items item
    join public.reminder_preferences pref on pref.user_id = event.user_id
    join public.push_devices device on device.user_id = event.user_id
    where item.id = event.pantry_item_id and item.status = 'active' and item.expiry_date = event.expiry_date
      and pref.enabled and event.reminder_days = any(pref.reminder_days)
      and item.expiry_date - (p_now at time zone pref.timezone)::date = event.reminder_days
  );
  with due as (
    select event.id,device.token from public.notification_events event
    join public.push_devices device on device.user_id = event.user_id
    join public.reminder_preferences pref on pref.user_id = event.user_id
    where event.delivery_status = 'queued'
      and extract(hour from p_now at time zone pref.timezone) between 9 and 20
    order by event.scheduled_for limit 20 for update of event skip locked
  ), updated as (
    update public.notification_events event set delivery_status = 'claimed', claimed_at = p_now, token = due.token
    from due where event.id = due.id returning event.id, event.token, event.pantry_item_id
  ) select coalesce(jsonb_agg(to_jsonb(updated)), '[]'::jsonb) into claimed from updated;
  return claimed;
end;
$$;

create function public.prepare_reminder_send(p_id uuid, p_now timestamptz default now())
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.notification_events event set delivery_status = 'sending', attempted_at = p_now
  where event.id = p_id and event.delivery_status = 'claimed' and exists (
    select 1 from public.pantry_items item
    join public.reminder_preferences pref on pref.user_id = event.user_id
    join public.push_devices device on device.user_id = event.user_id and device.token = event.token
    where item.id = event.pantry_item_id and item.status = 'active' and item.expiry_date = event.expiry_date
      and pref.enabled and event.reminder_days = any(pref.reminder_days)
      and item.expiry_date - (p_now at time zone pref.timezone)::date = event.reminder_days
      and extract(hour from p_now at time zone pref.timezone) between 9 and 20
  );
  if found then return true; end if;
  update public.notification_events set delivery_status = 'cancelled' where id = p_id and delivery_status = 'claimed';
  return false;
end;
$$;

create function public.record_reminder_result(p_id uuid, p_status text, p_ticket text default null, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
declare event public.notification_events;
begin
  if p_status not in ('accepted','failed','unknown') then raise exception 'Invalid send status'; end if;
  if p_status = 'accepted' and p_ticket is null then raise exception 'Ticket required'; end if;
  update public.notification_events set delivery_status = p_status, ticket_id = p_ticket,
    error_code = p_error, sent_at = case when p_status = 'accepted' then now() else null end
  where id = p_id and delivery_status = 'sending' returning * into event;
  if p_error = 'DeviceNotRegistered' then delete from public.push_devices where user_id = event.user_id and token = event.token; end if;
end;
$$;
create function public.pending_reminder_receipts(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  update public.notification_events set delivery_status = 'unknown', error_code = 'ReceiptUnavailable'
  where delivery_status = 'accepted' and sent_at < p_now - interval '24 hours';
  select coalesce(jsonb_agg(to_jsonb(events)), '[]'::jsonb) into result from (
    select id,ticket_id from public.notification_events
    where delivery_status = 'accepted' and sent_at < p_now - interval '15 minutes'
    order by sent_at limit 100
  ) events;
  return result;
end;
$$;
create function public.record_reminder_receipt(p_id uuid, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
declare event public.notification_events;
begin
  if p_status not in ('delivered','failed','unknown') then raise exception 'Invalid receipt status'; end if;
  update public.notification_events set delivery_status = p_status, receipt_checked_at = now(), error_code = p_error
  where id = p_id and delivery_status = 'accepted' returning * into event;
  if p_error = 'DeviceNotRegistered' then delete from public.push_devices where user_id = event.user_id and token = event.token; end if;
end;
$$;
revoke all on function public.save_reminder_preferences(boolean,integer[],text), public.register_push_device(text), public.unregister_push_device(text) from public,anon;
grant execute on function public.save_reminder_preferences(boolean,integer[],text), public.register_push_device(text), public.unregister_push_device(text) to authenticated;
revoke all on function public.enqueue_expiry_reminders(timestamptz), public.claim_expiry_reminders(timestamptz), public.record_reminder_result(uuid,text,text,text), public.pending_reminder_receipts(timestamptz), public.record_reminder_receipt(uuid,text,text) from public,anon,authenticated;
grant execute on function public.enqueue_expiry_reminders(timestamptz), public.claim_expiry_reminders(timestamptz), public.record_reminder_result(uuid,text,text,text), public.pending_reminder_receipts(timestamptz), public.record_reminder_receipt(uuid,text,text) to service_role;

revoke all on function public.prepare_reminder_send(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.prepare_reminder_send(uuid,timestamptz) to service_role;

create function public.rotate_push_device(p_previous_token text, p_new_token text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  update public.push_devices set token = p_new_token, updated_at = now()
  where user_id = auth.uid() and token = p_previous_token;
  return found;
end;
$$;
revoke all on function public.rotate_push_device(text,text) from public,anon;
grant execute on function public.rotate_push_device(text,text) to authenticated;
