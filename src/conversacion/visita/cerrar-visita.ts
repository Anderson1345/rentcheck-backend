import { EstadoVisita, Prisma } from '@prisma/client';
import type { QuienMira } from '../../common/quien-mira';
import { quienEs, registrarHecho } from '../../hecho/registrar-hecho';
import type { ConversacionTomada } from '../conversacion-propia';

/** Como mucho una por conversación (índice único parcial Visita_una_abierta). */
export const VISITAS_EN_PIE = [
  EstadoVisita.CONFIRMADA,
  EstadoVisita.PROPUESTA,
] as const;

const SELECT_CAMBIADA = {
  id: true,
  horarios: true,
  escogido: true,
} as const satisfies Prisma.VisitaSelect;
export type VisitaCambiada = Prisma.VisitaGetPayload<{
  select: typeof SELECT_CAMBIADA;
}> & { antes: EstadoVisita };

/**
 * Pasa a otro estado la visita en pie de una conversación ya bloqueada, y registra el hecho solo si de verdad cambió. Con
 * `id`, únicamente esa. Devuelve null, sin escribir nada, si no estaba en ninguno de los estados `de`.
 */
export async function cerrarVisita(
  tx: Prisma.TransactionClient,
  conversacion: Pick<ConversacionTomada, 'id' | 'arrendador_id'>,
  quien: QuienMira,
  {
    id,
    de,
    a,
    ahora,
  }: {
    id?: string;
    de: readonly EstadoVisita[];
    a: 'CANCELADA' | 'REEMPLAZADA' | 'NO_VINO';
    ahora: Date;
  },
): Promise<VisitaCambiada | null> {
  for (const antes of de) {
    const [cambiada] = await tx.visita.updateManyAndReturn({
      where: { id, conversacion_id: conversacion.id, estado: antes },
      data: {
        estado: a,
        cerrada_en: ahora,
        ...(a === EstadoVisita.CANCELADA ? { cancelada_por: quien.rol } : {}),
      },
      select: SELECT_CAMBIADA,
    });
    if (!cambiada) continue;
    await registrarCambio(tx, conversacion, quien, antes, a);
    return { ...cambiada, antes };
  }
  return null;
}

/** Nunca lleva horarios, ni quién recibe, ni la dirección. */
export async function registrarCambio(
  tx: Prisma.TransactionClient,
  { id, arrendador_id }: Pick<ConversacionTomada, 'id' | 'arrendador_id'>,
  quien: QuienMira,
  antes: EstadoVisita,
  estado: EstadoVisita,
): Promise<void> {
  await registrarHecho(tx, {
    tipo: 'VISITA_CAMBIO_ESTADO',
    contrato_id: null,
    arrendador_id,
    unidad_id: null,
    quien: quienEs(quien.rol, quien.id),
    antes: { estado: antes },
    despues: { conversacion: id, estado },
  });
}
