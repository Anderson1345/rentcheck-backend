import type { RespuestaTopeCanon } from '../tope-canon/resolver-tope-unidad';
import { estimarCanon } from './estimar-canon';
import type { EntradaEstimacion, Caracteristicas } from './tipos';

const SIN_TOPE: RespuestaTopeCanon = {
  aplica: true,
  tope_centavos: null,
  base: null,
  motivo_sin_tope: 'SIN_AVALUO',
  avaluo_anio: null,
  advertencias: [],
};

const conTope = (
  tope_centavos: number,
  avaluo_anio = 2026,
): RespuestaTopeCanon => ({
  aplica: true,
  tope_centavos,
  base: 'DOS_VECES_AVALUO',
  motivo_sin_tope: null,
  avaluo_anio,
  advertencias: [],
});

const comparable = (
  canon_centavos: number,
  origen: 'PROPIO' | 'DECLARADO' = 'PROPIO',
  area_m2: number | null = null,
) => ({ canon_centavos, origen, area_m2 });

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

describe('estimarCanon: anclas, confianza y rango', () => {
  it('sin comparables devuelve el tope real, sin inventar monto ni ajustes', () => {
    const tope = conTope(80_000_000);
    expect(
      estimarCanon(entrada({ tope, caracteristicas: { amoblado: 'SI' } })),
    ).toEqual({
      version_reglas: '2026.12-1',
      rango: null,
      sugerido_centavos: null,
      tope_legal: tope,
      confianza: 'SIN_DATOS',
      anclas: [],
      ajustes: [],
      advertencias: ['ES_ESTIMACION_NO_AVALUO'],
    });
  });

  it('un declarado sin área: mediana de canon y confianza BAJA, ±18%', () => {
    const r = estimarCanon(
      entrada({ comparables: [comparable(100_000_000, 'DECLARADO')] }),
    );
    expect(r).toMatchObject({
      sugerido_centavos: 100_000_000,
      rango: { minimo_centavos: 82_000_000, maximo_centavos: 118_000_000 },
      confianza: 'BAJA',
      anclas: [{ origen: 'DECLARADO', cantidad: 1, peso: 1 }],
      advertencias: ['ES_ESTIMACION_NO_AVALUO', 'COMPARABLES_DECLARADOS'],
    });
  });

  it('un propio da confianza MEDIA y ±12%', () => {
    const r = estimarCanon(entrada({ comparables: [comparable(100_000_000)] }));
    expect(r.confianza).toBe('MEDIA');
    expect(r.rango).toEqual({
      minimo_centavos: 88_000_000,
      maximo_centavos: 112_000_000,
    });
  });

  it('tres comparables con área y orígenes mezclados: anclas separadas y pesos iguales', () => {
    const r = estimarCanon(
      entrada({
        area_m2: 50,
        comparables: [
          comparable(80_000_000, 'PROPIO', 40),
          comparable(120_000_000, 'PROPIO', 60),
          comparable(200_000_000, 'DECLARADO', 50),
        ],
        tope: conTope(300_000_000),
      }),
    );
    expect(r).toMatchObject({
      sugerido_centavos: 150_000_000,
      rango: { minimo_centavos: 138_000_000, maximo_centavos: 162_000_000 },
      confianza: 'ALTA',
      anclas: [
        { origen: 'PROPIO', cantidad: 2, peso: 0.5 },
        { origen: 'DECLARADO', cantidad: 1, peso: 0.5 },
      ],
    });
  });

  it('cinco comparables sin área: mediana y no promedio de extremos', () => {
    const comparables = [900, 80, 140, 50, 100].map((n) =>
      comparable(n * 1_000_000),
    );
    expect(estimarCanon(entrada({ comparables }))).toMatchObject({
      sugerido_centavos: 100_000_000,
      confianza: 'MEDIA',
      anclas: [{ origen: 'PROPIO', cantidad: 5, peso: 1 }],
    });
  });

  it('usa solo los que tienen área dentro de un origen y permite área decimal', () => {
    const r = estimarCanon(
      entrada({
        area_m2: 50.5,
        comparables: [
          comparable(81_000_000, 'PROPIO', 40.5),
          comparable(120_000_000, 'PROPIO', 60),
          comparable(900_000_000),
          comparable(99_000_000, 'DECLARADO'),
        ],
      }),
    );
    // Propios: 2.000.000 centavos/m² × 50,5 = 101.000.000; declarado: 99.000.000.
    expect(r.sugerido_centavos).toBe(100_000_000);
    expect(r.anclas).toEqual([
      { origen: 'PROPIO', cantidad: 3, peso: 0.5 },
      { origen: 'DECLARADO', cantidad: 1, peso: 0.5 },
    ]);
  });

  it('sin área de la unidad usa la mediana de canon, incluso si los comparables tienen área', () => {
    expect(
      estimarCanon(
        entrada({
          comparables: [
            comparable(80_000_000, 'PROPIO', 80),
            comparable(120_000_000, 'PROPIO', 40),
          ],
        }),
      ).sugerido_centavos,
    ).toBe(100_000_000);
  });

  it.each([
    { area_m2: null, avaluo_anio: 2026, origen: 'PROPIO' },
    { area_m2: 50, avaluo_anio: 2025, origen: 'PROPIO' },
    { area_m2: 50, avaluo_anio: 2026, origen: 'DECLARADO' },
  ] as const)(
    'confianza MEDIA si falta una condición de ALTA (%j)',
    ({ area_m2, avaluo_anio, origen }) => {
      expect(
        estimarCanon(
          entrada({
            area_m2,
            tope: conTope(300_000_000, avaluo_anio),
            comparables: Array.from({ length: 3 }, () =>
              comparable(100_000_000, origen, 50),
            ),
          }),
        ).confianza,
      ).toBe('MEDIA');
    },
  );

  it('dos declarados también dan confianza MEDIA', () => {
    expect(
      estimarCanon(
        entrada({
          comparables: [
            comparable(80_000_000, 'DECLARADO'),
            comparable(120_000_000, 'DECLARADO'),
          ],
        }),
      ).confianza,
    ).toBe('MEDIA');
  });
});

