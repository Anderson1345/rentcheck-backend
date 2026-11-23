// Conversión de los montos de avalúo del inmueble (RP06-A).
//
// En la base son BIGINT (un avalúo de $400.000.000 son 40.000.000.000 centavos y no cabe en un Int de
// 32 bits). La API recibe y devuelve `number` (centavos enteros): nunca un BigInt crudo en el JSON, que
// además haría fallar la serialización.

const FORMATEADOR_ANIO_BOGOTA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
});

/** Año calendario actual en America/Bogota (no el de UTC). */
export function anioActualEnBogota(ahora: Date = new Date()): number {
  const anio = FORMATEADOR_ANIO_BOGOTA.formatToParts(ahora).find(
    (parte) => parte.type === 'year',
  )?.value;
  return Number(anio);
}

/**
 * BigInt de la base → number de la API. Solo devuelve enteros positivos y seguros
 * (`Number.isSafeInteger`); cualquier otra cosa devuelve null en vez de un número impreciso.
 */
export function centavosANumero(
  valor: bigint | null | undefined,
): number | null {
  if (valor === null || valor === undefined) return null;
  const numero = Number(valor);
  if (
    !Number.isSafeInteger(numero) ||
    numero <= 0 ||
    BigInt(numero) !== valor
  ) {
    return null;
  }
  return numero;
}

/** number de la API (ya validado por el DTO) → BigInt para escribir en la base. */
export function centavosABigInt(valor: number | null): bigint | null {
  return valor === null ? null : BigInt(valor);
}

/** Cualquier fila de Inmueble con los dos montos de la base. */
export interface MontosDeInmuebleEnBase {
  avaluo_catastral_centavos: bigint | null;
  valor_comercial_centavos: bigint | null;
}

export type ConMontosComoNumero<T extends MontosDeInmuebleEnBase> = Omit<
  T,
  'avaluo_catastral_centavos' | 'valor_comercial_centavos'
> & {
  avaluo_catastral_centavos: number | null;
  valor_comercial_centavos: number | null;
};

/** Copia de la fila con los dos montos como number (lista para serializar a JSON). */
export function inmuebleConMontosComoNumero<T extends MontosDeInmuebleEnBase>(
  inmueble: T,
): ConMontosComoNumero<T> {
  return {
    ...inmueble,
    avaluo_catastral_centavos: centavosANumero(
      inmueble.avaluo_catastral_centavos,
    ),
    valor_comercial_centavos: centavosANumero(
      inmueble.valor_comercial_centavos,
    ),
  };
}
