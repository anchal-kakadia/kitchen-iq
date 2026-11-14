import { canRetake, confirmedRows, parseScanResponse } from '../src/features/scans/scan-types';

const candidate = { name: 'Spinach', category: 'vegetables', quantity: 1, unit: 'bag', confidence: 0.7,
  needs_review: false, expiry_date: '2026-11-01', expiry_source: 'ai_inferred', expiry_assumption: 'refrigerated after purchase' };
const response = { schema_version: '1', result: { items: [candidate, { ...candidate, name: 'Rice', category: 'grains' }], retake_recommended: false, retake_reason: null } };

test('allows exactly two retakes after the original capture', () => {
  expect(canRetake(1)).toBe(true); expect(canRetake(2)).toBe(true); expect(canRetake(3)).toBe(false);
});

test('keeps multi-item candidates editable and flags low confidence', () => {
  const result = parseScanResponse(response);
  expect(result.candidates).toHaveLength(2);
  expect(result.candidates[0]).toMatchObject({ category: 'Vegetables', needsReview: true, expirySource: 'ai_inferred' });
  const rows = confirmedRows(result.candidates.map((item, index) => index === 0 ? { ...item, name: 'Baby spinach', quantity: 2 } : { ...item, selected: false }));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ name: 'Baby spinach', quantity: 2, expiry_source: 'ai_inferred', expiry_assumption: 'refrigerated after purchase' });
});

test('rejects malformed or unsupported model output before displaying it', () => {
  expect(() => parseScanResponse({ ...response, schema_version: '2' })).toThrow('Unsupported');
  expect(() => parseScanResponse({ ...response, result: { ...response.result, items: [{ ...candidate, expiry_assumption: null }] } })).toThrow('Invalid');
  expect(() => parseScanResponse({ ...response, result: { ...response.result, items: [{ ...candidate, confidence: NaN }] } })).toThrow('Invalid');
});

test('requires selected valid items and preserves user-edited date provenance', () => {
  const { candidates } = parseScanResponse(response);
  expect(() => confirmedRows(candidates.map((item) => ({ ...item, selected: false })))).toThrow('Select');
  expect(() => confirmedRows([{ ...candidates[0], name: ' ' }])).toThrow('name');
  expect(confirmedRows([{ ...candidates[0], expiryDate: '2026-11-05', expirySource: 'user_entered', expiryAssumption: null }])[0]).toMatchObject({ expiry_source: 'user_entered', expiry_assumption: null });
});
