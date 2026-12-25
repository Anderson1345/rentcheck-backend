import { EstadoContrato, Prisma, TipoProrroga } from '@prisma/client';
import { mesesDeTermino, sumarMesesUTC } from '../common/fechas-contrato.util';
import { diaDeHecho } from '../hecho/hecho.tipos';
import { QuienHizo, registrarHecho } from '../hecho/registrar-hecho';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';

/**
 * Meses del término INICIAL del contrato: se toman de la fecha de fin
 * original (la `fecha_fin_anterior` de la primera prórroga o, si nunca se
 * prorrogó, la fecha de fin actual), no de la ya prorrogada.
 */
export function mesesDelTerminoInicial(
  fechaInicio: Date,
  fechaFinActual: Date,
  primeraFechaFinAnterior: Date | null,
): number {
  return mesesDeTermino(fechaInicio, primeraFechaFinAnterior ?? fechaFinActual);
}

/**
 * Meses que alarga una prórroga si no se piden otros (automática, manual y vista previa). `termino_meses` manda: en
 * un arriendo que ya existía, restar inicio y fin daría los años que lleva, no lo pactado (BK1 F3).
 */
export function mesesParaProrrogar(contrato: {
  termino_meses: number | null;
  fecha_inicio: Date;
  fecha_fin: Date;
  /** La primera prórroga, si hubo. */
  prorrogas: { fecha_fin_anterior: Date }[];
}): number {
  return (
    contrato.termino_meses ??
    mesesDelTerminoInicial(
      contrato.fecha_inicio,
      contrato.fecha_fin,
      contrato.prorrogas[0]?.fecha_fin_anterior ?? null,
    )
  );
}

/**
 * Fecha de fin tras prorrogar `meses` meses desde la fecha de fin actual. La usan la prórroga
 * (manual o automática) y la vista previa de la manual, para que no puedan diferir.
 */
export function fechaFinTrasProrroga(
  fechaFinActual: Date,
  meses: number,
): Date {
  return sumarMesesUTC(fechaFinActual, meses);
}

/**
 * Parte común de toda prórroga (manual o automática): escritura condicional a
 * la `fecha_fin` leída, fila `Prorroga` del tipo dado y recálculo de
 * `estado_pago`, dentro de la transacción recibida. Devuelve `null` si otra
 * petición ya cambió la fecha de fin (carrera perdida). El otrosí se genera
 * FUERA de la transacción (`DocumentoContratoService.generarSinPropagarErrores`).
 */
export async function aplicarProrroga(
  tx: Prisma.TransactionClient,
  contratoId: string,
  opciones: {
    fechaFinActual: Date;
    meses: number;
    tipo: TipoProrroga;
    fechaAplicacion: Date;
    /** Día para el recálculo de estado_pago (hoy en Bogotá). */
    hoy: Date;
    /** Quién la aplicó: el arrendador (manual) o el sistema (automática). */
    quien: QuienHizo;
  },
) {
  const fechaFinNueva = fechaFinTrasProrroga(
    opciones.fechaFinActual,
    opciones.meses,
  );

  const resultado = await tx.contrato.updateMany({
    where: {
      id: contratoId,
      estado: EstadoContrato.ACTIVO,
      fecha_fin: opciones.fechaFinActual,
    },
    data: { fecha_fin: fechaFinNueva },
  });
  if (resultado.count === 0) {
    return null;
  }

  const prorroga = await tx.prorroga.create({
    data: {
      contrato_id: contratoId,
      fecha_aplicacion: opciones.fechaAplicacion,
      fecha_fin_anterior: opciones.fechaFinActual,
      fecha_fin_nueva: fechaFinNueva,
      meses: opciones.meses,
      tipo: opciones.tipo,
    },
  });

  await registrarHecho(tx, {
    tipo: 'PRORROGA_APLICADA',
    contrato_id: contratoId,
    prorroga_id: prorroga.id,
    quien: opciones.quien,
    antes: { fecha_fin: diaDeHecho(opciones.fechaFinActual) },
    despues: {
      fecha_fin: diaDeHecho(fechaFinNueva),
      meses: opciones.meses,
      tipo: opciones.tipo,
    },
  });

  await recalcularEstadoPagoContrato(tx, contratoId, opciones.hoy);
  return prorroga;
}
