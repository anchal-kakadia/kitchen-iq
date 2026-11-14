import { CATEGORY_CODES, PANTRY_CATEGORIES, isValidDateInput, validatePantryInput, type PantryInput } from '@/features/pantry/pantry-types';

export type ScanCandidate = PantryInput & { key: string; quantityText?: string; selected: boolean; confidence: number; needsReview: boolean; expiryAssumption: string | null };
export type ScanResult = { retakeRecommended: boolean; retakeReason: string | null; candidates: ScanCandidate[] };
export type ScanDraft = {
  taskId: string; scanId: string; attempt: number; photoUri: string; uploaded: boolean; result: ScanResult | null;
};

export function canRetake(attempt: number) { return attempt < 3; }
export function parseScanResponse(value: unknown): ScanResult {
  if (!value || typeof value !== 'object' || !('schema_version' in value) || value.schema_version !== '1' || !('result' in value)) throw new Error('Unsupported scan response.');
  const result = value.result;
  if (!result || typeof result !== 'object' || !('items' in result) || !Array.isArray(result.items) || result.items.length > 50
    || !('retake_recommended' in result) || typeof result.retake_recommended !== 'boolean'
    || !('retake_reason' in result) || (result.retake_reason !== null && typeof result.retake_reason !== 'string')) throw new Error('Invalid scan response.');
  const candidates = result.items.map((item, index): ScanCandidate => {
    if (!item || typeof item !== 'object') throw new Error('Invalid grocery candidate.');
    const category = PANTRY_CATEGORIES.find((label) => CATEGORY_CODES[label] === item.category);
    if (!category || typeof item.name !== 'string' || typeof item.confidence !== 'number' || !Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1
      || typeof item.needs_review !== 'boolean' || (item.quantity !== null && typeof item.quantity !== 'number')
      || (item.unit !== null && typeof item.unit !== 'string')
      || (item.expiry_date !== null && (typeof item.expiry_date !== 'string' || !isValidDateInput(item.expiry_date)))
      || ![null, 'printed_label', 'ai_inferred'].includes(item.expiry_source)
      || (item.expiry_date === null) !== (item.expiry_source === null)
      || (item.expiry_assumption !== null && typeof item.expiry_assumption !== 'string')
      || (item.expiry_source === 'ai_inferred' && !item.expiry_assumption?.trim())) throw new Error('Invalid grocery candidate.');
    const candidate: ScanCandidate = { key: String(index), name: item.name, category, quantity: item.quantity, unit: item.unit,
      expiryDate: item.expiry_date, expirySource: item.expiry_source, expiryAssumption: item.expiry_assumption,
      confidence: item.confidence, needsReview: item.needs_review || item.confidence < 0.8, selected: true };
    validatePantryInput(candidate);
    return candidate;
  });
  return { candidates, retakeRecommended: result.retake_recommended, retakeReason: result.retake_reason };
}

export function confirmedRows(candidates: ScanCandidate[]) {
  const selected = candidates.filter((item) => item.selected);
  if (!selected.length || selected.length > 50) throw new Error('Select between 1 and 50 items to save.');
  return selected.map((item) => {
    const quantity = item.quantityText === undefined ? item.quantity : item.quantityText.trim() ? Number(item.quantityText) : null;
    validatePantryInput({ ...item, quantity });
    if (item.expirySource === 'ai_inferred' && !item.expiryAssumption?.trim()) throw new Error('Estimated dates need a storage assumption.');
    return { name: item.name.trim(), category: CATEGORY_CODES[item.category], quantity: quantity ?? null,
      unit: item.unit?.trim() || null, expiry_date: item.expiryDate, expiry_source: item.expiryDate ? item.expirySource ?? 'user_entered' : null,
      expiry_assumption: item.expirySource === 'ai_inferred' ? item.expiryAssumption : null };
  });
}
