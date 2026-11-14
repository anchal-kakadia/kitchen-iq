import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// Real PostgreSQL SQL/RLS, with minimal stand-ins for Supabase-owned auth/storage
// schemas. Staging checks must additionally verify the Auth and Storage services.
test('migrations, household isolation, and scan confirmation', async (t) => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, unique(bucket_id,name));
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'),1)-1];
    $$;
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage to authenticated, anon, service_role;
    grant all on storage.objects to authenticated;
  `);
  for (const file of (await readdir(new URL('../migrations/', import.meta.url))).filter((file) => file.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  }
  const alice = '00000000-0000-4000-8000-000000000001';
  const bob = '00000000-0000-4000-8000-000000000002';
  await db.query('insert into auth.users(id) values ($1), ($2)', [alice, bob]);
  const households = (await db.query('select owner_id,id from households')).rows;
  const a = households.find((row) => row.owner_id === alice).id;
  const b = households.find((row) => row.owner_id === bob).id;
  assert.notEqual(a, b);
  async function asUser(user, operation) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
    await db.exec('set role authenticated');
    try { return await operation(); } finally { await db.exec('reset role'); }
  }
  async function asService(operation) {
    await db.exec('set role service_role');
    try { return await operation(); } finally { await db.exec('reset role'); }
  }
  let bobItem;
  await t.test('pantry RLS denies other-household reads and mutations', async () => {
    bobItem = await asUser(bob, async () => (await db.query("insert into pantry_items(household_id,name,category) values($1,'Rice','grains') returning id", [b])).rows[0].id);
    await asUser(alice, async () => {
      assert.equal((await db.query('select * from pantry_items where household_id=$1', [b])).rows.length, 0);
      assert.equal((await db.query("update pantry_items set name='Stolen' where id=$1 returning id", [bobItem])).rows.length, 0);
      assert.equal((await db.query('delete from pantry_items where id=$1 returning id', [bobItem])).rows.length, 0);
      await assert.rejects(db.query("insert into pantry_items(household_id,name,category) values($1,'Attack','other')", [b]), /row-level security/);
    });
    await asUser(bob, () => assert.rejects(db.query('update pantry_items set added_by=$1 where id=$2', [alice, bobItem]), /attribution cannot/));
  });
  await t.test('preferences are household scoped and validated', async () => {
    const profile = { members: [{ name: 'Me', ageGroup: 'Adult', allergens: ['Milk'], dietaryPatterns: [], notes: '' }], cuisines: ['Indian'], dietaryPatterns: [], prepTime: { minimumMinutes: 15, maximumMinutes: 30 }, cheatDays: [], budgetWeekly: null, goals: [], customCuisine: '', bodyGoals: '' };
    await asUser(alice, () => db.query('insert into household_preferences(household_id,profile,onboarding_completed) values($1,$2,true)', [a, profile]));
    await asUser(bob, async () => {
      assert.equal((await db.query('select * from household_preferences')).rows.length, 0);
      await assert.rejects(db.query('insert into household_preferences(household_id,profile) values($1,$2)', [b, { members: [] }]), /preferences/);
    });
  });
  const scan = '00000000-0000-4000-8000-000000000003';
  const task = '00000000-0000-4000-8000-000000000004';
  await t.test('private image policies deny cross-household access', async () => {
    await asUser(alice, () => db.query("insert into storage.objects(bucket_id,name) values('grocery-images',$1)", [`${a}/${scan}.jpg`]));
    await asUser(bob, async () => {
      assert.equal((await db.query('select * from storage.objects')).rows.length, 0);
      await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values('grocery-images',$1)", [`${a}/${task}.jpg`]), /row-level security/);
    });
  });
  await t.test('analysis claims are exclusive and unavailable to mobile users', async () => {
    await asUser(alice, () => db.query('select start_grocery_scan($1,$2,$3,1)', [scan, a, task]));
    await asUser(alice, () => assert.rejects(db.query('select claim_grocery_scan($1)', [scan]), /permission denied/));
    const lease = await asService(async () => (await db.query('select claim_grocery_scan($1) as lease', [scan])).rows[0].lease);
    assert.ok(lease);
    assert.equal(await asService(async () => (await db.query('select claim_grocery_scan($1) as lease', [scan])).rows[0].lease), null);
    const result = { image_quality: 'acceptable', retake_recommended: false, retake_reason: null, items: [] };
    await asService(() => assert.rejects(db.query('select complete_grocery_scan($1,$2,$3,$4)', [scan, task, result, 'test-model']), /lease expired/));
    await asService(() => db.query('select complete_grocery_scan($1,$2,$3,$4)', [scan, lease, result, 'test-model']));
  });
  const entries = [
    { name: 'Spinach', category: 'vegetables', quantity: 1, unit: 'bag', expiry_date: '2026-11-01', expiry_source: 'ai_inferred', expiry_assumption: 'Refrigerated' },
    { name: 'Milk', category: 'dairy', quantity: 1, unit: 'bottle', expiry_date: null, expiry_source: null, expiry_assumption: null },
  ];
  await t.test('batch confirmation requires consent and rolls back invalid batches', async () => {
    await asUser(alice, async () => {
      await assert.rejects(db.query('select confirm_grocery_scan($1,$2,false)', [scan, entries]), /confirmation required/);
      await assert.rejects(db.query('select confirm_grocery_scan($1,$2,true)', [scan, [entries[0], { ...entries[1], name: '' }]]), /check constraint/);
      assert.equal((await db.query('select * from pantry_items where scan_id=$1', [scan])).rows.length, 0);
    });
    await asUser(bob, () => assert.rejects(db.query('select confirm_grocery_scan($1,$2,true)', [scan, entries]), /insufficient_privilege/));
  });
  await t.test('confirmation is atomic and idempotent', async () => {
    await asUser(alice, async () => {
      const first = (await db.query('select confirm_grocery_scan($1,$2,true) as items', [scan, entries])).rows[0].items;
      const second = (await db.query('select confirm_grocery_scan($1,$2,true) as items', [scan, entries])).rows[0].items;
      assert.equal(first.length, 2); assert.deepEqual(second, first);
      assert.equal((await db.query('select * from pantry_items where scan_id=$1', [scan])).rows.length, 2);
    });
    await asUser(bob, async () => assert.equal((await db.query('select * from grocery_scans where id=$1', [scan])).rows.length, 0));
  });
  await t.test('retake limit enforced in the database', async () => {
    await asUser(alice, () => assert.rejects(db.query('select start_grocery_scan($1,$2,$3,4)', [task, a, task]), /Attempt limit/));
  });
  const now = '2026-10-26T15:00:00Z';
  let reminderItem;
  await t.test('reminders are opt-in, household private, and unique per window', async () => {
    await asUser(alice, async () => {
      await db.query("select register_push_device('ExpoPushToken[test_a]')");
      reminderItem = (await db.query("insert into pantry_items(household_id,name,category,expiry_date,expiry_source) values($1,'Yogurt','dairy','2026-10-29','user_entered') returning id", [a])).rows[0].id;
      await db.query("insert into pantry_items(household_id,name,category,expiry_date,expiry_source,status) values($1,'Consumed','dairy','2026-10-29','user_entered','consumed')", [a]);
    });
    assert.equal(await asService(async () => (await db.query('select enqueue_expiry_reminders($1) as count', [now])).rows[0].count), 0);
    await asUser(alice, () => db.query("select save_reminder_preferences(true,array[3,1],'America/New_York')"));
    assert.equal(await asService(async () => (await db.query('select enqueue_expiry_reminders($1) as count', [now])).rows[0].count), 1);
    assert.equal(await asService(async () => (await db.query('select enqueue_expiry_reminders($1) as count', [now])).rows[0].count), 0);
    await asUser(bob, async () => assert.equal((await db.query('select * from notification_events')).rows.length, 0));
    await asUser(alice, () => assert.rejects(db.query('select claim_expiry_reminders($1)', [now]), /permission denied/));
  });
  await t.test('consumption after claim cancels delivery before sending', async () => {
    const events = await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', [now])).rows[0].events);
    assert.equal(events.length, 1);
    assert.equal(await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', [now])).rows[0].events.length), 0);
    await asUser(alice, () => db.query("update pantry_items set status='consumed' where id=$1", [reminderItem]));
    assert.equal(await asService(async () => (await db.query('select prepare_reminder_send($1,$2) as ready', [events[0].id, now])).rows[0].ready), false);
  });
  await t.test('accepted reminders cannot be claimed again and invalid devices are removed', async () => {
    await asUser(alice, () => db.query("update pantry_items set status='active' where id=$1", [reminderItem]));
    const nextWindow = '2026-10-28T15:00:00Z';
    await asService(() => db.query('select enqueue_expiry_reminders($1)', [nextWindow]));
    const events = await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', [nextWindow])).rows[0].events);
    assert.equal(events.length, 1);
    assert.equal(await asService(async () => (await db.query('select prepare_reminder_send($1,$2) as ready', [events[0].id, nextWindow])).rows[0].ready), true);
    await asService(() => db.query("select record_reminder_result($1,'accepted','ticket-1',null)", [events[0].id]));
    assert.equal(await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', [nextWindow])).rows[0].events.length), 0);
    await asService(() => db.query("select record_reminder_receipt($1,'failed','DeviceNotRegistered')", [events[0].id]));
    await asUser(alice, async () => assert.equal((await db.query('select * from push_devices')).rows.length, 0));
  });
  await t.test('timezone validation and sign-out token revocation', async () => {
    await asUser(alice, async () => {
      await assert.rejects(db.query("select save_reminder_preferences(true,array[3],'not-a-timezone')"), /Invalid timezone/);
      await db.query("select register_push_device('ExpoPushToken[test_a]')");
      await db.query('select unregister_push_device()');
      assert.equal((await db.query('select * from push_devices')).rows.length, 0);
    });
  });

  await t.test('abandoned unsent claims recover but ambiguous sends never resend', async () => {
    const due = '2026-10-27T15:00:00Z';
    await asUser(alice, async () => {
      await db.query("select register_push_device('ExpoPushToken[test_a]')");
      await db.query("update pantry_items set expiry_date='2026-10-30' where id=$1", [reminderItem]);
    });
    await asService(() => db.query('select enqueue_expiry_reminders($1)', [due]));
    const first = await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', [due])).rows[0].events);
    assert.equal(first.length, 1);
    const recovered = await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', ['2026-10-27T15:11:00Z'])).rows[0].events);
    assert.equal(recovered[0].id, first[0].id);
    await asService(() => db.query('select prepare_reminder_send($1,$2)', [first[0].id, '2026-10-27T15:11:00Z']));
    const later = await asService(async () => (await db.query('select claim_expiry_reminders($1) as events', ['2026-10-27T15:22:00Z'])).rows[0].events);
    assert.equal(later.length, 0);
    assert.equal((await db.query('select delivery_status from notification_events where id=$1', [first[0].id])).rows[0].delivery_status, 'unknown');
  });
  await t.test('stale token rotation and sign-out cannot revoke a newer phone', async () => {
    await asUser(alice, async () => {
      await db.query("select register_push_device('ExpoPushToken[new_phone]')");
      assert.equal((await db.query("select rotate_push_device('ExpoPushToken[test_a]','ExpoPushToken[rotated]') as changed")).rows[0].changed, false);
      await db.query("select unregister_push_device('ExpoPushToken[test_a]')");
      assert.equal((await db.query('select token from push_devices')).rows[0].token, 'ExpoPushToken[new_phone]');
    });
  });

  await t.test('catalog publication, plan confirmation, dietary checks and optimistic concurrency', async () => {
    await asUser(alice, async () => {
      assert.equal((await db.query('select * from recipes')).rows.length, 0);
      await assert.rejects(db.query("update recipes set status='published'"), /permission denied/);
    });
    await db.query("update recipes set status='published',reviewed_by='test fixture only',reviewed_at=now() where id='chickpea-spinach-rice'");
    const entries = [{ date: '2026-10-26', meal_slot: 'dinner', recipe_id: 'chickpea-spinach-rice' }];
    await asUser(alice, async () => {
      await assert.rejects(db.query("select save_meal_plan('2026-10-26',$1,0,false)", [entries]), /confirmation/);
      await assert.rejects(db.query("select save_meal_plan('2026-10-26',$1,0,true)", [[...entries, ...entries]]), /Duplicate/);
      await assert.rejects(db.query("select save_meal_plan('2026-10-26',$1,0,true)", [[{ ...entries[0], meal_slot: null }]]), /invalid meal slot/);
      await db.query("select save_meal_plan('2026-10-26',$1,0,true)", [entries]);
      await assert.rejects(db.query("select save_meal_plan('2026-10-26',$1,0,true)", [entries]), /Plan changed/);
      await assert.rejects(db.query("select save_meal_plan('2026-10-26',$1,1,true)", [[{ ...entries[0], recipe_id: 'tomato-eggs' }]]), /conflicts/);
    });
    await asUser(bob, async () => assert.equal((await db.query('select * from meal_plans')).rows.length, 0));
    await db.query("update recipes set allergen_tags=array['Milk'] where id='chickpea-spinach-rice'");
    await asUser(alice, () => assert.rejects(db.query("select save_meal_plan('2026-10-26',$1,1,true)", [entries]), /conflicts/));
  });
  await t.test('shopping additions require consent, are atomic, idempotent and household private', async () => {
    const id = '00000000-0000-4000-8000-000000000099';
    const items = [{ name: 'rice', quantity: 50, unit: 'g' }];
    await asUser(alice, async () => {
      await assert.rejects(db.query('select confirm_shopping_batch($1,$2,false)', [id, items]), /confirmation/);
      await assert.rejects(db.query('select confirm_shopping_batch($1,$2,true)', [id, [...items, { name: '', quantity: 1, unit: 'g' }]]), /check constraint/);
      assert.equal((await db.query('select * from shopping_list_items')).rows.length, 0);
      await db.query('select confirm_shopping_batch($1,$2,true)', [id, items]);
      await db.query('select confirm_shopping_batch($1,$2,true)', [id, items]);
      assert.equal((await db.query('select * from shopping_list_items')).rows.length, 1);
    });
    await asUser(bob, async () => {
      assert.equal((await db.query('select * from shopping_list_items')).rows.length, 0);
      await assert.rejects(db.query('select confirm_shopping_batch($1,$2,true)', [id, items]), /insufficient_privilege/);
      assert.equal((await db.query('delete from shopping_list_items returning id')).rows.length, 0);
    });
  });

  await t.test('assistant requests and proposals cannot be forged or read across households', async () => {
    const request = '00000000-0000-4000-8000-000000000201';
    const proposal = '00000000-0000-4000-8000-000000000202';
    await asUser(alice, async () => {
      await db.query('select start_assistant_request($1,$2,$3)', [request, 'Add rice', { date: '2026-10-26' }]);
      await assert.rejects(db.query('select complete_assistant_request($1,$2)', [request, {}]), /permission denied/);
      await assert.rejects(db.query('insert into assistant_proposals(id,request_id,household_id,kind,payload) values($1,$2,$3,$4,$5)', [proposal, request, a, 'shopping_add', {}]), /permission denied/);
    });
    const value = { id: proposal, kind: 'shopping_add', payload: { items: [{ name: 'rice', quantity: 2, unit: 'kg' }] } };
    await asService(() => db.query('select complete_assistant_request($1,$2,$3)', [request, { proposal: value }, value]));
    await asUser(bob, async () => {
      assert.equal((await db.query('select * from assistant_requests')).rows.length, 0);
      assert.equal((await db.query('select * from assistant_proposals')).rows.length, 0);
      await assert.rejects(db.query('select confirm_assistant_proposal($1,true)', [proposal]), /insufficient_privilege/);
      await assert.rejects(db.query('select start_assistant_request($1,$2,$3)', [request, 'Add rice', {}]), /insufficient_privilege/);
    });
    await asUser(alice, async () => {
      await assert.rejects(db.query('select confirm_assistant_proposal($1,false)', [proposal]), /confirmation/);
      assert.equal((await db.query('select * from shopping_list_items where batch_id=$1', [proposal])).rows.length, 0);
      await db.query('select confirm_assistant_proposal($1,true)', [proposal]);
      await db.query('select confirm_assistant_proposal($1,true)', [proposal]);
      assert.equal((await db.query('select * from shopping_list_items where batch_id=$1', [proposal])).rows.length, 1);
      const cached = (await db.query('select to_jsonb(start_assistant_request($1,$2,$3)) as value', [request, 'Add rice', { date: '2026-10-26' }])).rows[0].value;
      assert.equal(cached.status, 'complete');
      await assert.rejects(db.query('select start_assistant_request($1,$2,$3)', [request, 'Add rice', { date: '2026-10-27' }]), /identity mismatch/);
    });
  });
  await t.test('assistant pantry confirmations reject stale snapshots and expired proposals', async () => {
    const request = '00000000-0000-4000-8000-000000000203';
    const proposal = '00000000-0000-4000-8000-000000000204';
    const item = (await db.query('select to_jsonb(p) as value from pantry_items p where id=$1', [reminderItem])).rows[0].value;
    const value = { id: proposal, kind: 'pantry_status', payload: { item_id: item.id, before: item, status: 'consumed' } };
    await asUser(alice, () => db.query('select start_assistant_request($1,$2,$3)', [request, 'Consume yogurt', {}]));
    await asService(() => db.query('select complete_assistant_request($1,$2,$3)', [request, { proposal: value }, value]));
    await asUser(alice, () => db.query("update pantry_items set name='Changed yogurt' where id=$1", [item.id]));
    await asUser(alice, () => assert.rejects(db.query('select confirm_assistant_proposal($1,true)', [proposal]), /item changed/));
    await db.query("update assistant_proposals set expires_at=now()-interval '1 second' where id=$1", [proposal]);
    await asUser(alice, () => assert.rejects(db.query('select confirm_assistant_proposal($1,true)', [proposal]), /expired/));
    assert.equal((await db.query('select status from pantry_items where id=$1', [item.id])).rows[0].status, 'active');
  });

  await t.test('assistant recipe replacement rechecks current restrictions on confirmation', async () => {
    const request = '00000000-0000-4000-8000-000000000205';
    const proposal = '00000000-0000-4000-8000-000000000206';
    await db.query("update recipes set status='published',reviewed_by='fixture only',reviewed_at=now() where id='lentil-tomato-stew'");
    const plan = (await db.query('select * from meal_plans where household_id=$1', [a])).rows[0];
    const value = { id: proposal, kind: 'recipe_replace', payload: { plan_id: plan.id, version: plan.version, entries: [{ date: '2026-10-26', meal_slot: 'dinner', recipe_id: 'lentil-tomato-stew' }] } };
    await asUser(alice, () => db.query('select start_assistant_request($1,$2,$3)', [request, 'Replace this meal', {}]));
    await asService(() => db.query('select complete_assistant_request($1,$2,$3)', [request, { proposal: value }, value]));
    await db.query("update recipes set allergen_tags=array['Milk'] where id='lentil-tomato-stew'");
    await asUser(alice, () => assert.rejects(db.query('select confirm_assistant_proposal($1,true)', [proposal]), /conflicts/));
    assert.equal((await db.query('select version from meal_plans where id=$1', [plan.id])).rows[0].version, plan.version);
    await db.query("update recipes set allergen_tags='{}' where id='lentil-tomato-stew'");
    await asUser(alice, () => db.query('select confirm_assistant_proposal($1,true)', [proposal]));
    await asUser(alice, () => db.query('select confirm_assistant_proposal($1,true)', [proposal]));
    assert.equal((await db.query('select version from meal_plans where id=$1', [plan.id])).rows[0].version, plan.version + 1);
  });

  await t.test('dismissal revokes pending confirmation, and clearing keeps rate-limit envelopes', async () => {
    const request = '00000000-0000-4000-8000-000000000207';
    const proposal = '00000000-0000-4000-8000-000000000208';
    const bobRequest = '00000000-0000-4000-8000-000000000209';
    const inFlight = '00000000-0000-4000-8000-000000000210';
    const value = { id: proposal, kind: 'shopping_add', payload: { items: [{ name: 'rice', quantity: 1, unit: 'kg' }] } };
    await asUser(alice, () => db.query('select start_assistant_request($1,$2,$3)', [request, 'Private question', { location: 'Private location' }]));
    await asService(() => db.query('select complete_assistant_request($1,$2,$3)', [request, { proposal: value }, value]));
    await asUser(bob, () => db.query('select dismiss_assistant_proposal($1)', [proposal]));
    assert.equal((await db.query('select expires_at>now() as pending from assistant_proposals where id=$1', [proposal])).rows[0].pending, true);
    await asUser(alice, () => db.query('select dismiss_assistant_proposal($1)', [proposal]));
    await asUser(alice, () => assert.rejects(db.query('select confirm_assistant_proposal($1,true)', [proposal]), /expired/));
    await asUser(bob, () => db.query('select start_assistant_request($1,$2,$3)', [bobRequest, 'Bob private question', {}]));
    await asUser(alice, () => db.query('select start_assistant_request($1,$2,$3)', [inFlight, 'In-flight question', {}]));
    const before = (await db.query('select count(*) as count from assistant_requests where household_id=$1', [a])).rows[0].count;
    await asUser(alice, () => assert.rejects(db.query('select clear_assistant_history(false)'), /confirmation/));
    await asUser(alice, () => db.query('select clear_assistant_history(true)'));
    const rows = (await db.query('select * from assistant_requests where household_id=$1', [a])).rows;
    assert.equal(rows.length, Number(before));
    assert.ok(rows.every((row) => row.message === '[cleared]' && row.response === null && row.status === 'failed' && Object.keys(row.context).length === 0));
    assert.equal((await db.query('select * from assistant_proposals where household_id=$1', [a])).rows.length, 0);
    assert.equal((await db.query('select message from assistant_requests where id=$1', [bobRequest])).rows[0].message, 'Bob private question');
    await asService(() => assert.rejects(db.query('select complete_assistant_request($1,$2)', [inFlight, { message: 'Late result' }]), /unavailable/));
    // Previously confirmed shopping and plans are not undone by content deletion.
    assert.ok((await db.query('select * from shopping_list_items where household_id=$1', [a])).rows.length > 0);
    for (let i = Number(before); i < 30; i++) {
      await asUser(alice, () => db.query("select start_assistant_request(gen_random_uuid(),'Rate test','{}')"));
    }
    await asUser(alice, () => assert.rejects(db.query("select start_assistant_request(gen_random_uuid(),'Rate test','{}')"), /hourly limit/));
  });
  await t.test('retention purge is service-only and removes only records older than 30 days', async () => {
    await asUser(alice, () => assert.rejects(db.query('select purge_assistant_history()'), /permission denied/));
    const old = '00000000-0000-4000-8000-000000000207';
    await db.query("update assistant_requests set created_at=now()-interval '31 days' where id=$1", [old]);
    assert.equal((await asService(() => db.query('select purge_assistant_history() as count'))).rows[0].count, 1);
    assert.equal((await db.query('select * from assistant_requests where id=$1', [old])).rows.length, 0);
    assert.ok((await db.query('select * from assistant_requests')).rows.length > 0);
  });

  await t.test('store budget is service-only and enforces shared throttle and daily cap', async () => {
    await asUser(alice, () => assert.rejects(db.query('select claim_store_lookup()'), /permission denied/));
    const claim = async () => (await asService(() => db.query('select claim_store_lookup() as allowed'))).rows[0].allowed;
    assert.equal(await claim(), true);
    assert.equal(await claim(), false);
    await db.query("update store_lookup_budget set last_started=now()-interval '2 seconds'");
    assert.equal(await claim(), true);
    await db.query("update store_lookup_budget set lookups=1200,last_started=now()-interval '2 seconds'");
    assert.equal(await claim(), false);
  });

  await t.test('model call budget is service-only and caps the daily total across operations', async () => {
    await asUser(alice, () => assert.rejects(db.query("select claim_model_call('scan', 2)"), /permission denied/));
    const claim = async (operation, limit) =>
      (await asService(() => db.query('select claim_model_call($1,$2) as allowed', [operation, limit]))).rows[0].allowed;
    assert.equal(await claim('scan', 2), true);
    assert.equal(await claim('assistant', 2), true);
    assert.equal(await claim('scan', 2), false);
    assert.equal(await claim('assistant', 3), true);
    await asService(() => assert.rejects(db.query("select claim_model_call('other', 5)"), /check constraint/));
    await asService(() => assert.rejects(db.query("select claim_model_call('scan', 0)"), /must be positive/));
    const rows = (await db.query('select operation, calls from model_call_budget order by operation')).rows;
    assert.deepEqual(rows, [{ operation: 'assistant', calls: 2 }, { operation: 'scan', calls: 1 }]);
  });

});
