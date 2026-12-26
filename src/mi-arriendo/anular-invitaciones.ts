import { Prisma, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import { bloquearQuienArrienda } from './bloquear-arriendo-propio';

/**
 * Anula las que siguen sin resolver y le avisa a quien ya había tomado una: si no, esperaría una respuesta que no va a
 * llegar. Quien llama ya bloqueó el arriendo. Devuelve cuántas anuló.
 */
export async function anularInvitaciones(
  tx: Prisma.TransactionClient,
  cuales: { id: string } | { arriendo_id: string },
): Promise<number> {
  const tomada = await tx.invitacionArriendo.findFirst({
    where: { ...cuales, estado: 'TOMADA' },
    select: { tomada_por: true },
  });
  const quien = tomada?.tomada_por;
  const sigue = quien ? await bloquearQuienArrienda(tx, quien) : false;
  const { count } = await tx.invitacionArriendo.updateMany({
    where: { ...cuales, estado: { in: ['ABIERTA', 'TOMADA'] } },
    data: {
      estado: 'ANULADA',
      resuelta_en: new Date(),
      propuesta: Prisma.DbNull,
    },
  });
  if (quien && sigue && count > 0) {
    await crearAlerta(tx, {
      arrendador_id: quien,
      tipo: TipoAlerta.INVITACION_ARRIENDO_ANULADA,
      mensaje:
        'Anularon la invitación que tomaste para llevar un arriendo. No se creó ningún contrato.',
    });
  }
  return count;
}
