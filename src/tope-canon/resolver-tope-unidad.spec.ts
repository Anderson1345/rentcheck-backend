import { TipoUnidad, UsoPermitido } from '@prisma/client';
import { EntradaTopeUnidad, resolverTopeUnidad } from './resolver-tope-unidad';

const ANIO = 2026;

function entrada(extra: Partial<EntradaTopeUnidad> = {}): EntradaTopeUnidad {
  return {
    tipo: TipoUnidad.APARTAMENTO,
    uso_permitido: UsoPermitido.RESIDENCIAL,
    unidades_del_inmueble: 1,
    avaluo_catastral_centavos: null,
    avaluo_anio: null,
    valor_comercial_centavos: null,
    ...extra,
  };
}

const resolver = (extra: Partial<EntradaTopeUnidad> = {}) =>
  resolverTopeUnidad(entrada(extra), ANIO);

describe('resolverTopeUnidad: vivienda de una sola unidad', () => {
  it('apartamento único con avalúo $40.000.000 → tope $800.000 (2 × avalúo × 1 %)', () => {
    expect(
      resolver({
        avaluo_catastral_centavos: 4_000_000_000n,
        avaluo_anio: ANIO,
      }),
    ).toEqual({
      aplica: true,
      tope_centavos: 80_000_000,
      base: 'DOS_VECES_AVALUO',
      motivo_sin_tope: null,
      avaluo_anio: ANIO,
      advertencias: [],
    });
  });

  it('una casa única se trata igual que un apartamento', () => {
    expect(
      resolver({
        tipo: TipoUnidad.CASA,
        avaluo_catastral_centavos: 4_000_000_000n,
        avaluo_anio: ANIO,
      }).tope_centavos,
    ).toBe(80_000_000);
  });

  it('con avalúo y un valor comercial MENOR que 2 × avalúo, manda el valor comercial', () => {
    const r = resolver({
      avaluo_catastral_centavos: 4_000_000_000n,
      avaluo_anio: ANIO,
      valor_comercial_centavos: 6_000_000_000n,
    });
    expect(r.base).toBe('VALOR_COMERCIAL_DECLARADO');
    expect(r.tope_centavos).toBe(60_000_000);
    expect(r.advertencias).toEqual([]);
  });

  it('con avalúo y un valor comercial MAYOR que 2 × avalúo, manda 2 × avalúo', () => {
    const r = resolver({
      avaluo_catastral_centavos: 4_000_000_000n,
      avaluo_anio: ANIO,
      valor_comercial_centavos: 9_000_000_000n,
    });
    expect(r.base).toBe('DOS_VECES_AVALUO');
    expect(r.tope_centavos).toBe(80_000_000);
  });

  it('solo valor comercial → tope con la advertencia SIN_RESPALDO_CATASTRAL y sin año de avalúo', () => {
    const r = resolver({ valor_comercial_centavos: 6_000_000_000n });
    expect(r).toEqual({
      aplica: true,
      tope_centavos: 60_000_000,
      base: 'VALOR_COMERCIAL_DECLARADO',
      motivo_sin_tope: null,
      avaluo_anio: null,
      advertencias: ['SIN_RESPALDO_CATASTRAL'],
    });
  });

  it('sin avalúo ni valor comercial → aplica pero sin tope: SIN_AVALUO', () => {
    expect(resolver()).toEqual({
      aplica: true,
      tope_centavos: null,
      base: null,
      motivo_sin_tope: 'SIN_AVALUO',
      avaluo_anio: null,
      advertencias: [],
    });
  });

  it('un avalúo de un año anterior calcula el tope y advierte AVALUO_DE_ANIO_ANTERIOR', () => {
    const r = resolver({
      avaluo_catastral_centavos: 4_000_000_000n,
      avaluo_anio: ANIO - 1,
    });
    expect(r.tope_centavos).toBe(80_000_000);
    expect(r.avaluo_anio).toBe(ANIO - 1);
    expect(r.advertencias).toEqual(['AVALUO_DE_ANIO_ANTERIOR']);
  });

  it('un avalúo sin año calcula el tope y advierte AVALUO_SIN_ANIO', () => {
    const r = resolver({ avaluo_catastral_centavos: 4_000_000_000n });
    expect(r.tope_centavos).toBe(80_000_000);
    expect(r.avaluo_anio).toBeNull();
    expect(r.advertencias).toEqual(['AVALUO_SIN_ANIO']);
  });

  it('el avalúo de $400.000.000 (más de 2^31 centavos) se calcula sin pérdida', () => {
    expect(
      resolver({
        avaluo_catastral_centavos: 40_000_000_000n,
        avaluo_anio: ANIO,
      }).tope_centavos,
    ).toBe(800_000_000);
  });

  it('un monto guardado inválido (no entero seguro positivo) se trata como ausente y se advierte, sin lanzar', () => {
    const r = resolver({
      avaluo_catastral_centavos: BigInt(Number.MAX_SAFE_INTEGER) + 2n,
      valor_comercial_centavos: 6_000_000_000n,
    });
    expect(r.base).toBe('VALOR_COMERCIAL_DECLARADO');
    expect(r.advertencias).toEqual([
      'SIN_RESPALDO_CATASTRAL',
      'DATOS_DE_AVALUO_INVALIDOS',
    ]);
  });
});

