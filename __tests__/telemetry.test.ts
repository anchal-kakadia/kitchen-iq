import * as Sentry from '@sentry/react-native';
import { reportFailure } from '@/lib/telemetry';

test('failure reporting removes raw household/provider text', () => {
  reportFailure('scan', new Error('private household data and token'));
  const [error, context] = (Sentry.captureException as jest.Mock).mock.calls.at(-1);
  expect(error.message).toBe('scan_failed');
  expect(error.stack).not.toContain('private household data and token');
  expect(context).toEqual({ tags: { operation: 'scan' } });
});
