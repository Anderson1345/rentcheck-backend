import { Prisma } from '@prisma/client';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { contratoDeSolicitud } from './vista-arreglo';

const SELECT_ARREGLO = {
  id: true,
  arrendador_id: true,
  contrato_id: true,
  unidad_id: true,
  inquilino_id: true,
  creado_en: true,
  estado: true,
  respuesta_inquilino: true,
  visita_en: true,
  visita_franja: true,
} satisfies Prisma.SolicitudMantenimientoSelect;

export type Arreglo = Prisma.SolicitudMantenimientoGetPayload<{
  select: typeof SELECT_ARREGLO;
}>;

/** El contrato del hecho; un arreglo viejo sin contrato conocido va con su dueño y su unidad. */
export const lugarDelHecho = (
  arreglo: Pick<Arreglo, 'id' | 'arrendador_id' | 'unidad_id'>,
  contratoId: string | null,
) => ({
  solicitud_id: arreglo.id,
  ...(contratoId
    ? { contrato_id: contratoId }
    : {
        contrato_id: null,
        arrendador_id: arreglo.arrendador_id,
        unidad_id: arreglo.unidad_id,
      }),
});

/**
 * Bloquea el contrato y después el arreglo (siempre en ese orden) y lo lee ya bloqueado. `visto` es el estado que
 * tenía antes de esperar: si alguien lo cambió mientras tanto, quien esperaba decide sobre algo que ya no es así.
 */
export async function bloquearArreglo(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const { estado: visto, ...antes } =
    await tx.solicitudMantenimiento.findUniqueOrThrow({
      where: { id },
      select: SELECT_ARREGLO,
    });
  const contratoId = await contratoDeSolicitud(tx, antes);
  if (contratoId) await bloquearContrato(tx, contratoId);
  await tx.$queryRaw`SELECT id FROM "SolicitudMantenimiento" WHERE id = ${id}::uuid FOR UPDATE`;
  const arreglo = await tx.solicitudMantenimiento.findUniqueOrThrow({
    where: { id },
    select: SELECT_ARREGLO,
  });
  return { arreglo, contratoId, visto };
}
