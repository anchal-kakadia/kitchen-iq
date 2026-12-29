import { askAssistant, clearAssistantHistory, confirmProposal, dismissProposal } from '@/features/assistant/assistant-service';
import { apiRequest } from '@/lib/api';
import { reportFailure, track } from '@/lib/telemetry';

const mockRpc = jest.fn();
jest.mock('@/lib/api', () => ({ apiRequest: jest.fn() }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn(), reportFailure: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ getSupabaseClient: () => ({ rpc: mockRpc }) }));
const id = '00000000-0000-4000-8000-000000000001';
const input = { request_id: id, message: 'Add rice', date: '2026-12-28', meal_slot: 'lunch' as const };
beforeEach(() => {
  jest.clearAllMocks();
  mockRpc.mockResolvedValue({ error: null });
});

test('only explicit confirmation applies a shopping proposal and expired proposals are never tracked as confirmed', async () => {
  const proposal = { id, kind: 'shopping_add', payload: { items: [{ name: 'rice', quantity: 1, unit: 'kg' }] } };
  jest.mocked(apiRequest).mockResolvedValueOnce({
    schema_version: '1', tool: 'propose_shopping_list_change', message: 'Review rice.', recipes: [], proposal,
  });
  const response = await askAssistant(input);
  expect(response.proposal).toMatchObject(proposal);
  expect(mockRpc).not.toHaveBeenCalled();
  mockRpc.mockResolvedValueOnce({ error: 'expired' });
  await expect(confirmProposal(id)).rejects.toThrow(/expired/);
  expect(mockRpc).toHaveBeenCalledWith('confirm_assistant_proposal', { p_id: id, p_confirmed: true });
  expect(track).not.toHaveBeenCalledWith('assistant_proposal_confirmed');
});

test('unsupported responses are reported and cannot cause writes', async () => {
  jest.mocked(apiRequest).mockResolvedValueOnce({ schema_version: '9' });
  await expect(askAssistant(input)).rejects.toThrow();
  expect(reportFailure).toHaveBeenCalledWith('assistant', expect.any(Error));
  expect(mockRpc).not.toHaveBeenCalled();
});

test('confirmation, dismissal and clearing history use distinct operations', async () => {
  await confirmProposal(id);
  expect(track).toHaveBeenCalledWith('assistant_proposal_confirmed');
  await dismissProposal(id);
  await clearAssistantHistory();
  expect(mockRpc.mock.calls).toEqual([
    ['confirm_assistant_proposal', { p_id: id, p_confirmed: true }],
    ['dismiss_assistant_proposal', { p_id: id }],
    ['clear_assistant_history', { p_confirmed: true }],
  ]);
});
