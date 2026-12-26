import { EstadoCobroArreglo, type Prisma } from '@prisma/client';
import {
  otrosCobrosDe,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import type { AbonoPorAprobar } from './abono-saldo';

/*
 * Un cobro perdonado cuyos pagos cambian después (BK3 H1). Siempre: valor = pagado + perdonado + pendiente. Quien llama
 * ya bloqueó el contrato.
 */

/**
 * Al anular un pago, ese valor vuelve a deberse, como en cualquier otro cobro, y lo perdonado sigue perdonado. Mira todos
 * los del contrato porque una cuota de un acuerdo también pudo pagarlos.
 */
export async function reabrirLoQueSeDebe(
  tx: Prisma.TransactionClient,
  contratoId: string,
): Promise<void> {
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: {
      ...SELECT_OTROS_COBROS,
      cobros_arreglo: {
        ...SELECT_OTROS_COBROS.cobros_arreglo,
        where: { estado: EstadoCobroArreglo.PERDONADO },
      },
    },
  });
  const conFalta = otrosCobrosDe(contrato).filter((c) => c.pendiente > 0);
  if (conFalta.length === 0) return;
  await tx.cobroArreglo.updateMany({
    where: {
      id: { in: conFalta.map((c) => c.cobro_arreglo_id) },
      estado: EstadoCobroArreglo.PERDONADO,
    },
    data: { estado: EstadoCobroArreglo.ACEPTADO },
  });
}

/**
 * «Sí lo recibí» después de perdonar: esa plata estaba paga, así que se perdonó menos. Si no cabe, no cambia nada y
 * `exigirAbonoPosible` dice por qué.
 */
export async function devolverDeLoPerdonado(
  tx: Prisma.TransactionClient,
  {
    cobro_arreglo_id,
    monto_centavos,
  }: Pick<AbonoPorAprobar, 'cobro_arreglo_id' | 'monto_centavos'>,
): Promise<void> {
  if (!cobro_arreglo_id) return;
  await tx.cobroArreglo.updateMany({
    where: {
      id: cobro_arreglo_id,
      estado: EstadoCobroArreglo.PERDONADO,
      perdonado_centavos: { gte: monto_centavos },
    },
    data: {
      estado: EstadoCobroArreglo.ACEPTADO,
      perdonado_centavos: { decrement: monto_centavos },
    },
  });
}
