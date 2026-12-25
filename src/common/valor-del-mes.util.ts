import type { PeriodoEstadoCuenta } from './estado-cuenta.util';

type Mes = Pick<
  PeriodoEstadoCuenta,
  'canon_vigente_centavos' | 'descuento_centavos'
>;

/** Lo que hay que pagar de arriendo en un mes: el canon menos lo que se acordó descontar (BK2 G3). */
export const aPagarDelMes = (mes: Mes): number =>
  mes.canon_vigente_centavos - (mes.descuento_centavos ?? 0);

/** ÚNICA resta de lo que falta por pagar de un mes: nunca se compara lo pagado contra el canon a secas. */
export const faltaDelMes = (
  mes: Mes & Pick<PeriodoEstadoCuenta, 'monto_aprobado_centavos'>,
): number => Math.max(0, aPagarDelMes(mes) - mes.monto_aprobado_centavos);
