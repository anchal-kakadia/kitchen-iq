import type { CookingTimeRange } from './preferences';

export const DIETS = ['Vegetarian', 'Vegan', 'Pescatarian', 'Halal', 'Kosher', 'Gluten-free'] as const;
export const ALLERGENS = ['Milk', 'Eggs', 'Fish', 'Shellfish', 'Tree nuts', 'Peanuts', 'Wheat', 'Soy', 'Sesame'] as const;
export const AGE_GROUPS = ['Child', 'Teen', 'Adult', 'Older adult'] as const;
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type HouseholdPerson = {
  name: string;
  ageGroup: typeof AGE_GROUPS[number];
  allergens: string[];
  dietaryPatterns: string[];
  notes: string;
};
export type OnboardingProfile = {
  customCuisine: string; goals: string[]; cuisines: string[]; prepTime: CookingTimeRange;
  dietaryPatterns: string[]; bodyGoals: string; budgetWeekly: number | null;
  cheatDays: string[]; members: HouseholdPerson[];
};
export const EMPTY_PROFILE: OnboardingProfile = {
  customCuisine: '', goals: [], cuisines: [], prepTime: { minimumMinutes: 30, maximumMinutes: 60 },
  dietaryPatterns: [], bodyGoals: '', budgetWeekly: null, cheatDays: [],
  members: [{ name: 'Me', ageGroup: 'Adult', allergens: [], dietaryPatterns: [], notes: '' }],
};

export function validateProfile(profile: OnboardingProfile) {
  if (!profile.cuisines.some((cuisine) => cuisine !== 'Other') && !profile.customCuisine.trim()) throw new Error('Choose at least one cuisine.');
  if (!profile.members.length || profile.members.length > 20) throw new Error('Add between 1 and 20 household members.');
  for (const member of profile.members) {
    if (!member.name.trim() || member.name.length > 80) throw new Error('Give each member a name of 1–80 characters.');
    if (!AGE_GROUPS.includes(member.ageGroup)) throw new Error('Choose an age group for each member.');
    if (member.notes.length > 500) throw new Error('Keep dietary notes under 500 characters.');
  }
  if (profile.budgetWeekly !== null && (!Number.isFinite(profile.budgetWeekly) || profile.budgetWeekly < 0 || profile.budgetWeekly > 100000)) throw new Error('Enter a weekly budget between 0 and 100,000.');
  if (!Number.isInteger(profile.prepTime.minimumMinutes) || !Number.isInteger(profile.prepTime.maximumMinutes) || profile.prepTime.minimumMinutes < 15 || profile.prepTime.maximumMinutes > 180 || profile.prepTime.minimumMinutes > profile.prepTime.maximumMinutes) throw new Error('Choose a cooking time between 15 and 180 minutes.');
}

export function parseProfile(value: unknown): OnboardingProfile {
  const object = (input: unknown): input is Record<string, unknown> => typeof input === 'object' && input !== null && !Array.isArray(input);
  const strings = (input: unknown): input is string[] => Array.isArray(input) && input.length <= 50 && input.every((entry) => typeof entry === 'string' && entry.length <= 200);
  if (!object(value) || typeof value.customCuisine !== 'string' || typeof value.bodyGoals !== 'string'
    || !strings(value.goals) || !strings(value.cuisines) || !strings(value.dietaryPatterns) || !strings(value.cheatDays)
    || !object(value.prepTime) || typeof value.prepTime.minimumMinutes !== 'number' || typeof value.prepTime.maximumMinutes !== 'number'
    || (value.budgetWeekly !== null && typeof value.budgetWeekly !== 'number') || !Array.isArray(value.members)
    || !value.members.every((member) => object(member) && typeof member.name === 'string' && typeof member.ageGroup === 'string'
      && typeof member.notes === 'string' && strings(member.allergens) && strings(member.dietaryPatterns))) {
    throw new Error('Household preferences have an unsupported format.');
  }
  const profile = value as OnboardingProfile;
  validateProfile(profile);
  return profile;
}
