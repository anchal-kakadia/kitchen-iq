export const PANTRY_CATEGORIES = [
  'Vegetables',
  'Fruit',
  'Dairy',
  'Meat & seafood',
  'Grains',
  'Pantry staples',
  'Frozen',
  'Beverages',
  'Snacks',
  'Other',
] as const;

export type PantryCategory = (typeof PANTRY_CATEGORIES)[number];
export type ExpirySource = 'printed_label' | 'user_entered' | 'ai_inferred' | 'default_rule';
export type PantryStatus = 'active' | 'consumed' | 'discarded';

export type PantryItem = {
  addedOn: string;
  category: PantryCategory;
  expiryDate: string | null;
  expirySource: ExpirySource | null;
  expiryAssumption?: string | null;
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  status: PantryStatus;
};

export type PantryInput = Pick<PantryItem, 'name' | 'category' | 'expiryDate'> & {
  quantity?: number | null;
  unit?: string | null;
  expirySource?: ExpirySource | null;
  expiryAssumption?: string | null;
};

export const CATEGORY_CODES: Record<PantryCategory, string> = {
  Vegetables: 'vegetables', Fruit: 'fruit', Dairy: 'dairy', 'Meat & seafood': 'meat_seafood',
  Grains: 'grains', 'Pantry staples': 'pantry_staples', Frozen: 'frozen', Beverages: 'beverages',
  Snacks: 'snacks', Other: 'other',
};
export const EXPIRY_LABELS: Record<ExpirySource, string> = {
  printed_label: 'Printed label · confirmed by you', user_entered: 'You entered this',
  ai_inferred: 'Estimated · AI suggestion', default_rule: 'Estimated · freshness rule',
};

export function validatePantryInput(input: PantryInput) {
  if (!input.name.trim() || input.name.trim().length > 160) throw new Error('Enter an item name of 1–160 characters.');
  if (!PANTRY_CATEGORIES.includes(input.category)) throw new Error('Choose a valid category.');
  if (input.expiryDate && !isValidDateInput(input.expiryDate)) throw new Error('Use a real date in YYYY-MM-DD format.');
  if (input.quantity != null && (!Number.isFinite(input.quantity) || input.quantity <= 0 || input.quantity >= 100000000)) throw new Error('Quantity must be a positive number below 100,000,000.');
  if (input.unit && input.unit.trim().length > 32) throw new Error('Use a unit of at most 32 characters.');
}

export type ExpiryState = 'expired' | 'use-soon' | 'fresh' | 'undated';
export function getExpiryState(expiryDate: string | null, today = getLocalDateString()): ExpiryState {
  if (!expiryDate) return 'undated';
  // Calendar arithmetic avoids 23/25-hour daylight-saving days.
  const days = Math.round((Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return days < 0 ? 'expired' : days <= 3 ? 'use-soon' : 'fresh';
}

export function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function isValidDateInput(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00`);

  return !Number.isNaN(date.getTime()) && getLocalDateString(date) === value;
}
