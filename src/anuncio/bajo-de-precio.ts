import { EstadoAnuncio, type Prisma } from '@prisma/client';
import { bajoElTotal, type FichaDelTotal } from './total-al-mes';

/**
 * Si con este cambio bajó el total al mes, deja la novedad en el anuncio publicado de la unidad y devuelve su id; si no,
 * null. Con la unidad ya bloqueada. Quien llama, DESPUÉS de confirmar la transacción, avisa con `NovedadesDeAnuncio.hubo`.
 */
export async function anotarSiBajoDePrecio(
  tx: Pick<Prisma.TransactionClient, 'anuncio'>,
  unidadId: string,
  antes: FichaDelTotal,
  despues: FichaDelTotal,
): Promise<string | null> {
  if (!bajoElTotal(antes, despues)) return null;
  const [anuncio] = await tx.anuncio.updateManyAndReturn({
    where: { unidad_id: unidadId, estado: EstadoAnuncio.PUBLICADO },
    data: { novedad_en: new Date() },
    select: { id: true },
  });
  return anuncio?.id ?? null;
}
