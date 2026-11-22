export type BaseTopeCanon =
  'DOS_VECES_AVALUO' | 'VALOR_COMERCIAL_DECLARADO' | null;

export type MotivoSinTope = 'NO_APLICA' | 'SIN_AVALUO' | null;

export interface EntradaCalcularTopeCanon {
  esVivienda: boolean;
  avaluoCatastralCentavos?: number | null;
  avaluoAnio?: number | null;
  valorComercialDeclaradoCentavos?: number | null;
  anioActual: number;
}

export interface ResultadoTopeCanon {
  aplica: boolean;
  topeCentavos: number | null;
  base: BaseTopeCanon;
  motivoSinTope: MotivoSinTope;
  advertencias: string[];
}

function validarMonto(nombre: string, valor: number | null | undefined): void {
  if (valor === null || valor === undefined) {
    return;
  }
  if (!Number.isSafeInteger(valor) || valor <= 0) {
    throw new Error(
      `${nombre} debe ser un entero positivo y seguro expresado en centavos.`,
    );
  }
}

/** Calcula el tope legal del canon mensual de una vivienda urbana. */
export function calcularTopeCanon(
  entrada: EntradaCalcularTopeCanon,
): ResultadoTopeCanon {
  validarMonto('avaluoCatastralCentavos', entrada.avaluoCatastralCentavos);
  validarMonto(
    'valorComercialDeclaradoCentavos',
    entrada.valorComercialDeclaradoCentavos,
  );

  const { esVivienda, avaluoCatastralCentavos, avaluoAnio, anioActual } =
    entrada;
  const valorComercial = entrada.valorComercialDeclaradoCentavos;

  if (!esVivienda) {
    return {
      aplica: false,
      topeCentavos: null,
      base: null,
      motivoSinTope: 'NO_APLICA',
      advertencias: [],
    };
  }

  const advertencias: string[] = [];
  const tieneAvaluo = avaluoCatastralCentavos != null;

  if (tieneAvaluo) {
    if (avaluoAnio == null) {
      advertencias.push('AVALUO_SIN_ANIO');
    } else if (avaluoAnio < anioActual) {
      advertencias.push('AVALUO_DE_ANIO_ANTERIOR');
    }
  }

  if (avaluoCatastralCentavos == null && valorComercial == null) {
    return {
      aplica: true,
      topeCentavos: null,
      base: null,
      motivoSinTope: 'SIN_AVALUO',
      advertencias,
    };
  }

  let baseCentavos: bigint;
  let base: BaseTopeCanon;

  if (avaluoCatastralCentavos != null) {
    const dobleAvaluo = BigInt(avaluoCatastralCentavos) * 2n;
    if (valorComercial != null && BigInt(valorComercial) < dobleAvaluo) {
      baseCentavos = BigInt(valorComercial);
      base = 'VALOR_COMERCIAL_DECLARADO';
    } else {
      baseCentavos = dobleAvaluo;
      base = 'DOS_VECES_AVALUO';
    }
  } else if (valorComercial != null) {
    baseCentavos = BigInt(valorComercial);
    base = 'VALOR_COMERCIAL_DECLARADO';
    advertencias.push('SIN_RESPALDO_CATASTRAL');
  } else {
    throw new Error('No se pudo determinar la base del tope del canon.');
  }

  // 1 % expresado en pesos enteros: floor(base centavos / 10 000) pesos.
  const topeCentavos = Number((baseCentavos / 10_000n) * 100n);

  return {
    aplica: true,
    topeCentavos,
    base,
    motivoSinTope: null,
    advertencias,
  };
}

export function superaTope(
  canonCentavos: number,
  resultado: ResultadoTopeCanon,
): boolean {
  return (
    resultado.topeCentavos !== null && canonCentavos > resultado.topeCentavos
  );
}
