import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Antes de eliminar una unidad sin contratos, con la unidad bloqueada: quita sus anuncios. Si alguien preguntó o reportó,
 * la unidad se queda: esas filas también son de la otra persona.
 */
export async function quitarAnunciosDeUnidad(
  tx: Prisma.TransactionClient,
  unidadId: string,
): Promise<void> {
  const conOtros = await tx.anuncio.count({
    where: {
      unidad_id: unidadId,
      OR: [{ conversaciones: { some: {} } }, { reportes: { some: {} } }],
    },
  });
  if (conOtros > 0) {
    throw new ConflictException({
      codigo: 'UNIDAD_CON_CONVERSACIONES',
      mensaje:
        'No se puede eliminar: alguien preguntó por el anuncio de esta unidad. Puedes quitar el anuncio.',
    });
  }
  await tx.anuncio.deleteMany({ where: { unidad_id: unidadId } });
}