describe('estimarCanon: ajustes versionados', () => {
  it.each<[Partial<Caracteristicas>, number]>([
    [{ parqueadero: 'DESCUBIERTO' }, 3],
    [{ parqueadero: 'CUBIERTO' }, 5],
    [{ amoblado: 'PARCIAL' }, 4],
    [{ amoblado: 'SI' }, 10],
    [{ estado: 'REMODELADO' }, 5],
    [{ estado: 'A_REMODELAR' }, -8],
    [{ piso: 4, ascensor: 'NO' }, -4],
    [{ piso: 5, ascensor: 'SI' }, 0],
    [{ piso: 4, ascensor: 'NO_DICE' }, 0],
    [{ piso: 3, ascensor: 'NO' }, 0],
    [{ transporte_cercano: 'SI' }, 2],
    [{ zonas_comunes: ['GIMNASIO'] }, 1],
    [
      {
        zonas_comunes: ['GIMNASIO', 'PISCINA', 'PARQUE', 'SALON', 'VIGILANCIA'],
      },
      3,
    ],
    [{ zonas_comunes: ['PISCINA', 'PISCINA'] }, 1],
    [{ parqueadero: 'NO_DICE', amoblado: 'NO_DICE', estado: 'NORMAL' }, 0],
  ])('ajustes individuales %j: %i%%', (caracteristicas, porcentaje) => {
    const r = estimarCanon(
      entrada({ comparables: [comparable(100_000_000)], caracteristicas }),
    );
    expect(r.sugerido_centavos).toBe((100 + porcentaje) * 1_000_000);
    expect(r.ajustes.reduce((total, a) => total + a.porcentaje, 0)).toBe(
      porcentaje,
    );
  });

  it('limita el total a +20% aunque el detalle sume 25%', () => {
    const r = estimarCanon(
      entrada({
        comparables: [comparable(100_000_000)],
        caracteristicas: {
          parqueadero: 'CUBIERTO',
          amoblado: 'SI',
          estado: 'REMODELADO',
          transporte_cercano: 'SI',
          zonas_comunes: ['PISCINA', 'PARQUE', 'SALON'],
        },
      }),
    );
    expect(r.ajustes.reduce((total, a) => total + a.porcentaje, 0)).toBe(25);
    expect(r.sugerido_centavos).toBe(120_000_000);
  });

  it('combina ajustes negativos y positivos y avisa de administración y servicios sin ajustarlos', () => {
    const r = estimarCanon(
      entrada({
        comparables: [comparable(100_000_000)],
        caracteristicas: {
          estado: 'A_REMODELAR',
          piso: 5,
          ascensor: 'NO',
          transporte_cercano: 'SI',
          incluye_administracion: 'SI',
          incluye_servicios: 'SI',
        },
      }),
    );
    expect(r.sugerido_centavos).toBe(90_000_000);
    expect(r.advertencias).toEqual([
      'ES_ESTIMACION_NO_AVALUO',
      'INCLUYE_ADMINISTRACION',
      'INCLUYE_SERVICIOS',
    ]);
  });
});

