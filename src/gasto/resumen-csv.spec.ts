import { aCsv } from './resumen-csv';

describe('El CSV del año (BK4 J2)', () => {
  const filas = (texto: string) => texto.split('\r\n');

  it('empieza con la marca de UTF-8 y separa con punto y coma', () => {
    expect(
      aCsv([
        ['Mes', 'Árbol'],
        ['enero', 1],
      ]),
    ).toBe('\uFEFFMes;Árbol\r\nenero;1\r\n');
  });

  it.each([
    '=1+1',
    '+57',
    '-pintura',
    '@SUM(A1)',
    '\t=1',
    '\r=1',
    '\n=1',
    '  =1',
    '＝1+1',
    '＋1',
    '－1',
    '＠x',
  ])('protege la celda de texto %j', (texto) => {
    const [, celda] = filas(aCsv([['x'], [texto]]));
    expect(celda.replace(/^"/, '')).toMatch(/^'/);
  });

  it('un número negativo sigue siendo número, y los centavos van con coma', () => {
    expect(filas(aCsv([[-1234, 0, 1234.5, -0.05]]))[0]).toBe(
      '\uFEFF-1234;0;1234,50;-0,05',
    );
  });

  it('escapa comillas, separadores y saltos de línea', () => {
    expect(aCsv([['Dijo "ya"; listo', 'a,b', 'uno\ndos', 'normal']])).toBe(
      '\uFEFF"Dijo ""ya""; listo";"a,b";"uno\ndos";normal\r\n',
    );
    expect(aCsv([['="a";=1']])).toBe('\uFEFF"\'=""a"";=1"\r\n');
  });
});
