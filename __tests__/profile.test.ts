import { EMPTY_PROFILE, parseProfile, validateProfile } from '../src/features/onboarding/profile-types';

const profile = { ...EMPTY_PROFILE, cuisines: ['Indian'] };

test('rejects malformed persisted preference data before rendering or filtering recipes', () => {
  expect(() => parseProfile({ ...profile, members: [{ name: 'Me', allergens: null }] })).toThrow('unsupported format');
  expect(() => parseProfile({ ...profile, prepTime: { minimumMinutes: NaN, maximumMinutes: 60 } })).toThrow('cooking time');
  expect(parseProfile(profile)).toEqual(profile);
});

test('allows optional budget and preserves separate member restrictions', () => {
  const next = { ...profile, members: [
    { ...profile.members[0], name: 'One', allergens: ['Milk'] },
    { ...profile.members[0], name: 'Two', allergens: ['Peanuts'] },
  ] };
  expect(() => validateProfile(next)).not.toThrow();
  expect(next.members[0].allergens).toEqual(['Milk']);
  expect(next.members[1].allergens).toEqual(['Peanuts']);
});

test.each([-1, NaN, Infinity, 100001])('rejects invalid budget %s', (budgetWeekly) => {
  expect(() => validateProfile({ ...profile, budgetWeekly })).toThrow('budget');
});

test('requires household members and named people', () => {
  expect(() => validateProfile({ ...profile, members: [] })).toThrow('household members');
  expect(() => validateProfile({ ...profile, members: [{ ...profile.members[0], name: ' ' }] })).toThrow('name');
});
