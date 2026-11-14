import { render } from '@testing-library/react-native';

import HomeScreen from '../src/app/index';

describe('HomeScreen', () => {
  it('introduces KitchenIQ and its purpose', async () => {
    const { getByText } = await render(<HomeScreen />);

    expect(getByText('KITCHENIQ')).toBeTruthy();
    expect(getByText('Your kitchen, simplified.')).toBeTruthy();
    expect(getByText(/Turn every grocery run/)).toBeTruthy();
    expect(getByText('Get started')).toBeTruthy();
  });
});
