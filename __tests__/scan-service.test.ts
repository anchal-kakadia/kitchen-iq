import { apiRequest } from '@/lib/api';
import { reportFailure, track } from '@/lib/telemetry';
import { analyzePhoto, capturePhoto, confirmScan, removeScanPhoto, uploadPhoto } from '@/features/scans/scan-service';
import type { ScanDraft } from '@/features/scans/scan-types';

const mockPermission = jest.fn();
const mockPick = jest.fn();
const mockRendered = { saveAsync: jest.fn().mockResolvedValue({ uri: 'processed.jpg' }), release: jest.fn() };
const mockContext = { resize: jest.fn(), renderAsync: jest.fn().mockResolvedValue(mockRendered), release: jest.fn() };
const mockStorage = { upload: jest.fn(), remove: jest.fn() };
const mockRpc = jest.fn();
const mockFile = { exists: true, size: 100, arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(4)), move: jest.fn(), delete: jest.fn() };
jest.mock('@/lib/api', () => ({ apiRequest: jest.fn() }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn(), reportFailure: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  getSupabaseClient: () => ({ rpc: mockRpc, storage: { from: () => mockStorage } }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'scan' }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockPermission(),
  launchCameraAsync: () => mockPick(), launchImageLibraryAsync: () => mockPick(),
}));
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: () => mockContext }, SaveFormat: { JPEG: 'jpeg' },
}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///docs' },
  Directory: class {
    uri: string;
    constructor(...parts: string[]) { this.uri = parts.join('/'); }
    create() {}
  },
  File: class {
    constructor(parent: string | { uri: string }, name?: string) {
      return { ...mockFile, uri: typeof parent === 'string' ? parent : parent.uri + '/' + name };
    }
  },
}));
const draft: ScanDraft = { taskId: 'task', scanId: 'scan', attempt: 2, uploaded: false, photoUri: 'photo.jpg', result: null };
beforeEach(() => {
  jest.clearAllMocks();
  mockFile.exists = true;
  mockFile.size = 100;
});

test('camera denial and cancelled gallery selection leave no draft file', async () => {
  mockPermission.mockResolvedValueOnce({ granted: false });
  await expect(capturePhoto('camera', 'home')).rejects.toThrow(/Camera access/);
  expect(mockPick).not.toHaveBeenCalled();
  mockPick.mockResolvedValueOnce({ canceled: true });
  await expect(capturePhoto('gallery', 'home')).resolves.toBeNull();
  expect(mockPermission).toHaveBeenCalledTimes(1);
  expect(mockFile.move).not.toHaveBeenCalled();
});

test.each([[3200, 1800, 1600, 900], [500, 700, 500, 700]])(
  'stores a household-scoped JPEG from %i x %i without upscaling', async (width, height, w, h) => {
    mockPermission.mockResolvedValueOnce({ granted: true });
    mockPick.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'raw', width, height }] });
    const uri = 'file:///docs/grocery-scans/home/scan.jpg';
    await expect(capturePhoto('camera', 'home')).resolves.toEqual({ scanId: 'scan', uri });
    expect(mockContext.resize).toHaveBeenCalledWith({ width: w, height: h });
    expect(mockRendered.saveAsync).toHaveBeenCalledWith(expect.objectContaining({ format: 'jpeg' }));
    expect(mockFile.move).toHaveBeenCalledWith(expect.objectContaining({ uri }));
    expect(mockContext.release).toHaveBeenCalled();
    expect(mockRendered.release).toHaveBeenCalled();
  },
);

test('rejects missing and oversized files before reading image bytes', async () => {
  mockFile.exists = false;
  await expect(uploadPhoto(draft, 'home')).rejects.toThrow(/no longer/);
  mockFile.exists = true;
  mockFile.size = 6 * 1024 * 1024 + 1;
  await expect(uploadPhoto(draft, 'home')).rejects.toThrow(/too large/);
  expect(mockFile.arrayBuffer).not.toHaveBeenCalled();
  expect(mockStorage.upload).not.toHaveBeenCalled();
});

test('upload tolerates an immutable path conflict but propagates other failures', async () => {
  mockStorage.upload.mockResolvedValueOnce({ error: { statusCode: 409 } }).mockResolvedValueOnce({ error: { statusCode: '500' } });
  await expect(uploadPhoto(draft, 'home')).resolves.toBeUndefined();
  expect(mockStorage.upload).toHaveBeenCalledWith('home/scan.jpg', expect.any(ArrayBuffer), { contentType: 'image/jpeg', upsert: false });
  await expect(uploadPhoto(draft, 'home')).rejects.toThrow(/retained/);
  expect(mockFile.delete).not.toHaveBeenCalled();
});

test('failed remote deletion preserves the local copy for retry', async () => {
  mockStorage.remove.mockResolvedValueOnce({ error: 'offline' }).mockResolvedValueOnce({ error: null });
  await expect(removeScanPhoto(draft, 'home')).rejects.toThrow(/delete/);
  expect(mockFile.delete).not.toHaveBeenCalled();
  await removeScanPhoto(draft, 'home');
  expect(mockStorage.remove).toHaveBeenCalledWith(['home/scan.jpg']);
  expect(mockFile.delete).toHaveBeenCalledTimes(1);
});

test('invalid analysis is reported and cannot be confirmed', async () => {
  jest.mocked(apiRequest).mockResolvedValueOnce({ schema_version: '2' });
  await expect(analyzePhoto(draft, 'home')).rejects.toThrow(/Unsupported/);
  expect(reportFailure).toHaveBeenCalledWith('scan', expect.any(Error));
  await expect(confirmScan(draft)).rejects.toThrow(/Analyze/);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('analysis and confirmation are separate and retries preserve user corrections', async () => {
  const item = { name: 'Rice', category: 'grains', quantity: 1, unit: 'kg', confidence: 0.7,
    needs_review: false, expiry_date: null, expiry_source: null, expiry_assumption: null };
  jest.mocked(apiRequest).mockResolvedValueOnce({ schema_version: '1', result: {
    items: [item], retake_recommended: false, retake_reason: null,
  } });
  const result = await analyzePhoto(draft, 'home');
  expect(apiRequest).toHaveBeenCalledWith('/v1/scans', { method: 'POST',
    body: { household_id: 'home', scan_id: 'scan', task_id: 'task', attempt_number: 2 } });
  expect(mockRpc).not.toHaveBeenCalled();
  result.candidates[0].quantity = 2;
  mockRpc.mockResolvedValueOnce({ error: 'offline' }).mockResolvedValueOnce({ error: null });
  await expect(confirmScan({ ...draft, result })).rejects.toThrow(/retained/);
  await confirmScan({ ...draft, result });
  expect(mockRpc).toHaveBeenCalledWith('confirm_grocery_scan', {
    p_id: 'scan', p_confirmed: true, p_items: [expect.objectContaining({ name: 'Rice', quantity: 2 })],
  });
  expect(mockRpc.mock.calls[0]).toEqual(mockRpc.mock.calls[1]);
  expect(track).toHaveBeenLastCalledWith('scan_confirmed', { item_count: 1 });
});
