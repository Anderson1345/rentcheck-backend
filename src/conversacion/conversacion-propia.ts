import { ConflictException, NotFoundException } from '@nestjs/common';
import {
  EstadoConversacion,
  type Prisma,
  RolSolicitante,
} from '@prisma/client';
import type { QuienMira } from '../common/quien-mira';
import { hayBloqueo } from '../reporte/bloqueo';

// Lo que necesita cualquiera que escriba en una conversación: también H7, al unirla con un contrato.

const SELECT_TOMADA = {
  id: true,
  anuncio_id: true,
  inquilino_id: true,
  estado: true,
  contrato_id: true,
  whatsapp_arrendador_en: true,
  whatsapp_inquilino_en: true,
  leida_arrendador_en: true,
  leida_inquilino_en: true,
  anuncio: {
    select: {
      arrendador_id: true,
      unidad_id: true,
      unidad: { select: { nombre: true } },
    },
  },
} as const satisfies Prisma.ConversacionSelect;

/** La conversación con su fila bloqueada: nada de aquí cambia hasta que termine la transacción. */
export interface ConversacionTomada extends Omit<
  Prisma.ConversacionGetPayload<{ select: typeof SELECT_TOMADA }>,
  'anuncio'
> {
  arrendador_id: string;
  unidad_id: string;
  /** Como la llama su dueño: nunca en nada que vea quien busca. */
  unidad_nombre: string;
  /** Las dos cuentas siguen abiertas, y ninguna se puede cerrar hasta que termine la transacción. */
  cuentas_abiertas: Record<RolSolicitante, boolean>;
}

export const laOtraParte = (rol: RolSolicitante): RolSolicitante =>
  rol === RolSolicitante.ARRENDADOR
    ? RolSolicitante.INQUILINO
    : RolSolicitante.ARRENDADOR;

export const conversacionNoEsta = () =>
  new NotFoundException('Conversación no encontrada');

/** El filtro de lo propio, por el id del token. */
export const deQuien = ({
  rol,
  id,
}: QuienMira): Prisma.ConversacionWhereInput =>
  rol === RolSolicitante.ARRENDADOR
    ? { anuncio: { arrendador_id: id } }
    : { inquilino_id: id };

/** Quiénes son las dos partes, que nunca cambian. Lo ajeno y lo inexistente dan el mismo 404. */
export async function conversacionPropia(
  db: Pick<Prisma.TransactionClient, 'conversacion'>,
  conversacionId: string,
  quien: QuienMira,
): Promise<{
  id: string;
  anuncio_id: string;
  arrendador_id: string;
  inquilino_id: string;
}> {
  const conversacion = await db.conversacion.findFirst({
    where: { id: conversacionId, ...deQuien(quien) },
    select: {
      id: true,
      anuncio_id: true,
      inquilino_id: true,
      anuncio: { select: { arrendador_id: true } },
    },
  });
  if (!conversacion) throw conversacionNoEsta();
  const { anuncio, ...partes } = conversacion;
  return { ...partes, ...anuncio };
}

/** Bloquea la fila de una cuenta, sin estorbar a quien solo la nombra. Dice si sigue abierta. */
async function cuentaAbierta(
  tx: Prisma.TransactionClient,
  rol: RolSolicitante,
  id: string,
): Promise<boolean> {
  const [cuenta] = await (rol === RolSolicitante.ARRENDADOR
    ? tx.$queryRaw<
        { baja_en: Date | null }[]
      >`SELECT baja_en FROM "Arrendador" WHERE id = ${id}::uuid FOR SHARE`
    : tx.$queryRaw<
        { baja_en: Date | null }[]
      >`SELECT baja_en FROM "Inquilino" WHERE id = ${id}::uuid FOR SHARE`);
  return cuenta?.baja_en === null;
}

/** Quien arrienda y luego quien busca. Dice cuáles siguen abiertas; ninguna se puede cerrar hasta que termine la transacción. */
export async function bloquearCuentas(
  tx: Prisma.TransactionClient,
  partes: { arrendador_id: string; inquilino_id: string },
): Promise<Record<RolSolicitante, boolean>> {
  return {
    ARRENDADOR: await cuentaAbierta(tx, 'ARRENDADOR', partes.arrendador_id),
    INQUILINO: await cuentaAbierta(tx, 'INQUILINO', partes.inquilino_id),
  };
}

/**
 * Por aquí empieza TODO lo que cambia una conversación. Orden fijo de bloqueos: las cuentas (quien arrienda y quien busca) y
 * luego la conversación. Con ella bloqueada ya no se bloquea el anuncio ni se escribe una fila que lo nombre (tampoco una
 * alerta con `anuncio_id`): quien cierra un anuncio va al revés, y se trabarían.
 */
export async function tomarConversacion(
  tx: Prisma.TransactionClient,
  conversacionId: string,
  quien: QuienMira,
): Promise<ConversacionTomada> {
  const cuentas_abiertas = await bloquearCuentas(
    tx,
    await conversacionPropia(tx, conversacionId, quien),
  );
  if (!cuentas_abiertas[quien.rol]) throw conversacionNoEsta();
  await tx.$queryRaw`SELECT id FROM "Conversacion" WHERE id = ${conversacionId}::uuid FOR UPDATE`;
  const fila = await tx.conversacion.findUnique({
    where: { id: conversacionId },
    select: SELECT_TOMADA,
  });
  if (!fila) throw conversacionNoEsta();
  const { anuncio, ...conversacion } = fila;
  return {
    ...conversacion,
    arrendador_id: anuncio.arrendador_id,
    unidad_id: anuncio.unidad_id,
    unidad_nombre: anuncio.unidad.nombre,
    cuentas_abiertas,
  };
}

/** La misma respuesta para todas las causas: a quien bloquearon no se le dice. */
const noPuedesEscribir = () =>
  new ConflictException({
    codigo: 'NO_PUEDES_ESCRIBIR',
    mensaje: 'Ya no puedes escribir en esta conversación.',
  });

/** `tomarConversacion` y, además, abierta, sin bloqueos entre los dos y con las dos cuentas abiertas. */
export async function tomarParaEscribir(
  tx: Prisma.TransactionClient,
  conversacionId: string,
  quien: QuienMira,
): Promise<ConversacionTomada> {
  const tomada = await tomarConversacion(tx, conversacionId, quien);
  if (
    tomada.estado !== EstadoConversacion.ABIERTA ||
    !tomada.cuentas_abiertas[laOtraParte(quien.rol)] ||
    (await hayBloqueo(tx, tomada.arrendador_id, tomada.inquilino_id))
  ) {
    throw noPuedesEscribir();
  }
  return tomada;
}
