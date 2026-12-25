import type { ConceptoPago, Prisma } from '@prisma/client';
import {
  exigirQueQuepaEnElSaldo,
  saldoAnteriorDe,
  SELECT_PARA_SALDO_ANTERIOR,
} from '../common/saldo-anterior.util';

export interface AbonoPorAprobar {
  contrato_id: string;
  concepto: ConceptoPago;
  monto_centavos: number;
}

/**
 * Antes de aprobar un abono al saldo de antes: entre el reporte y la aprobación pudo entrar otro. Un pago de un mes
 * no se mira. Quien llama ya bloqueó el contrato.
 */
export async function exigirAbonoPosible(
  tx: Pick<Prisma.TransactionClient, 'contrato'>,
  pago: AbonoPorAprobar,
): Promise<void> {
  if (pago.concepto !== 'SALDO_ANTERIOR') {
    return;
  }
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: pago.contrato_id },
    select: SELECT_PARA_SALDO_ANTERIOR,
  });
  exigirQueQuepaEnElSaldo(saldoAnteriorDe(contrato), pago.monto_centavos);
}
