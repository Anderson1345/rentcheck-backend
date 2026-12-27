import type { Prisma } from '@prisma/client';

/** Bloquea la fila del anuncio. false si ya no existe. Orden fijo: unidad → contrato → anuncio → conversación. */
export async function bloquearAnuncio(
  tx: Prisma.TransactionClient,
  anuncioId: string,
): Promise<boolean> {
  const filas = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Anuncio" WHERE id = ${anuncioId}::uuid FOR UPDATE`;
  return filas.length === 1;
}
