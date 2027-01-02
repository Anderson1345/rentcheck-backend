import { ConceptoPago, EstadoPago, MotivoAnulacionPago } from '@prisma/client';
import { revisarAcuerdoDeCuota } from '../acuerdo/revisar-acuerdo';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import { pagoEnHecho } from '../hecho/hecho.tipos';
import {
  type ClienteDeTransaccion,
  type QuienHizo,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { reabrirLoQueSeDebe } from './cobro-perdonado';
import { cerrarDesacuerdo, desacuerdoAbierto } from './desacuerdo/desacuerdo';

interface PagoPorAnular {
  id: string;
  contrato_id: string;
  concepto: ConceptoPago;
  periodo: Date;
  cuota_id: string | null;
  resuelto_en: Date | null;
  creado_en: Date;
}

/** Un paz y salvo vigente, de cánones o completo, que se emitió después de este pago: ya lo dio por hecho. */
export const pazYSalvoQueLoCubre = (
  tx: Pick<ClienteDeTransaccion, 'documentoEmitido'>,
  pago: Pick<PagoPorAnular, 'contrato_id' | 'resuelto_en' | 'creado_en'>,
): Promise<{ id: string } | null> =>
  tx.documentoEmitido.findFirst({
    where: {
      contrato_id: pago.contrato_id,
      tipo: 'PAZ_Y_SALVO',
      anulado_en: null,
      emitido_en: { gte: pago.resuelto_en ?? pago.creado_en },
    },
    select: { id: true },
  });

/** Pasa a ANULADO un pago que siga APROBADO. Devuelve si aplicó. */
export async function marcarAnulado(
  tx: ClienteDeTransaccion,
  pagoId: string,
  { motivo, mensaje }: { motivo: MotivoAnulacionPago; mensaje?: string },
  ahora: Date,
): Promise<boolean> {
  const { count } = await tx.pago.updateMany({
    where: { id: pagoId, estado: EstadoPago.APROBADO },
    data: {
      estado: EstadoPago.ANULADO,
      anulado_en: ahora,
      motivo_anulacion: motivo,
      mensaje_anulacion: mensaje ?? null,
    },
  });
  return count === 1;
}

/**
 * Todo lo que sigue a anular un pago (BK1 F2): su recibo deja de valer, se cierra el desacuerdo, queda el hecho y se
 * recalculan el acuerdo, los cobros y la cuenta. Lo usan quien arrienda al anular y el reverso de un pago en línea. Quien
 * llama ya bloqueó el contrato, ya lo marcó ANULADO y después avisa.
 */
export async function terminarDeAnular(
  tx: ClienteDeTransaccion,
  pago: PagoPorAnular,
  quien: QuienHizo,
  hecho:
    | { tipo: 'PAGO_ANULADO'; motivo: MotivoAnulacionPago }
    | { tipo: 'PAGO_EN_LINEA_DEVUELTO' },
  ahora: Date,
): Promise<{ habia_desacuerdo: boolean }> {
  await tx.documentoEmitido.updateMany({
    where: { pago_id: pago.id, anulado_en: null },
    data: { anulado_en: ahora },
  });
  const abierto = await desacuerdoAbierto(tx, pago.id);
  if (abierto) {
    await cerrarDesacuerdo(tx, abierto, 'PAGO_ANULADO', quien);
  }
  const despues = pagoEnHecho(
    await tx.pago.findUniqueOrThrow({ where: { id: pago.id } }),
  );
  await registrarHecho(tx, {
    contrato_id: pago.contrato_id,
    pago_id: pago.id,
    quien,
    antes: { estado: EstadoPago.APROBADO },
    ...(hecho.tipo === 'PAGO_ANULADO'
      ? { tipo: hecho.tipo, despues: { ...despues, motivo: hecho.motivo } }
      : { tipo: hecho.tipo, despues }),
  });
  await revisarAcuerdoDeCuota(tx, pago.cuota_id);
  await reabrirLoQueSeDebe(tx, pago.contrato_id);
  await recalcularEstadoPagoContrato(tx, pago.contrato_id);
  return { habia_desacuerdo: abierto !== null };
}
