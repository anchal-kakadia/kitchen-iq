// Native telemetry transports are exercised with fakes in unit tests, never real network/timers.
jest.mock('@sentry/react-native', () => ({ init: jest.fn(), captureException: jest.fn(), wrap: (component) => component }));
jest.mock('posthog-react-native', () => ({ __esModule: true, default: jest.fn().mockImplementation(() => ({ capture: jest.fn(), reset: jest.fn() })) }));
