import { getLocalDateString, isValidDateInput } from '../src/features/pantry/pantry-types';

describe('pantry item input', () => {
  it('formats the local added-on date without a UTC shift', () => {
    expect(getLocalDateString(new Date(2026, 8, 21))).toBe('2026-09-21');
  });

  it('accepts only real ISO-style expiry dates', () => {
    expect(isValidDateInput('2026-02-28')).toBe(true);
    expect(isValidDateInput('2026-02-30')).toBe(false);
    expect(isValidDateInput('02/28/2026')).toBe(false);
  });
});