describe('resolverTopeUnidad: no es vivienda', () => {
  it.each([TipoUnidad.LOCAL, TipoUnidad.PARQUEADERO])(
    '%s → aplica:false, NO_APLICA (aunque tenga avalúo)',
    (tipo) => {
      expect(
        resolver({
          tipo,
          uso_permitido: UsoPermitido.COMERCIAL,
          avaluo_catastral_centavos: 4_000_000_000n,
        }),
      ).toEqual({
        aplica: false,
        tope_centavos: null,
        base: null,
        motivo_sin_tope: 'NO_APLICA',
        avaluo_anio: null,
        advertencias: [],
      });
    },
  );

  it('un apartamento con uso COMERCIAL → NO_APLICA', () => {
    const r = resolver({ uso_permitido: UsoPermitido.COMERCIAL });
    expect(r.aplica).toBe(false);
    expect(r.motivo_sin_tope).toBe('NO_APLICA');
  });

  it('se filtra por tipo ANTES de calcular: un monto guardado inválido en un local no lanza', () => {
    expect(() =>
      resolver({
        tipo: TipoUnidad.LOCAL,
        uso_permitido: UsoPermitido.COMERCIAL,
        avaluo_catastral_centavos: -5n,
      }),
    ).not.toThrow();
  });
});

describe('resolverTopeUnidad: parte de un inmueble (sin fórmula oficial de reparto)', () => {
  const parte = {
    aplica: true,
    tope_centavos: null,
    base: null,
    motivo_sin_tope: 'PARTE_DEL_INMUEBLE',
    avaluo_anio: null,
    advertencias: ['NO_HAY_FORMULA_OFICIAL_DE_REPARTO'],
  };

  it('una habitación → PARTE_DEL_INMUEBLE, aunque sea la única unidad', () => {
    expect(
      resolver({
        tipo: TipoUnidad.HABITACION,
        avaluo_catastral_centavos: 4_000_000_000n,
      }),
    ).toEqual(parte);
  });

  it('un apartamento en un inmueble con 2 unidades → PARTE_DEL_INMUEBLE', () => {
    expect(
      resolver({
        unidades_del_inmueble: 2,
        avaluo_catastral_centavos: 4_000_000_000n,
        avaluo_anio: ANIO,
      }),
    ).toEqual(parte);
  });

  it('una habitación comercial es NO_APLICA (el uso manda antes que "parte del inmueble")', () => {
    expect(
      resolver({
        tipo: TipoUnidad.HABITACION,
        uso_permitido: UsoPermitido.COMERCIAL,
      }).motivo_sin_tope,
    ).toBe('NO_APLICA');
  });

  it('un local en un inmueble de varias unidades es NO_APLICA', () => {
    expect(
      resolver({
        tipo: TipoUnidad.LOCAL,
        uso_permitido: UsoPermitido.COMERCIAL,
        unidades_del_inmueble: 3,
      }).motivo_sin_tope,
    ).toBe('NO_APLICA');
  });
});
