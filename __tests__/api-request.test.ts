import { apiRequest } from '@/lib/api';

const mockSession = jest.fn();
jest.mock('@/lib/supabase', () => ({ getSupabaseClient: () => ({ auth: { getSession: mockSession } }) }));
const originalURL = process.env.EXPO_PUBLIC_API_URL;
const originalFetch = globalThis.fetch;
const request = jest.fn();

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_URL = 'https://api.example.org/';
  globalThis.fetch = request.mockReset();
  mockSession.mockReset().mockResolvedValue({ data: { session: { access_token: 'sample' } } });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalURL === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = originalURL;
  jest.useRealTimers();
});

test('rejects an insecure remote endpoint before reading the session', async () => {
  process.env.EXPO_PUBLIC_API_URL = 'http://api.example.org';
  await expect(apiRequest('/test')).rejects.toThrow(/not configured/);
  expect(mockSession).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test('does not send requests after sign-out', async () => {
  mockSession.mockResolvedValueOnce({ data: { session: null } });
  await expect(apiRequest('/test')).rejects.toThrow(/sign in again/);
  expect(request).not.toHaveBeenCalled();
});

test('serializes authenticated requests and skips parsing empty responses', async () => {
  request.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: 7 }) })
    .mockResolvedValueOnce({ ok: true, status: 204 });
  await expect(apiRequest('/items', { method: 'POST', body: { count: 2 } })).resolves.toEqual({ id: 7 });
  expect(request).toHaveBeenCalledWith('https://api.example.org/items', expect.objectContaining({
    method: 'POST', body: '{"count":2}', headers: { Authorization: 'Bearer sample', 'Content-Type': 'application/json' },
  }));
  await expect(apiRequest('/items/7', { method: 'DELETE' })).resolves.toBeUndefined();
});

test.each([
  [401, /session expired/], [409, /retry limit/], [429, /usage limit/],
  [503, /features are paused/], [500, /edits are retained/],
] as const)('maps HTTP %i to actionable feedback and clears the deadline', async (status, message) => {
  jest.useFakeTimers();
  request.mockResolvedValueOnce({ ok: false, status });
  await expect(apiRequest('/test')).rejects.toThrow(message);
  expect(jest.getTimerCount()).toBe(0);
});
