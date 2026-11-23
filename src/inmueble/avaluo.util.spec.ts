import {
  anioActualEnBogota,
  centavosABigInt,
  centavosANumero,
  inmuebleConMontosComoNumero,
} from './avaluo.util';

describe('anioActualEnBogota', () => {
  it('usa el año de Bogotá (UTC-5), no el de UTC', () => {
    // 1 de enero 2027 a las 02:00 UTC todavía es 31 de diciembre de 2026 en Bogotá.
    expect(anioActualEnBogota(new Date('2027-01-01T02:00:00Z'))).toBe(2026);
    expect(anioActualEnBogota(new Date('2027-01-01T05:00:00Z'))).toBe(2027);
  });
});

describe('centavosANumero', () => {
  it('convierte un BigInt seguro a number', () => {
    expect(centavosANumero(40_000_000_000n)).toBe(40_000_000_000);
    expect(centavosANumero(null)).toBeNull();
    expect(centavosANumero(undefined)).toBeNull();
  });

  it('un valor que no es entero seguro positivo devuelve null (nunca un número impreciso)', () => {
    expect(centavosANumero(BigInt(Number.MAX_SAFE_INTEGER) + 2n)).toBeNull();
    expect(centavosANumero(0n)).toBeNull();
    expect(centavosANumero(-100n)).toBeNull();
  });
});

describe('centavosABigInt', () => {
  it('convierte number a BigInt y conserva null', () => {
    expect(centavosABigInt(40_000_000_000)).toBe(40_000_000_000n);
    expect(centavosABigInt(null)).toBeNull();
  });
});

describe('inmuebleConMontosComoNumero', () => {
  it('reemplaza los BigInt por number y el resultado se serializa a JSON sin error', () => {
    const salida = inmuebleConMontosComoNumero({
      id: 'x',
      avaluo_catastral_centavos: 40_000_000_000n,
      valor_comercial_centavos: null,
    });
    expect(salida.avaluo_catastral_centavos).toBe(40_000_000_000);
    expect(salida.valor_comercial_centavos).toBeNull();
    expect(JSON.parse(JSON.stringify(salida))).toEqual({
      id: 'x',
      avaluo_catastral_centavos: 40_000_000_000,
      valor_comercial_centavos: null,
    });
  });
});
