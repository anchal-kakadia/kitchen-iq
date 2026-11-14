import { runReminders, type ReminderTransport } from '../supabase/functions/_shared/reminder-worker';

function transportFixture({ ready = true, send = { data: { status: 'ok', id: 'ticket-a' } } as unknown } = {}) {
  const rpc = jest.fn(async (name: string) => {
    if (name === 'claim_expiry_reminders') return [{ id: 'event-a', token: 'ExpoPushToken[test]', pantry_item_id: 'item-a' }];
    if (name === 'prepare_reminder_send') return ready;
    if (name === 'pending_reminder_receipts') return [];
    return null;
  });
  const post = jest.fn().mockResolvedValue(send);
  return { rpc, post, transport: { rpc, post } as ReminderTransport };
}

test('sends only revalidated active events and records the Expo ticket', async () => {
  const { transport, rpc, post } = transportFixture();
  await runReminders(transport);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]).toMatchObject({ to: 'ExpoPushToken[test]', data: { kind: 'expiry', eventId: 'event-a' } });
  expect(post.mock.calls[0][1].body).not.toContain('item-a');
  expect(rpc).toHaveBeenCalledWith('record_reminder_result', { p_id: 'event-a', p_status: 'accepted', p_ticket: 'ticket-a', p_error: null });
});

test('does not send when the item was consumed or preferences changed after claiming', async () => {
  const { transport, post } = transportFixture({ ready: false });
  await runReminders(transport);
  expect(post).not.toHaveBeenCalled();
});

test('records ambiguous network outcomes without retrying the push', async () => {
  const { transport, rpc, post } = transportFixture();
  post.mockRejectedValue(new Error('timeout after submission'));
  await runReminders(transport);
  expect(post).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('record_reminder_result', { p_id: 'event-a', p_status: 'unknown', p_ticket: null, p_error: 'AmbiguousSend' });
});

test('records definitive invalid-device failures', async () => {
  const { transport, rpc } = transportFixture({ send: { data: { status: 'error', details: { error: 'DeviceNotRegistered' } } } });
  await runReminders(transport);
  expect(rpc).toHaveBeenCalledWith('record_reminder_result', { p_id: 'event-a', p_status: 'failed', p_ticket: null, p_error: 'DeviceNotRegistered' });
});

test('receipt checks update status without submitting another push', async () => {
  const rpc = jest.fn(async (name: string) => {
    if (name === 'claim_expiry_reminders') return [];
    if (name === 'pending_reminder_receipts') return [{ id: 'event-a', ticket_id: 'ticket-a' }, { id: 'event-b', ticket_id: 'ticket-b' }];
    return null;
  });
  const post = jest.fn().mockResolvedValue({ data: { 'ticket-a': { status: 'ok' } } });
  await runReminders({ rpc, post } as ReminderTransport);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith('getReceipts', { ids: ['ticket-a', 'ticket-b'] });
  expect(rpc).toHaveBeenCalledWith('record_reminder_receipt', { p_id: 'event-a', p_status: 'delivered', p_error: null });
  expect(rpc).not.toHaveBeenCalledWith('record_reminder_receipt', expect.objectContaining({ p_id: 'event-b' }));
});
