import { Prisma, RolSolicitante } from '@prisma/client';
import type { Titular } from '../legal/aceptacion-politica';

export const duenoDe = ({ rol, id }: Titular) =>
  rol === RolSolicitante.ARRENDADOR
    ? { arrendador_id: id, inquilino_id: null }
    : { arrendador_id: null, inquilino_id: id };

/**
 * Borra los celulares de una cuenta (o solo uno) y lo que se les mandó. Se llama dentro de una transacción: primero se
 * bloquean, para que un despacho a la vez no les agregue envíos.
 */
export async function quitarDispositivos(
  tx: Prisma.TransactionClient,
  titular: Titular,
  codigo?: string,
): Promise<void> {
  const { arrendador_id, inquilino_id } = duenoDe(titular);
  const filas = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "DispositivoPush"
    WHERE (arrendador_id = ${arrendador_id}::uuid OR inquilino_id = ${inquilino_id}::uuid)
      AND (${codigo ?? null}::text IS NULL OR codigo = ${codigo ?? null}::text)
    ORDER BY id FOR UPDATE`;
  const ids = filas.map(({ id }) => id);
  if (ids.length === 0) return;
  await tx.envioPush.deleteMany({ where: { dispositivo_id: { in: ids } } });
  await tx.dispositivoPush.deleteMany({ where: { id: { in: ids } } });
}
