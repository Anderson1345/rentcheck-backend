import type { Prisma } from '@prisma/client';

/** Bloquea la fila del anuncio. Orden fijo: unidad → contrato → anuncio → conversación. */
export async function bloquearAnuncio(
  tx: Prisma.TransactionClient,
  anuncioId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Anuncio" WHERE id = ${anuncioId}::uuid FOR UPDATE`;
}
