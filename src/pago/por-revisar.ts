import { ConflictException } from '@nestjs/common';
import { ConceptoPago, EstadoPago, Prisma } from '@prisma/client';

const YA_HAY: Record<ConceptoPago, string> = {
  CANON: 'Ya hay un pago reportado de ese mes',
  SALDO_ANTERIOR: 'Ya hay un abono al saldo de antes',
  ARREGLO: 'Ya hay un pago reportado de ese cobro',
  CUOTA_ACUERDO: 'Ya hay un pago reportado de esa cuota',
};

/** Un pago reportado de lo mismo que nadie ha revisado, o null. */
export const reportePorRevisar = (
  cliente: Pick<Prisma.TransactionClient, 'pago'>,
  deLoMismo: {
    contrato_id: string;
    periodo: Date;
    concepto: ConceptoPago;
    cobro_arreglo_id: string | null;
    cuota_id: string | null;
  },
): Promise<{ id: string } | null> =>
  cliente.pago.findFirst({
    where: { ...deLoMismo, estado: EstadoPago.PENDIENTE },
    select: { id: true },
  });

/** 409 si hay uno: quien anota un pago, o paga en línea, no pasa por encima de lo que se reportó. */
export async function exigirNadaPorRevisar(
  cliente: Pick<Prisma.TransactionClient, 'pago'>,
  deLoMismo: Parameters<typeof reportePorRevisar>[1],
  comoSeguir = 'Resuélvelo primero.',
): Promise<void> {
  const porRevisar = await reportePorRevisar(cliente, deLoMismo);
  if (porRevisar) {
    throw new ConflictException({
      codigo: 'PAGO_POR_REVISAR',
      mensaje: `${YA_HAY[deLoMismo.concepto]} sin revisar. ${comoSeguir}`,
      detalles: { pago_id: porRevisar.id },
    });
  }
}
