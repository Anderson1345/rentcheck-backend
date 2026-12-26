import type { Prisma, RolSolicitante, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import type { ConversacionTomada } from './conversacion-propia';

type Partes = Pick<
  ConversacionTomada,
  'id' | 'arrendador_id' | 'inquilino_id' | 'cuentas_abiertas'
>;

const para = (rol: RolSolicitante, c: Partes) =>
  rol === 'ARRENDADOR'
    ? { arrendador_id: c.arrendador_id }
    : { inquilino_id: c.inquilino_id };

const sinLeer = (rol: RolSolicitante, c: Partes): Prisma.AlertaWhereInput => ({
  ...para(rol, c),
  conversacion_id: c.id,
  leida: false,
});

/** Leer la conversación también es leer sus avisos. */
export async function leerAvisos(
  tx: Pick<Prisma.TransactionClient, 'alerta'>,
  rol: RolSolicitante,
  conversacion: Partes,
): Promise<void> {
  await tx.alerta.updateMany({
    where: sinLeer(rol, conversacion),
    data: { leida: true, leida_en: new Date() },
  });
}

interface Aviso {
  tipo: TipoAlerta;
  /** El de quien busca nunca lleva dirección, nombre del lugar ni quién recibe: sigue ahí aunque la visita se cancele. */
  mensaje: string;
  creado_en?: Date;
}

/**
 * Un aviso sin leer por conversación y persona: mientras haya uno, el que llega no hace falta. Va con la conversación
 * bloqueada, para que varios mensajes a la vez no dejen dos.
 */
export async function avisarSiHaceFalta(
  tx: Prisma.TransactionClient,
  rol: RolSolicitante,
  conversacion: Partes,
  aviso: Aviso,
): Promise<void> {
  const pendientes = await tx.alerta.count({
    where: sinLeer(rol, conversacion),
  });
  if (pendientes > 0) return;
  await avisarSiempre(tx, rol, conversacion, aviso);
}

/** Lo que cambia los planes de alguien (una visita, un cierre) avisa siempre, y ocupa el lugar del que no había leído. */
export async function avisarSiempre(
  tx: Prisma.TransactionClient,
  rol: RolSolicitante,
  conversacion: Partes,
  aviso: Aviso,
): Promise<void> {
  if (!conversacion.cuentas_abiertas[rol]) return;
  await leerAvisos(tx, rol, conversacion);
  await crearAlerta(tx, {
    ...para(rol, conversacion),
    conversacion_id: conversacion.id,
    ...aviso,
  });
}
