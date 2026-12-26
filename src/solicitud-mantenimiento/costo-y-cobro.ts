import { ConflictException } from '@nestjs/common';
import {
  EstadoCobroArreglo,
  type Prisma,
  SentidoCobroArreglo,
} from '@prisma/client';

/** Con uno de estos no se propone otro. Uno perdonado cuenta: con otro más se podría cobrar más de lo que costó. */
export const COBRO_VIVO = [
  EstadoCobroArreglo.PROPUESTO,
  EstadoCobroArreglo.ACEPTADO,
  EstadoCobroArreglo.PERDONADO,
];

/** Nunca se le cobra a quien vive ahí más de lo que costó: tampoco bajando el costo después. */
export async function exigirCostoAlcanza(
  tx: Pick<Prisma.TransactionClient, 'cobroArreglo'>,
  solicitudId: string,
  costoNuevo: number | null | undefined,
): Promise<void> {
  if (costoNuevo === undefined) return;
  const cobro = await tx.cobroArreglo.findFirst({
    where: {
      solicitud_id: solicitudId,
      sentido: SentidoCobroArreglo.LO_PAGA_EL_INQUILINO,
      estado: { in: COBRO_VIVO },
      valor_centavos: { gt: costoNuevo ?? 0 },
    },
    select: { valor_centavos: true },
  });
  if (cobro) {
    throw new ConflictException({
      codigo: 'COSTO_MENOR_QUE_EL_COBRO',
      mensaje:
        'Ya propusiste cobrar más que ese costo. Retira la propuesta antes de bajarlo.',
      detalles: { valor_centavos: cobro.valor_centavos },
    });
  }
}
