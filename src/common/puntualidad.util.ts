import { PeriodoEstadoCuenta } from './estado-cuenta.util';
import { aPagarDelMes } from './valor-del-mes.util';

/** Un pago APROBADO con la fecha en que el inquilino dice que pagó. */
export interface PagoAprobadoConFecha {
  periodo: Date; // primer día del mes que cubre
  monto_centavos: number;
  fecha_reportada: Date;
  creado_en: Date;
}

/** Cuántos períodos ya vencidos se pagaron a más tardar en su fecha límite, sobre cuántos hay. */
export interface Puntualidad {
  a_tiempo: number;
  total: number;
}

function mismoMesUTC(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth()
  );
}

/**
 * Fecha en que se completó el canon del período: la `fecha_reportada` del pago aprobado que hace que
 * la suma de los aprobados del período alcance lo que había que pagar. Los pagos se ordenan por `fecha_reportada` y,
 * a igual fecha, por `creado_en`. `null` si nunca lo alcanzan.
 */
function fechaEnQueSeCompleto(
  periodo: PeriodoEstadoCuenta,
  pagosAprobados: PagoAprobadoConFecha[],
): Date | null {
  const delPeriodo = pagosAprobados
    .filter((pago) => mismoMesUTC(pago.periodo, periodo.periodo))
    .sort(
      (a, b) =>
        a.fecha_reportada.getTime() - b.fecha_reportada.getTime() ||
        a.creado_en.getTime() - b.creado_en.getTime(),
    );
  let suma = 0;
  for (const pago of delPeriodo) {
    suma += pago.monto_centavos;
    if (suma >= aPagarDelMes(periodo)) {
      return pago.fecha_reportada;
    }
  }
  return null;
}

/** ¿El canon del período se completó a más tardar en su fecha límite? Uno pagado por adelantado también cuenta. */
export function sePagoATiempo(
  periodo: PeriodoEstadoCuenta,
  pagosAprobados: PagoAprobadoConFecha[],
): boolean {
  if (periodo.estado !== 'PAGADO') return false;
  const completado = fechaEnQueSeCompleto(periodo, pagosAprobados);
  return completado !== null && completado <= periodo.fecha_limite;
}

/**
 * Puntualidad del inquilino (B-87).
 *
 * - `total`: períodos cuya fecha límite es anterior a `hoy` (estricto: el período cuya fecha límite es
 *   hoy aún no cuenta) y cuyo estado es PAGADO, PARCIAL o VENCIDO. Los EN_REVISION (hay un comprobante
 *   pendiente) no cuentan ni en `total` ni en `a_tiempo` hasta que se resuelvan.
 * - `a_tiempo`: de los PAGADO, los que se completaron a más tardar en su fecha límite. Un período
 *   pagado por adelantado cuenta como a tiempo; uno PARCIAL o VENCIDO nunca.
 *
 * `pagosAprobados` son solo los pagos en estado APROBADO. La fecha es la que reportó el inquilino
 * (`fecha_reportada`) y validó el arrendador al aprobar: no hay una fecha de aprobación aparte.
 */
export function puntualidad(
  periodos: PeriodoEstadoCuenta[],
  pagosAprobados: PagoAprobadoConFecha[],
  hoy: Date,
): Puntualidad {
  let total = 0;
  let aTiempo = 0;
  for (const periodo of periodos) {
    if (periodo.fecha_limite.getTime() >= hoy.getTime()) {
      continue;
    }
    if (
      periodo.estado !== 'PAGADO' &&
      periodo.estado !== 'PARCIAL' &&
      periodo.estado !== 'VENCIDO'
    ) {
      continue;
    }
    total += 1;
    if (sePagoATiempo(periodo, pagosAprobados)) {
      aTiempo += 1;
    }
  }
  return { a_tiempo: aTiempo, total };
}
