import { formatearCop } from './formatear-cop';

describe('formatearCop', () => {
  it.each([
    [0, '$0'],
    [100, '$1'],
    [125000000, '$1.250.000'],
    [-125000000, '-$1.250.000'],
  ])('formatea %i centavos', (centavos, esperado) =>
    expect(formatearCop(centavos)).toBe(esperado),
  );
});
