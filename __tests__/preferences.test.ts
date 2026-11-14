import { formatCookingTimeRange, getCuisineSummary, OTHER_CUISINE } from '../src/features/onboarding/preferences';

describe('onboarding preferences', () => {
  it('formats a cooking-time range for the meal-planning handoff', () => {
    expect(formatCookingTimeRange({ minimumMinutes: 30, maximumMinutes: 60 })).toBe('30–60 min');
  });

  it('uses the manual cuisine entry in the preference summary', () => {
    expect(getCuisineSummary(['Indian', OTHER_CUISINE], 'Persian')).toBe('Indian and Persian');
  });
});
