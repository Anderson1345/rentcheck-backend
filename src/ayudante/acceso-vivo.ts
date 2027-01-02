import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ayudaEnCurso } from './contexto';

/** Ajeno, quitado, sin aceptar, inventado o mal escrito: siempre lo mismo. */
export const accesoNoEncontrado = () =>
  new NotFoundException({
    codigo: 'ACCESO_NO_ENCONTRADO',
    mensaje:
      'Ya no puedes ayudar con estos arriendos. Si crees que es un error, habla con quien te invitó.',
  });

export const noLoPuedesHacer = () =>
  new ForbiddenException({
    codigo: 'NO_LO_PUEDES_HACER',
    mensaje: 'Esto solo lo puede hacer quien arrienda, desde su cuenta.',
  });

/**
 * Lo que guarda algo de un hecho comprueba aquí, en su misma transacción, que el acceso siga vivo. Lo bloquea hasta que
 * termine: si el dueño lo quitó hace un instante, no queda nada a medias; si lo quita ahora, espera (BK4 J3).
 */
export async function exigirAccesoVivo(
  tx: Prisma.TransactionClient,
  accesoId: string,
): Promise<void> {
  const vivo = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "AccesoAyudante"
    WHERE id = ${accesoId}::uuid AND quitado_en IS NULL AND aceptado_en IS NOT NULL
    FOR SHARE`;
  if (vivo.length === 0) throw accesoNoEncontrado();
}

/** Para la parte de una ruta que quien ayuda no puede usar, aunque la ruta sí. Sin ayuda en curso no hace nada. */
export function soloElDueno(loPide: boolean): void {
  if (loPide && ayudaEnCurso()) throw noLoPuedesHacer();
}
