import type { ConceptoPago, Prisma } from '@prisma/client';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  exigirQueQuepaEnElCobro,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import {
  exigirQueQuepaEnElSaldo,
  saldoAnteriorDe,
} from '../common/saldo-anterior.util';
import {
  exigirFueraDelAcuerdo,
  exigirMesFueraDelAcuerdo,
  exigirQueQuepaEnLaCuota,
} from './resolver-periodo-pago';

export interface AbonoPorAprobar {
  contrato_id: string;
  concepto: ConceptoPago;
  periodo: Date;
  cobro_arreglo_id: string | null;
  cuota_id: string | null;
  monto_centavos: number;
}

/**
 * Antes de aprobar un pago: entre el reporte y la aprobación pudo entrar otro abono al mismo saldo, cobro o cuota, o
 * quedar lo que paga en un acuerdo. Quien llama ya bloqueó el contrato.
 */
export async function exigirAbonoPosible(
  tx: Pick<Prisma.TransactionClient, 'contrato'>,
  pago: AbonoPorAprobar,
): Promise<void> {
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: pago.contrato_id },
    select: { ...SELECT_PARA_ESTADO_CUENTA, ...SELECT_OTROS_COBROS },
  });
  const { concepto, cobro_arreglo_id, monto_centavos } = pago;
  if (concepto === 'CANON') {
    const mes = periodosDelContrato(contrato).find(
      (p) => p.periodo.getTime() === pago.periodo.getTime(),
    );
    exigirMesFueraDelAcuerdo(mes, monto_centavos);
    return;
  }
  const hoy = hoyEnBogota();
  exigirFueraDelAcuerdo(
    contrato.acuerdos_pago,
    { concepto, cobro_arreglo_id },
    hoy,
  );
  if (concepto === 'ARREGLO') {
    exigirQueQuepaEnElCobro(contrato, cobro_arreglo_id, monto_centavos);
  } else if (concepto === 'SALDO_ANTERIOR') {
    exigirQueQuepaEnElSaldo(saldoAnteriorDe(contrato), monto_centavos);
  } else {
    // Sin mirar el orden: la plata ya se entregó, y anular una anterior no la devuelve.
    exigirQueQuepaEnLaCuota(
      contrato.acuerdos_pago,
      pago.cuota_id,
      monto_centavos,
      hoy,
      false,
    );
  }
}
