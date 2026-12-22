import { describirHoy } from './fecha-de-hoy';

describe('describirHoy (fecha de Bogotá para el prompt)', () => {
  it('da la fecha en ISO y en español', () => {
    expect(describirHoy(new Date('2026-12-22T15:00:00Z'))).toBe(
      'martes 22 de diciembre de 2026 (2026-12-22)',
    );
  });

  it('después de las 7 p. m. de Bogotá sigue siendo el mismo día (aunque en UTC ya sea mañana)', () => {
    // 22 de diciembre, 8 p. m. en Bogotá.
    expect(describirHoy(new Date('2026-12-23T01:00:00Z'))).toContain(
      '2026-12-22',
    );
  });

  it('el 31 de diciembre a las 11 p. m. no salta de año', () => {
    expect(describirHoy(new Date('2027-01-01T04:00:00Z'))).toBe(
      'jueves 31 de diciembre de 2026 (2026-12-31)',
    );
  });
});
