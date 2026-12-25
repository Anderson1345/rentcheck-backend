import type { ConceptoPago, Prisma } from '@prisma/client';
import {
  exigirQueQuepaEnElCobro,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import {
  exigirQueQuepaEnElSaldo,
  saldoAnteriorDe,
  SELECT_PARA_SALDO_ANTERIOR,
} from '../common/saldo-anterior.util';

export interface AbonoPorAprobar {
  contrato_id: string;
  concepto: ConceptoPago;
  cobro_arreglo_id: string | null;
  monto_centavos: number;
}

/**
 * Antes de aprobar un abono al saldo de antes o a un cobro aparte: entre el reporte y la aprobación pudo entrar otro.
 * Un pago de un mes no se mira. Quien llama ya bloqueó el contrato.
 */
export async function exigirAbonoPosible(
  tx: Pick<Prisma.TransactionClient, 'contrato'>,
  pago: AbonoPorAprobar,
): Promise<void> {
  if (pago.concepto === 'CANON') {
    return;
  }
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: pago.contrato_id },
    select: { ...SELECT_PARA_SALDO_ANTERIOR, ...SELECT_OTROS_COBROS },
  });
  if (pago.concepto === 'ARREGLO') {
    exigirQueQuepaEnElCobro(
      contrato,
      pago.cobro_arreglo_id,
      pago.monto_centavos,
    );
    return;
  }
  exigirQueQuepaEnElSaldo(saldoAnteriorDe(contrato), pago.monto_centavos);
}
