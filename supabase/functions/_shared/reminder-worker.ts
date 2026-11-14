export type ReminderTransport = {
  rpc: <T>(name: string, body?: Record<string, unknown>) => Promise<T>;
  post: (path: 'send' | 'getReceipts', body: unknown) => Promise<unknown>;
};
type Claimed = { id: string; token: string; pantry_item_id: string };
type Ticket = { status: 'ok' | 'error'; id?: string; details?: { error?: string } };

export async function runReminders(transport: ReminderTransport) {
  await transport.rpc('enqueue_expiry_reminders');
  const events = await transport.rpc<Claimed[]>('claim_expiry_reminders');
  for (const event of events) {
    const ready = await transport.rpc<boolean>('prepare_reminder_send', { p_id: event.id });
    if (!ready) continue;
    let ticket: Ticket | undefined;
    try {
      const response = await transport.post('send', {
        to: event.token, title: 'Check your pantry', body: 'You have an item to use soon. Open KitchenIQ to review it.',
        data: { kind: 'expiry', eventId: event.id }, sound: 'default', channelId: 'expiry',
      }) as { data?: Ticket };
      ticket = response.data;
    } catch {
      // A network timeout may happen after Expo accepts the message. Retrying can
      // deliver duplicates. Preserve the ambiguity for monitoring instead.
    }
    await transport.rpc('record_reminder_result', {
      p_id: event.id,
      p_status: ticket?.status === 'ok' && ticket.id ? 'accepted' : ticket?.status === 'error' ? 'failed' : 'unknown',
      p_ticket: ticket?.status === 'ok' ? ticket.id ?? null : null,
      p_error: ticket?.details?.error ?? (ticket ? null : 'AmbiguousSend'),
    });
  }
  const receipts = await transport.rpc<{ id: string; ticket_id: string }[]>('pending_reminder_receipts');
  if (receipts.length) {
    const response = await transport.post('getReceipts', { ids: receipts.map((event) => event.ticket_id) }) as { data?: Record<string, Ticket> };
    for (const event of receipts) {
      const receipt = response.data?.[event.ticket_id];
      if (!receipt) continue; // Retry receipt lookup next run, never resubmit the push.
      await transport.rpc('record_reminder_receipt', { p_id: event.id,
        p_status: receipt.status === 'ok' ? 'delivered' : 'failed', p_error: receipt.details?.error ?? null });
    }
  }
  return { attempted: events.length, receiptsChecked: receipts.length };
}
