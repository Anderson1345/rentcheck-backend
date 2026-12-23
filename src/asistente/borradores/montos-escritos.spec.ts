import { montosEscritos } from './montos-escritos';

const de = (t: string) => [...montosEscritos(t)];

describe('montosEscritos: lo que la persona escribió, por su valor', () => {
  it.each([
    ['por 1.200.000 desde enero', [1_200_000]],
    ['por $1.200.000', [1_200_000]],
    ['por 1200000', [1_200_000]],
    ["por 1'200.000", [1_200_000]],
    ['por 1,200,000', [1_200_000]],
    ['por 1.200.000,00 pesos', [1_200_000]],
    ['por 1 millón 200 mil', [1_200_000]],
    ['por un millón doscientos mil pesos', [1_200_000]],
    ['por UN MILLON DOSCIENTOS MIL', [1_200_000]],
    ['por un millón doscientos', [1_200_000]],
    ['por 1 millón 200', [1_200_000]],
    ['por 1 millón 200.000', [1_200_000]],
    ['por 1,2 millones', [1_200_000]],
    ['un millón y medio', [1_500_000]],
    ['medio millón', [500_000]],
    ['ochocientos cincuenta mil', [850_000]],
    ['treinta y cinco mil', [35_000]],
    ['800mil', [800_000]],
    ['dos millones cuatrocientos veintiún mil quinientos', [2_421_500]],
    ['no 900.000, mejor 1.200.000', [900_000, 1_200_000]],
  ])('%s', (texto, esperado) => {
    expect(de(texto)).toEqual(esperado);
  });

  it('una parte de un monto no es otro monto', () => {
    const montos = montosEscritos('un millón 200 mil');
    expect(montos.has(200_000)).toBe(false);
    expect(montos.has(1_000_000)).toBe(false);
  });

  it.each([
    'el 302 desde el 1 de enero, un año, paga el 5',
    'desde 2027-01-01',
    'en enero de 2027',
    'un millón de gracias'.replace('un millón', 'mil'),
    '',
  ])('no hay montos en «%s»', (texto) => {
    expect(de(texto)).toEqual([]);
  });
});
