import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AssistantScreen from '@/app/assistant';
import { askAssistant, clearAssistantHistory, confirmProposal } from '@/features/assistant/assistant-service';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-id' }));
jest.mock('@/features/pantry/pantry-context', () => ({ usePantry: () => ({ refresh: jest.fn().mockResolvedValue(undefined) }) }));
jest.mock('@/features/assistant/assistant-service', () => ({ askAssistant: jest.fn(), confirmProposal: jest.fn(), clearAssistantHistory: jest.fn(), dismissProposal: jest.fn() }));

beforeEach(() => jest.clearAllMocks());

test('assistant proposal requires a separate explicit confirmation', async () => {
  (askAssistant as jest.Mock).mockResolvedValue({ schema_version: '1', message: 'Review adding 1 kg of rice.', tool: 'propose_shopping_list_change', recipes: [], proposal: { id: 'proposal-id', kind: 'shopping_add', payload: { items: [{ name: 'rice', quantity: 1, unit: 'kg' }] } } });
  (confirmProposal as jest.Mock).mockResolvedValue(undefined);
  await render(<AssistantScreen />);
  await fireEvent.changeText(screen.getByLabelText('Your question'), 'Add 1 kg of rice');
  await fireEvent.press(screen.getByText('Send question'));
  await screen.findByText('Review adding 1 kg of rice.');
  expect(confirmProposal).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Confirm this change'));
  await waitFor(() => expect(confirmProposal).toHaveBeenCalledWith('proposal-id'));
  await screen.findByText('Change confirmed.');
  expect(screen.queryByText('Confirm this change')).toBeNull();
});

test('failure retains the question and never attempts a write', async () => {
  (askAssistant as jest.Mock).mockRejectedValue(new Error('offline'));
  await render(<AssistantScreen />);
  await fireEvent.changeText(screen.getByLabelText('Your question'), 'What can I cook?');
  await fireEvent.press(screen.getByText('Send question'));
  await screen.findByText(/Your question is retained/);
  expect(screen.getByLabelText('Your question').props.value).toBe('What can I cook?');
  expect(confirmProposal).not.toHaveBeenCalled();
});


test('clearing saved conversation content requires its own confirmation', async () => {
  (clearAssistantHistory as jest.Mock).mockResolvedValue(undefined);
  await render(<AssistantScreen />);
  await fireEvent.press(screen.getByText('Clear saved assistant data'));
  expect(clearAssistantHistory).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Confirm clearing assistant data'));
  await screen.findByText('Saved assistant content and pending proposals cleared.');
  expect(clearAssistantHistory).toHaveBeenCalledTimes(1);
});
