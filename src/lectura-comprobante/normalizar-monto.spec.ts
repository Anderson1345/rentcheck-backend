import { normalizarMontoCop } from './normalizar-monto';

describe('normalizarMontoCop', () => {
  it.each([
    ['$1.250.000', 125_000_000],
    ['1.250.000,00', 125_000_000],
    ['1250000', 125_000_000],
    ['$ 1.250.000 COP', 125_000_000],
    ['1,250,000.00', 125_000_000],
    ['COP $ 125,50', 12_550],
  ])('normaliza %s a centavos enteros', (entrada, esperado) => {
    expect(normalizarMontoCop(entrada)).toBe(esperado);
    expect(Number.isInteger(normalizarMontoCop(entrada))).toBe(true);
  });

  it.each(['', 'basura', '$1.25.00', '1.234,567', '-500', '1,250,00.00'])(
    'rechaza el valor mal formado %s',
    (entrada) => {
      expect(normalizarMontoCop(entrada)).toBeNull();
    },
  );
});
