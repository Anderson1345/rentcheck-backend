import { TipoUnidad, UsoPermitido } from '@prisma/client';
import { centavosANumero } from '../inmueble/avaluo.util';
import { calcularTopeCanon } from './calcular-tope-canon';

/**
 * Tope legal del canon de UNA unidad (RP06-A). Función pura: no lee la base.
 *
 * SUPUESTO VIGENTE (documentado a propósito; es una regla de producto, no una norma verificada):
 * el avalúo y el valor comercial se guardan en el INMUEBLE, no en la unidad, así que el tope solo se
 * calcula cuando la unidad es TODO el inmueble:
 *   1. LOCAL, PARQUEADERO o uso COMERCIAL → no es vivienda: `aplica:false`, motivo NO_APLICA.
 *   2. HABITACION, o un inmueble con más de una unidad → `aplica:true` pero SIN tope, motivo
 *      PARTE_DEL_INMUEBLE y la advertencia NO_HAY_FORMULA_OFICIAL_DE_REPARTO: no existe una fórmula
 *      oficial para repartir el tope de un inmueble entre sus unidades y no se inventa una.
 *   3. APARTAMENTO o CASA residencial, única unidad del inmueble → se calcula con `calcularTopeCanon`
 *      (2 × avalúo catastral, o el valor comercial declarado si es menor; 1 % mensual).
 *
 * El schema no tiene noción de unidad inactiva o eliminada (un borrado es físico y solo se permite sin
 * contratos), por eso `unidades_del_inmueble` cuenta todas las unidades que existen.
 *
 * Se filtra por tipo ANTES de llamar al calculador, que lanza error con montos inválidos aunque no sea
 * vivienda: a un local nunca se le pasan montos.
 */

export type MotivoSinTopeUnidad =
  'NO_APLICA' | 'SIN_AVALUO' | 'PARTE_DEL_INMUEBLE';

export type BaseTopeUnidad = 'DOS_VECES_AVALUO' | 'VALOR_COMERCIAL_DECLARADO';

export interface EntradaTopeUnidad {
  tipo: TipoUnidad;
  uso_permitido: UsoPermitido;
  /** Todas las unidades que existen en el inmueble de esta unidad (incluida ella). */
  unidades_del_inmueble: number;
  avaluo_catastral_centavos: bigint | null;
  avaluo_anio: number | null;
  valor_comercial_centavos: bigint | null;
}

export interface RespuestaTopeCanon {
  aplica: boolean;
  tope_centavos: number | null;
  base: BaseTopeUnidad | null;
  motivo_sin_tope: MotivoSinTopeUnidad | null;
  avaluo_anio: number | null;
  advertencias: string[];
}

export const ADVERTENCIA_SIN_FORMULA_DE_REPARTO =
  'NO_HAY_FORMULA_OFICIAL_DE_REPARTO';
export const ADVERTENCIA_DATOS_INVALIDOS = 'DATOS_DE_AVALUO_INVALIDOS';

export function resolverTopeUnidad(
  entrada: EntradaTopeUnidad,
  anioActual: number,
): RespuestaTopeCanon {
  const noEsVivienda =
    entrada.tipo === TipoUnidad.LOCAL ||
    entrada.tipo === TipoUnidad.PARQUEADERO ||
    entrada.uso_permitido === UsoPermitido.COMERCIAL;

  if (noEsVivienda) {
    const r = calcularTopeCanon({ esVivienda: false, anioActual });
    return {
      aplica: r.aplica,
      tope_centavos: r.topeCentavos,
      base: null,
      motivo_sin_tope: 'NO_APLICA',
      avaluo_anio: null,
      advertencias: r.advertencias,
    };
  }

  if (
    entrada.tipo === TipoUnidad.HABITACION ||
    entrada.unidades_del_inmueble !== 1
  ) {
    return {
      aplica: true,
      tope_centavos: null,
      base: null,
      motivo_sin_tope: 'PARTE_DEL_INMUEBLE',
      avaluo_anio: null,
      advertencias: [ADVERTENCIA_SIN_FORMULA_DE_REPARTO],
    };
  }

  // Montos de la base (BigInt) → number seguro. Uno inválido (no debería existir: la API lo valida)
  // se trata como ausente y se advierte, en vez de hacer fallar el cálculo.
  const avaluo = centavosANumero(entrada.avaluo_catastral_centavos);
  const comercial = centavosANumero(entrada.valor_comercial_centavos);
  const hayDatoInvalido =
    (entrada.avaluo_catastral_centavos !== null && avaluo === null) ||
    (entrada.valor_comercial_centavos !== null && comercial === null);

  const r = calcularTopeCanon({
    esVivienda: true,
    avaluoCatastralCentavos: avaluo,
    avaluoAnio: entrada.avaluo_anio,
    valorComercialDeclaradoCentavos: comercial,
    anioActual,
  });

  const advertencias = [...r.advertencias];
  if (hayDatoInvalido) advertencias.push(ADVERTENCIA_DATOS_INVALIDOS);

  return {
    aplica: r.aplica,
    tope_centavos: r.topeCentavos,
    base: r.base,
    motivo_sin_tope: r.motivoSinTope,
    avaluo_anio: avaluo !== null ? entrada.avaluo_anio : null,
    advertencias,
  };
}
