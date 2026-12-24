import { Prisma } from '@prisma/client';

/**
 * Lo compartido de un inmueble (sus facturas y su reparto) se escribe de a uno. No choca con quien solo lo nombra en una
 * clave foránea. Orden de bloqueos: inmueble antes que contrato.
 */
export async function bloquearInmueble(
  tx: Prisma.TransactionClient,
  inmuebleId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Inmueble" WHERE id = ${inmuebleId}::uuid FOR NO KEY UPDATE`;
}
