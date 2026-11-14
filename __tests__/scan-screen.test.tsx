import { fireEvent, render, waitFor } from '@testing-library/react-native';

import ScanScreen from '../src/app/scan';
import { analyzePhoto, capturePhoto, confirmScan, removeScanPhoto, uploadPhoto } from '../src/features/scans/scan-service';

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn(), back: jest.fn() } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid' }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/features/pantry/pantry-context', () => ({ usePantry: () => ({ householdId: 'household-a', refresh: jest.fn().mockResolvedValue(undefined) }) }));
jest.mock('../src/features/scans/scan-service', () => ({
  analyzePhoto: jest.fn(), capturePhoto: jest.fn(), confirmScan: jest.fn(), removeScanPhoto: jest.fn(), uploadPhoto: jest.fn(),
}));
const analysis = { retakeRecommended: false, retakeReason: null, candidates: [{
  key: '0', name: 'Spinach', category: 'Vegetables' as const, quantity: 1, unit: 'bag', confidence: 0.7,
  needsReview: true, selected: true, expiryDate: null, expirySource: null, expiryAssumption: null,
}] };
let storage: Record<string, string>;
beforeEach(() => {
  jest.clearAllMocks(); storage = {};
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => { storage[key] = value; },
    removeItem: (key: string) => { delete storage[key]; },
  } });
  jest.mocked(capturePhoto).mockResolvedValue({ uri: 'file:///grocery.jpg', scanId: 'scan-a' });
  jest.mocked(uploadPhoto).mockResolvedValue(undefined);
  jest.mocked(analyzePhoto).mockResolvedValue(analysis);
  jest.mocked(confirmScan).mockResolvedValue(undefined);
  jest.mocked(removeScanPhoto).mockResolvedValue(undefined);
});

test('analysis does not save inventory; edited candidates require explicit confirmation', async () => {
  const screen = await render(<ScanScreen />);
  await fireEvent.press(screen.getByText('Take a photo'));
  await waitFor(() => expect(screen.getByText('Confirm selected items and save')).toBeTruthy());
  expect(confirmScan).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Baby spinach');
  await fireEvent.changeText(screen.getByLabelText('Quantity'), '1.5');
  await fireEvent.press(screen.getByText('Confirm selected items and save'));
  await waitFor(() => expect(confirmScan).toHaveBeenCalledTimes(1));
  expect(jest.mocked(confirmScan).mock.calls[0][0].result?.candidates[0]).toMatchObject({ name: 'Baby spinach', quantityText: '1.5' });
});

test('three unsuccessful photos stop retakes and retain manual entry', async () => {
  jest.mocked(analyzePhoto).mockResolvedValue({ retakeRecommended: true, retakeReason: 'Photo is blurry.', candidates: [] });
  const screen = await render(<ScanScreen />);
  await fireEvent.press(screen.getByText('Take a photo'));
  await waitFor(() => expect(screen.getByText('Photo attempt 1 of 3')).toBeTruthy());
  await fireEvent.press(screen.getByText('Retake photo'));
  await waitFor(() => expect(screen.getByText('Photo attempt 2 of 3')).toBeTruthy());
  await fireEvent.press(screen.getByText('Retake photo'));
  await waitFor(() => expect(screen.getByText('Photo attempt 3 of 3')).toBeTruthy());
  expect(screen.queryByText('Retake photo')).toBeNull();
  expect(screen.getByText('Enter an item manually')).toBeTruthy();
  expect(capturePhoto).toHaveBeenCalledTimes(3);
});

test('a failed confirmation retains edits across screen remounts', async () => {
  jest.mocked(confirmScan).mockRejectedValue(new Error('Could not confirm'));
  const screen = await render(<ScanScreen />);
  await fireEvent.press(screen.getByText('Take a photo'));
  await waitFor(() => expect(screen.getByLabelText('Item name')).toBeTruthy());
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'My spinach');
  await fireEvent.press(screen.getByText('Confirm selected items and save'));
  await waitFor(() => expect(screen.getByText('Could not confirm')).toBeTruthy());
  expect(removeScanPhoto).not.toHaveBeenCalled();
  await screen.unmount();
  const resumed = await render(<ScanScreen />);
  expect(resumed.getByDisplayValue('My spinach')).toBeTruthy();
});
