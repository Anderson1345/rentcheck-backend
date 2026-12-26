import type { Prisma, RolSolicitante } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, 'bloqueo'>;

/**
 * ¿Alguno de los dos bloqueó al otro? Mientras lo haya, ninguno le puede escribir. Se llama DENTRO de la transacción que
 * escribe, con la conversación ya bloqueada: así, después de que alguien bloquea, no entra ningún mensaje. Quien no puede
 * escribir recibe un texto que no dice por qué.
 */
export async function hayBloqueo(
  db: Db,
  arrendadorId: string,
  inquilinoId: string,
): Promise<boolean> {
  const cuantos = await db.bloqueo.count({
    where: { arrendador_id: arrendadorId, inquilino_id: inquilinoId },
  });
  return cuantos > 0;
}

/** ¿Lo puso `rol`? Es lo único que se le puede decir a esa persona: nunca el del otro lado. */
export async function bloqueoPropio(
  db: Db,
  rol: RolSolicitante,
  { arrendadorId, inquilinoId }: { arrendadorId: string; inquilinoId: string },
): Promise<boolean> {
  const cuantos = await db.bloqueo.count({
    where: {
      arrendador_id: arrendadorId,
      inquilino_id: inquilinoId,
      bloqueado_por: rol,
    },
  });
  return cuantos > 0;
}
