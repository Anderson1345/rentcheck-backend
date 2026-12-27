import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

export const noEstaMiArriendo = () =>
  new NotFoundException('Ese arriendo no existe o no es tuyo.');

/**
 * Bloquea la fila. Antes toma la de la persona, en el mismo orden que la baja: así una foto o un pago que llegan mientras
 * se cierra la cuenta no quedan sueltos. Devuelve false si ya no está.
 */
export async function bloquearArriendoPropio(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  await tx.$queryRaw`SELECT i.id FROM "Inquilino" i JOIN "ArriendoPropio" a ON a.inquilino_id = i.id WHERE a.id = ${id}::uuid FOR KEY SHARE OF i`;
  const filas = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "ArriendoPropio" WHERE id = ${id}::uuid FOR UPDATE`;
  return filas.length === 1;
}

/** Lo primero de todo en lo que va a crear el contrato: la unidad antes que las cuentas, como en el resto (BK3 H7). */
export async function bloquearSuUnidad(
  tx: Prisma.TransactionClient,
  unidadId: string | undefined,
  arrendadorId: string,
): Promise<void> {
  if (!isUUID(unidadId)) return;
  await tx.$queryRaw`
    SELECT u.id FROM "Unidad" u JOIN "Inmueble" i ON i.id = u.inmueble_id
    WHERE u.id = ${unidadId}::uuid AND i.arrendador_id = ${arrendadorId}::uuid
    FOR UPDATE OF u`;
}

/** Antes que la invitación, en el mismo orden que la baja. false si la cuenta se cerró. */
export async function bloquearQuienArrienda(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  const filas = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Arrendador" WHERE id = ${id}::uuid AND baja_en IS NULL FOR KEY SHARE`;
  return filas.length === 1;
}

/** El arriendo es suyo y sigue ACTIVO. Uno terminado o que ya es un contrato es de solo lectura. */
export async function exigirMiArriendoActivo(
  tx: Prisma.TransactionClient,
  id: string,
  inquilinoId: string,
) {
  const arriendo = (await bloquearArriendoPropio(tx, id))
    ? await tx.arriendoPropio.findFirst({
        where: { id, inquilino_id: inquilinoId },
      })
    : null;
  if (!arriendo) throw noEstaMiArriendo();
  if (arriendo.estado !== 'ACTIVO') {
    throw new ConflictException({
      codigo: 'ARRIENDO_CERRADO',
      mensaje:
        arriendo.estado === 'PASO_A_CONTRATO'
          ? 'Este arriendo ya es un contrato. Síguelo allá.'
          : 'Este arriendo ya se terminó. Solo se puede ver.',
    });
  }
  return arriendo;
}
