export const OTHER_CUISINE = 'Other';

export const CUISINE_OPTIONS = [
  'Indian',
  'Pakistani',
  'Bangladeshi',
  'Middle Eastern',
  'Mediterranean',
  'East Asian',
  'Southeast Asian',
  'Italian',
  'Mexican',
  'Latin American',
  'African',
  'Caribbean',
  'American',
  'Open to anything',
  OTHER_CUISINE,
] as const;

export const COOKING_TIME_OPTIONS = [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180] as const;

export type CookingTimeRange = {
  maximumMinutes: number;
  minimumMinutes: number;
};

export function formatCookingTimeRange({ minimumMinutes, maximumMinutes }: CookingTimeRange) {
  return `${minimumMinutes}–${maximumMinutes} min`;
}

export function getCuisineSummary(cuisines: string[], customCuisine: string) {
  const selectedCuisines = cuisines.filter((cuisine) => cuisine !== OTHER_CUISINE);
  const trimmedCustomCuisine = customCuisine.trim();

  if (trimmedCustomCuisine) {
    selectedCuisines.push(trimmedCustomCuisine);
  }

  return selectedCuisines.slice(0, 2).join(' and ');
}
