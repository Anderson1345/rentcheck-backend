import type { RespuestaTopeCanon } from '../tope-canon/resolver-tope-unidad';
import { estimarCanon } from './estimar-canon';
import { explicarEstimacion } from './explicar-estimacion';
import type { EntradaEstimacion } from './tipos';

const SIN_TOPE: RespuestaTopeCanon = {
  aplica: true,
  tope_centavos: null,
  base: null,
  motivo_sin_tope: 'SIN_AVALUO',
  avaluo_anio: null,
  advertencias: [],
};

const conTope = (tope_centavos: number): RespuestaTopeCanon => ({
  aplica: true,
  tope_centavos,
  base: 'DOS_VECES_AVALUO',
  motivo_sin_tope: null,
  avaluo_anio: 2026,
  advertencias: [],
});

const entrada = (
  extra: Partial<EntradaEstimacion> = {},
): EntradaEstimacion => ({
  area_m2: null,
  comparables: [],
  caracteristicas: {},
  tope: SIN_TOPE,
  anio_actual: 2026,
  ...extra,
});

describe('explicarEstimacion', () => {
  const propio = {
    origen: 'PROPIO' as const,
    canon_centavos: 100_000_000,
    area_m2: 50,
  };
  const declarado = {
    origen: 'DECLARADO' as const,
    canon_centavos: 200_000_000,
    area_m2: 50,
  };

  it('ALTA: monto y rango formateados, origen combinado, subidas y bajadas, tope no vinculante', () => {
    const texto = explicarEstimacion(
      estimarCanon(
        entrada({
          area_m2: 50,
          comparables: [propio, propio, declarado],
          caracteristicas: { parqueadero: 'CUBIERTO', estado: 'A_REMODELAR' },
          tope: conTope(300_000_000),
        }),
      ),
    );
    expect(texto).toContain('$1.460.000');
    expect(texto).toContain('$1.340.000');
    expect(texto).toContain('$1.570.000');
    expect(texto).toContain('2 comparables propios');
    expect(texto).toContain('1 comparable declarado');
    expect(texto).toContain('igual peso');
    expect(texto).toMatch(/Sube por parqueadero cubierto/);
    expect(texto).toMatch(/Baja por .*remodelar/);
    expect(texto).toContain('tope legal');
    expect(texto).toContain('$3.000.000');
    expect(texto).toContain('Confianza alta');
    expect(texto).toContain('más comparables');
  });

  it('MEDIA: referencias propias y dato para mejorar la confianza si no hay tope', () => {
    const texto = explicarEstimacion(
      estimarCanon(entrada({ comparables: [propio] })),
    );
    expect(texto).toContain('$1.000.000');
    expect(texto).toContain('1 comparable propio');
    expect(texto).toContain('Confianza media');
    expect(texto).toContain('más comparables');
    expect(texto).toContain('No hay tope legal calculado');
    expect(texto).toContain('Sin ajustes');
  });

  it('MEDIA con suficientes referencias propias: indica área y avalúo catastral', () => {
    const texto = explicarEstimacion(
      estimarCanon(entrada({ comparables: [propio, propio, propio] })),
    );
    expect(texto).toContain('Confianza media');
    expect(texto).toContain('área');
    expect(texto).toContain('avalúo catastral');
  });

  it('BAJA: una referencia declarada, sugiere obtener propias y avisa los conceptos incluidos', () => {
    const texto = explicarEstimacion(
      estimarCanon(
        entrada({
          comparables: [declarado],
          caracteristicas: {
            incluye_administracion: 'SI',
            incluye_servicios: 'SI',
          },
        }),
      ),
    );
    expect(texto).toContain('Confianza baja');
    expect(texto).toContain('1 comparable declarado');
    expect(texto).toContain('comparables propios');
    expect(texto).toContain('administración');
    expect(texto).toContain('servicios');
  });

  it.each([SIN_TOPE, conTope(80_000_000)])(
    'SIN_DATOS conserva el tope sin inventar una estimación (%j)',
    (tope) => {
      const texto = explicarEstimacion(estimarCanon(entrada({ tope })));
      expect(texto).toContain('Sin comparables');
      expect(texto).toContain('Agrega comparables');
      expect(texto).not.toContain('Estimación mensual de');
      if (tope.tope_centavos !== null) expect(texto).toContain('$800.000');
      else expect(texto).toContain('No hay tope legal calculado');
    },
  );

  it('si el tope limita el rango y el sugerido, lo dice y copia la cifra legal real', () => {
    const texto = explicarEstimacion(
      estimarCanon(
        entrada({
          comparables: [propio],
          tope: conTope(80_999_900),
        }),
      ),
    );
    expect(texto).toContain('$800.000');
    expect(texto).toContain('$809.999');
    expect(texto).toMatch(/ajustó al tope legal/i);
  });

  it('local comercial: no aplica el tope; sigue ofreciendo estimación con los comparables', () => {
    const tope: RespuestaTopeCanon = {
      ...SIN_TOPE,
      aplica: false,
      motivo_sin_tope: 'NO_APLICA',
    };
    const texto = explicarEstimacion(
      estimarCanon(
        entrada({
          comparables: [propio],
          tope,
        }),
      ),
    );
    expect(texto).toContain('$1.000.000');
    expect(texto).toContain('El tope legal no aplica a esta unidad');
  });

  it('tope cero: explica que no se puede sugerir un monto positivo', () => {
    const texto = explicarEstimacion(
      estimarCanon(entrada({ comparables: [propio], tope: conTope(0) })),
    );
    expect(texto).toContain('canon positivo');
    expect(texto).toContain('$0');
    expect(texto).not.toContain('Estimación mensual de');
  });

  it('el texto permanece dentro de 600 caracteres con varios ajustes y montos grandes y menciona el límite de ajustes', () => {
    const grande = { ...propio, canon_centavos: 2_000_000_000 };
    const texto = explicarEstimacion(
      estimarCanon(
        entrada({
          area_m2: 50,
          comparables: [grande, grande, { ...grande, origen: 'DECLARADO' }],
          tope: conTope(3_000_000_000),
          caracteristicas: {
            parqueadero: 'CUBIERTO',
            amoblado: 'SI',
            estado: 'REMODELADO',
            zonas_comunes: ['PISCINA', 'GIMNASIO', 'SALON'],
            transporte_cercano: 'SI',
            incluye_administracion: 'SI',
            incluye_servicios: 'SI',
          },
        }),
      ),
    );
    expect(texto.length).toBeLessThanOrEqual(600);
    expect(texto).toContain('20 %');
    expect(texto).toContain('Confianza alta');
    expect(texto).toContain('tope legal');
    expect(texto).not.toMatch(
      /precio justo|tasaci[oó]n|aval[uú]o(?! catastral)/i,
    );
  });
});
