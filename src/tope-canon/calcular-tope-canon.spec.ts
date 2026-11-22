import {
  calcularTopeCanon,
  EntradaCalcularTopeCanon,
  ResultadoTopeCanon,
  superaTope,
} from './calcular-tope-canon';

describe('calcularTopeCanon', () => {
  it('usa dos veces el avalúo catastral y calcula el uno por ciento', () => {
    const resultado = calcularTopeCanon({
      esVivienda: true,
      avaluoCatastralCentavos: 4_000_000_000,
      avaluoAnio: 2026,
      anioActual: 2026,
    });

    expect(resultado).toEqual({
      aplica: true,
      topeCentavos: 80_000_000,
      base: 'DOS_VECES_AVALUO',
      motivoSinTope: null,
      advertencias: [],
    });
  });

  it('elige el menor entre el valor comercial y dos veces el avalúo', () => {
    const comercialMenor = calcularTopeCanon({
      esVivienda: true,
      avaluoCatastralCentavos: 4_000_000_000,
      valorComercialDeclaradoCentavos: 7_000_000_000,
      anioActual: 2026,
    });
    const comercialMayor = calcularTopeCanon({
      esVivienda: true,
      avaluoCatastralCentavos: 4_000_000_000,
      valorComercialDeclaradoCentavos: 9_000_000_000,
      anioActual: 2026,
    });

    expect(comercialMenor.base).toBe('VALOR_COMERCIAL_DECLARADO');
    expect(comercialMenor.topeCentavos).toBe(70_000_000);
    expect(comercialMayor.base).toBe('DOS_VECES_AVALUO');
    expect(comercialMayor.topeCentavos).toBe(80_000_000);
  });

  it('usa el valor comercial declarado y advierte que no tiene respaldo catastral', () => {
    const resultado = calcularTopeCanon({
      esVivienda: true,
      valorComercialDeclaradoCentavos: 5_000_000_000,
      anioActual: 2026,
    });

    expect(resultado.base).toBe('VALOR_COMERCIAL_DECLARADO');
    expect(resultado.topeCentavos).toBe(50_000_000);
    expect(resultado.advertencias).toEqual(['SIN_RESPALDO_CATASTRAL']);
  });

  it('indica SIN_AVALUO cuando no hay valores disponibles', () => {
    expect(calcularTopeCanon({ esVivienda: true, anioActual: 2026 })).toEqual({
      aplica: true,
      topeCentavos: null,
      base: null,
      motivoSinTope: 'SIN_AVALUO',
      advertencias: [],
    });
  });

  it('indica NO_APLICA para inmuebles que no son vivienda', () => {
    expect(
      calcularTopeCanon({
        esVivienda: false,
        avaluoCatastralCentavos: 4_000_000_000,
        anioActual: 2026,
      }),
    ).toEqual({
      aplica: false,
      topeCentavos: null,
      base: null,
      motivoSinTope: 'NO_APLICA',
      advertencias: [],
    });
  });

  it('redondea hacia abajo al peso entero', () => {
    const resultado = calcularTopeCanon({
      esVivienda: true,
      valorComercialDeclaradoCentavos: 1_009_999,
      anioActual: 2026,
    });

    expect(resultado.topeCentavos).toBe(10_000);
    expect(resultado.topeCentavos! % 100).toBe(0);
  });

  it('advierte cuando el avalúo es de un año anterior', () => {
    const resultado = calcularTopeCanon({
      esVivienda: true,
      avaluoCatastralCentavos: 4_000_000_000,
      avaluoAnio: 2025,
      anioActual: 2026,
    });

    expect(resultado.advertencias).toEqual(['AVALUO_DE_ANIO_ANTERIOR']);
  });

  it('advierte cuando el avalúo no tiene año', () => {
    const resultado = calcularTopeCanon({
      esVivienda: true,
      avaluoCatastralCentavos: 4_000_000_000,
      avaluoAnio: null,
      anioActual: 2026,
    });

    expect(resultado.advertencias).toEqual(['AVALUO_SIN_ANIO']);
  });

  it.each([
    ['decimal', 1.5],
    ['negativo', -1],
    ['cero', 0],
  ])('rechaza avalúo %s', (_caso, valor) => {
    expect(() =>
      calcularTopeCanon({
        esVivienda: true,
        avaluoCatastralCentavos: valor,
        anioActual: 2026,
      }),
    ).toThrow(/avaluoCatastralCentavos debe ser un entero positivo/);
  });

  it.each([
    ['decimal', 1.5],
    ['negativo', -1],
    ['cero', 0],
  ])('rechaza valor comercial %s', (_caso, valor) => {
    expect(() =>
      calcularTopeCanon({
        esVivienda: true,
        valorComercialDeclaradoCentavos: valor,
        anioActual: 2026,
      }),
    ).toThrow(/valorComercialDeclaradoCentavos debe ser un entero positivo/);
  });

  it('solo considera superior un canon estrictamente mayor al tope', () => {
    const resultado = calcularTopeCanon({
      esVivienda: true,
      valorComercialDeclaradoCentavos: 10_000_000,
      anioActual: 2026,
    });

    expect(superaTope(resultado.topeCentavos!, resultado)).toBe(false);
    expect(superaTope(resultado.topeCentavos! + 1, resultado)).toBe(true);
    expect(
      superaTope(1_000_000, {
        aplica: true,
        topeCentavos: null,
        base: null,
        motivoSinTope: 'SIN_AVALUO',
        advertencias: [],
      }),
    ).toBe(false);
  });

  it('mantiene topes enteros, no negativos y limitados por el avalúo en 1.000 entradas', () => {
    let semilla = 0x13579bdf;
    const siguiente = (): number => {
      semilla = (Math.imul(semilla, 1_664_525) + 1_013_904_223) >>> 0;
      return semilla;
    };

    for (let indice = 0; indice < 1_000; indice += 1) {
      const avaluoCatastralCentavos = (siguiente() % 1_000_000_000) + 1;
      const valorComercialDeclaradoCentavos =
        indice % 2 === 0 ? (siguiente() % 2_000_000_000) + 1 : null;
      const entrada: EntradaCalcularTopeCanon = {
        esVivienda: true,
        avaluoCatastralCentavos,
        avaluoAnio: 2026,
        valorComercialDeclaradoCentavos,
        anioActual: 2026,
      };
      const resultado: ResultadoTopeCanon = calcularTopeCanon(entrada);

      expect(resultado.topeCentavos).not.toBeNull();
      expect(resultado.topeCentavos).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(resultado.topeCentavos)).toBe(true);
      expect(resultado.topeCentavos! % 100).toBe(0);
      expect(resultado.topeCentavos!).toBeLessThanOrEqual(
        Math.floor((2 * avaluoCatastralCentavos) / 10_000) * 100,
      );
    }
  });
});