describe('estimarCanon: tope y redondeo', () => {
  it('redondea al múltiplo de $10.000 más cercano', () => {
    const r = estimarCanon(entrada({ comparables: [comparable(100_500_000)] }));
    expect(r.sugerido_centavos).toBe(101_000_000);
    expect(r.rango).toEqual({
      minimo_centavos: 88_000_000,
      maximo_centavos: 113_000_000,
    });
  });

  it('si solo el máximo excede el tope, lo redondea hacia abajo', () => {
    const r = estimarCanon(
      entrada({
        comparables: [comparable(100_000_000)],
        tope: conTope(110_500_000),
      }),
    );
    expect(r.sugerido_centavos).toBe(100_000_000);
    expect(r.rango).toEqual({
      minimo_centavos: 88_000_000,
      maximo_centavos: 110_000_000,
    });
    expect(r.advertencias).toContain('AJUSTADO_AL_TOPE_LEGAL');
  });

  it('si el tope está por debajo del ancla y del mínimo, limita las tres cifras', () => {
    const r = estimarCanon(
      entrada({
        comparables: [comparable(100_000_000)],
        tope: conTope(80_999_900),
      }),
    );
    expect(r.sugerido_centavos).toBe(80_000_000);
    expect(r.rango).toEqual({
      minimo_centavos: 80_000_000,
      maximo_centavos: 80_000_000,
    });
    expect(r.advertencias).toContain('AJUSTADO_AL_TOPE_LEGAL');
  });

  it('local comercial: no aplica tope legal', () => {
    const tope: RespuestaTopeCanon = {
      ...SIN_TOPE,
      aplica: false,
      motivo_sin_tope: 'NO_APLICA',
    };
    const r = estimarCanon(
      entrada({ comparables: [comparable(100_000_000)], tope }),
    );
    expect(r.tope_legal).toEqual(tope);
    expect(r.rango?.maximo_centavos).toBe(112_000_000);
    expect(r.advertencias).not.toContain('AJUSTADO_AL_TOPE_LEGAL');
  });

  it('tope positivo menor que $10.000: usa centavos enteros sin exceder el tope', () => {
    const r = estimarCanon(
      entrada({
        comparables: [comparable(100_000_000)],
        tope: conTope(500_000),
      }),
    );
    expect(r.sugerido_centavos).toBe(500_000);
    expect(r.rango).toEqual({
      minimo_centavos: 500_000,
      maximo_centavos: 500_000,
    });
    expect(r.advertencias).toContain('AJUSTADO_AL_TOPE_LEGAL');
  });

  it('tope cero: no existe un canon positivo permitido; no se devuelve cero', () => {
    const r = estimarCanon(
      entrada({ comparables: [comparable(100_000_000)], tope: conTope(0) }),
    );
    expect(r.sugerido_centavos).toBeNull();
    expect(r.rango).toBeNull();
    expect(r.confianza).toBe('MEDIA');
    expect(r.advertencias).toContain('AJUSTADO_AL_TOPE_LEGAL');
  });

  it('un canon pequeño sin tope mantiene un monto positivo redondeado', () => {
    const r = estimarCanon(entrada({ comparables: [comparable(100)] }));
    expect(r.sugerido_centavos).toBe(1_000_000);
    expect(r.rango).toEqual({
      minimo_centavos: 1_000_000,
      maximo_centavos: 1_000_000,
    });
  });

  it.each([0, -1, 10.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rechaza el canon inválido %s',
    (canon) => {
      expect(() =>
        estimarCanon(entrada({ comparables: [comparable(canon)] })),
      ).toThrow(/canon_centavos/);
    },
  );

  it.each([0, -1, NaN, Infinity])('rechaza el área inválida %s', (area) => {
    expect(() =>
      estimarCanon(
        entrada({ comparables: [comparable(100_000_000, 'PROPIO', area)] }),
      ),
    ).toThrow(/area_m2/);
    expect(() => estimarCanon(entrada({ area_m2: area }))).toThrow(/area_m2/);
  });

  it('1000 entradas generadas con semilla fija conservan enteros positivos, orden y tope', () => {
    let semilla = 0x20261201;
    const aleatorio = () => {
      semilla = (Math.imul(1664525, semilla) + 1013904223) >>> 0;
      return semilla / 0x1_0000_0000;
    };
    for (let i = 0; i < 1000; i++) {
      const cantidad = 1 + Math.floor(aleatorio() * 5);
      const tope = conTope(100 + Math.floor(aleatorio() * 400_000_000));
      const comparables = Array.from({ length: cantidad }, () =>
        comparable(
          1 + Math.floor(aleatorio() * 500_000_000),
          aleatorio() < 0.5 ? 'PROPIO' : 'DECLARADO',
          aleatorio() < 0.3 ? null : 10 + aleatorio() * 200,
        ),
      );
      const r = estimarCanon(
        entrada({
          tope,
          comparables,
          area_m2: aleatorio() < 0.3 ? null : 10 + aleatorio() * 200,
          caracteristicas: {
            estado: aleatorio() < 0.5 ? 'A_REMODELAR' : 'REMODELADO',
            amoblado: 'SI',
          },
        }),
      );
      const valores = [
        r.rango!.minimo_centavos,
        r.sugerido_centavos!,
        r.rango!.maximo_centavos,
      ];
      for (const valor of valores) {
        expect(Number.isSafeInteger(valor)).toBe(true);
        expect(valor).toBeGreaterThan(0);
      }
      expect(valores[0]).toBeLessThanOrEqual(valores[1]);
      expect(valores[1]).toBeLessThanOrEqual(valores[2]);
      expect(valores[2]).toBeLessThanOrEqual(tope.tope_centavos!);
    }
  });
});
