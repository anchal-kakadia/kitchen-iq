import { toggleSelection } from '../src/features/onboarding/selection';

describe('toggleSelection', () => {
  it('adds a value that has not been selected', () => {
    expect(toggleSelection(['Decide what to cook'], 'Spend more intentionally')).toEqual([
      'Decide what to cook',
      'Spend more intentionally',
    ]);
  });

  it('removes a value that is already selected', () => {
    expect(toggleSelection(['Decide what to cook'], 'Decide what to cook')).toEqual([]);
  });
});
