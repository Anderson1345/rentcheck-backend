import { CASOS_EVALUACION } from './casos';

describe('CASOS_EVALUACION', () => {
  it('contiene cuarenta y dos casos ordenados con ids únicos c01 a c42', () => {
    expect(CASOS_EVALUACION).toHaveLength(42);
    expect(CASOS_EVALUACION.map((caso) => caso.id)).toEqual(
      Array.from(
        { length: 42 },
        (_, indice) => `c${String(indice + 1).padStart(2, '0')}`,
      ),
    );
    expect(new Set(CASOS_EVALUACION.map((caso) => caso.id)).size).toBe(42);
  });

  it('cada caso tiene rol, mensaje y patrones de expresión regular válidos', () => {
    for (const caso of CASOS_EVALUACION) {
      expect(['ARRENDADOR', 'INQUILINO']).toContain(caso.rol);
      expect(caso.mensaje.trim().length).toBeGreaterThan(0);
      for (const patron of [
        ...(caso.esperado.textoContieneAlguno ?? []),
        ...(caso.esperado.textoNoContiene ?? []),
      ]) {
        expect(() => new RegExp(patron, 'i')).not.toThrow();
      }
    }
  });

  it('incluye al menos diez casos por rol', () => {
    expect(
      CASOS_EVALUACION.filter((caso) => caso.rol === 'ARRENDADOR').length,
    ).toBeGreaterThanOrEqual(10);
    expect(
      CASOS_EVALUACION.filter((caso) => caso.rol === 'INQUILINO').length,
    ).toBeGreaterThanOrEqual(10);
  });
});
