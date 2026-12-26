import {
  ActorHecho,
  EstadoAnuncio,
  EstadoConversacion,
  EstadoVisita,
  MotivoCierreAnuncio,
  MotivoCierreConversacion,
  type Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import {
  type ClienteDeTransaccion,
  type QuienHizo,
  registrarHecho,
} from '../hecho/registrar-hecho';

export interface CierreDeAnuncio {
  motivo: MotivoCierreAnuncio;
  /** Quién hizo lo que lo cierra: quien arrienda, o `SISTEMA`. */
  quien: QuienHizo;
  /** El contrato que lo cierra, si se arrendó. La conversación que ya lo tenga en `contrato_id` sigue abierta. */
  contratoId?: string;
}

const VISITAS_ABIERTAS = [
  EstadoVisita.PROPUESTA,
  EstadoVisita.CONFIRMADA,
] as const;

const aRol = (quien: QuienHizo): RolSolicitante | null =>
  quien.actor === ActorHecho.SISTEMA ? null : quien.actor;

/**
 * ÚNICA forma de cerrar un anuncio (BK3 H2). Cierra sus conversaciones abiertas, cancela las visitas que estaban
 * pendientes en ellas y le avisa una vez a cada persona. Va en la transacción de lo que lo cierra, con la unidad ya
 * bloqueada si esa transacción también la toca. Devuelve false, sin escribir nada, si ya estaba cerrado: dos caminos a la
 * vez no lo cierran dos veces.
 *
 * Si se cierra por un contrato que salió de una conversación, une las dos (`Conversacion.contrato_id`) ANTES de llamarla.
 */
export async function cerrarAnuncio(
  tx: ClienteDeTransaccion,
  anuncioId: string,
  { motivo, quien, contratoId }: CierreDeAnuncio,
): Promise<boolean> {
  const ahora = new Date();
  const [anuncio] = await tx.anuncio.updateManyAndReturn({
    where: { id: anuncioId, cerrado_en: null },
    data: {
      estado: EstadoAnuncio.CERRADO,
      cerrado_en: ahora,
      motivo_cierre: motivo,
      contrato_id: contratoId,
    },
    select: { arrendador_id: true },
  });
  if (!anuncio) return false;
  // Las cuentas antes que las conversaciones, como quien escribe y quien cierra su cuenta.
  await tx.$queryRaw`
    SELECT i.id FROM "Inquilino" i JOIN "Conversacion" c ON c.inquilino_id = i.id
    WHERE c.anuncio_id = ${anuncioId}::uuid ORDER BY i.id FOR KEY SHARE OF i`;
  const delAnuncio = {
    contrato_id: null,
    arrendador_id: anuncio.arrendador_id,
    unidad_id: null,
    quien,
  };
  await registrarHecho(tx, {
    ...delAnuncio,
    tipo: 'ANUNCIO_CERRADO',
    antes: null,
    despues: { anuncio: anuncioId, motivo },
  });

  const seArrendo = motivo === MotivoCierreAnuncio.SE_ARRENDO;
  const motivoDeConversacion = seArrendo
    ? MotivoCierreConversacion.SE_ARRENDO
    : MotivoCierreConversacion.ANUNCIO_QUITADO;
  const cerradas = await tx.conversacion.updateManyAndReturn({
    where: {
      anuncio_id: anuncioId,
      estado: EstadoConversacion.ABIERTA,
      ...menosLaDelContrato(contratoId),
    },
    data: {
      estado: EstadoConversacion.CERRADA,
      motivo_cierre: motivoDeConversacion,
      cerrada_en: ahora,
    },
    select: { id: true, inquilino_id: true },
  });
  for (const { id } of cerradas) {
    await registrarHecho(tx, {
      ...delAnuncio,
      tipo: 'CONVERSACION_CERRADA',
      antes: null,
      despues: { conversacion: id, motivo: motivoDeConversacion },
    });
  }

  // También las de una conversación que ya estaba cerrada: ninguna visita sigue en pie sin el anuncio.
  const sinVisita = new Set<string>();
  for (const estado of VISITAS_ABIERTAS) {
    const canceladas = await tx.visita.updateManyAndReturn({
      where: {
        estado,
        conversacion: {
          anuncio_id: anuncioId,
          ...menosLaDelContrato(contratoId),
        },
      },
      data: {
        estado: EstadoVisita.CANCELADA,
        cancelada_por: aRol(quien),
        cerrada_en: ahora,
      },
      select: { conversacion_id: true, escogido: true },
    });
    for (const { conversacion_id, escogido } of canceladas) {
      if (escogido && escogido > ahora) sinVisita.add(conversacion_id);
      await registrarHecho(tx, {
        ...delAnuncio,
        tipo: 'VISITA_CAMBIO_ESTADO',
        antes: { estado },
        despues: {
          conversacion: conversacion_id,
          estado: EstadoVisita.CANCELADA,
        },
      });
    }
  }

  const conCuenta = await tx.inquilino.findMany({
    where: {
      id: { in: cerradas.map(({ inquilino_id }) => inquilino_id) },
      baja_en: null,
    },
    select: { id: true },
  });
  const abiertas = new Set(conCuenta.map(({ id }) => id));
  for (const { id, inquilino_id } of cerradas) {
    if (!abiertas.has(inquilino_id)) continue;
    const yLaVisita = sinVisita.has(id)
      ? ' La visita que tenías quedó cancelada: no vayas.'
      : '';
    await crearAlerta(tx, {
      inquilino_id,
      conversacion_id: id,
      anuncio_id: anuncioId,
      ...(seArrendo
        ? {
            tipo: TipoAlerta.ANUNCIO_ARRENDADO,
            mensaje: `Ya se arrendó un lugar por el que preguntaste.${yLaVisita} Todavía puedes leer la conversación.`,
          }
        : {
            tipo: TipoAlerta.CONVERSACION_CERRADA,
            mensaje: `Se quitó el anuncio de un lugar por el que preguntaste.${yLaVisita} Todavía puedes leer la conversación.`,
          }),
    });
  }
  return true;
}

/** `not` a secas deja por fuera las que tienen `contrato_id` nulo, que son casi todas. */
function menosLaDelContrato(
  contratoId: string | undefined,
): Prisma.ConversacionWhereInput {
  return contratoId
    ? { OR: [{ contrato_id: null }, { contrato_id: { not: contratoId } }] }
    : {};
}
