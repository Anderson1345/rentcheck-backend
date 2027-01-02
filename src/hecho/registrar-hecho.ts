import { NotFoundException } from '@nestjs/common';
import {
  ActorHecho,
  MedioHecho,
  Prisma,
  RolSolicitante,
  TipoHecho,
} from '@prisma/client';
import { ayudaEnCurso } from '../ayudante/contexto';
import { DatosDeHecho } from './hecho.tipos';

/**
 * El cliente de una transacción interactiva. El cliente normal tiene `$connect` y no compila aquí: un hecho
 * se escribe SIEMPRE en la misma transacción que el cambio que cuenta.
 */
export type ClienteDeTransaccion = Prisma.TransactionClient & {
  $connect?: never;
};

/** Quién lo hizo. El sistema (cron, emisión de documentos) no lleva id. */
export type QuienHizo =
  | { actor: typeof ActorHecho.SISTEMA }
  | {
      actor: typeof ActorHecho.ARRENDADOR | typeof ActorHecho.INQUILINO;
      actor_id: string;
      /** Por defecto `APP`; `ENLACE` si respondió desde un enlace privado. */
      medio?: typeof MedioHecho.APP | typeof MedioHecho.ENLACE;
    };

export const SISTEMA: QuienHizo = { actor: ActorHecho.SISTEMA };

export function elArrendador(id: string): QuienHizo {
  return { actor: ActorHecho.ARRENDADOR, actor_id: id };
}

export function elInquilino(id: string): QuienHizo {
  return { actor: ActorHecho.INQUILINO, actor_id: id };
}

export function quienEs(rol: RolSolicitante, id: string): QuienHizo {
  return rol === RolSolicitante.ARRENDADOR ? elArrendador(id) : elInquilino(id);
}

interface Vinculos {
  pago_id?: string;
  solicitud_id?: string;
  documento_emitido_id?: string;
  incremento_id?: string;
  prorroga_id?: string;
}

/** Un hecho, con `antes` y `despues` de la forma exacta de su tipo. */
export type NuevoHecho = {
  [T in TipoHecho]: { tipo: T; quien: QuienHizo } & DatosDeHecho[T] &
    Vinculos &
    (
      | { contrato_id: string }
      | {
          /** Un hecho sin contrato: el dueño y la unidad van explícitos. */
          contrato_id: null;
          arrendador_id: string;
          unidad_id: string | null;
        }
    );
}[TipoHecho];

/**
 * Por cuál acceso lo hizo alguien que le ayuda a quien arrienda (BK4 J3), o null. Lo bloquea hasta que termine la transacción:
 * si el dueño lo quitó hace un instante, no queda nada a medias.
 */
async function accesoDeQuienAyuda(
  tx: ClienteDeTransaccion,
  quien: QuienHizo,
): Promise<string | null> {
  const ayuda = ayudaEnCurso();
  if (
    !ayuda ||
    quien.actor !== ActorHecho.ARRENDADOR ||
    quien.actor_id !== ayuda.dueno_id
  ) {
    return null;
  }
  const vivo = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "AccesoAyudante"
    WHERE id = ${ayuda.acceso_id}::uuid AND quitado_en IS NULL AND aceptado_en IS NOT NULL
    FOR SHARE`;
  if (vivo.length === 0) throw new NotFoundException();
  return ayuda.acceso_id;
}

function aJson(valor: object | null) {
  return valor === null ? Prisma.DbNull : (valor as Prisma.InputJsonObject);
}

/**
 * ÚNICO punto de escritura del registro de hechos (BK1 F1). Con `contrato_id`, el dueño y la unidad salen del
 * contrato. Quien llama registra SOLO si su escritura condicionada se aplicó (`count` = 1): si dos peticiones o
 * dos tareas compiten, la que pierde no registra nada.
 */
export async function registrarHecho(
  tx: ClienteDeTransaccion,
  hecho: NuevoHecho,
): Promise<void> {
  // El tipo ya lo impide; esto lo asegura si alguien lo fuerza con un cast.
  if (typeof (tx as { $connect?: unknown }).$connect === 'function') {
    throw new Error('Un hecho se registra con el cliente de la transacción.');
  }
  const lugar =
    hecho.contrato_id === null
      ? { arrendador_id: hecho.arrendador_id, unidad_id: hecho.unidad_id }
      : await tx.contrato.findUniqueOrThrow({
          where: { id: hecho.contrato_id },
          select: { arrendador_id: true, unidad_id: true },
        });
  const { quien } = hecho;
  const esSistema = quien.actor === ActorHecho.SISTEMA;
  await tx.hecho.create({
    data: {
      ...lugar,
      contrato_id: hecho.contrato_id,
      tipo: hecho.tipo,
      actor: quien.actor,
      actor_id: esSistema ? null : quien.actor_id,
      medio: esSistema ? MedioHecho.SISTEMA : (quien.medio ?? MedioHecho.APP),
      ayudante_id: await accesoDeQuienAyuda(tx, quien),
      pago_id: hecho.pago_id,
      solicitud_id: hecho.solicitud_id,
      documento_emitido_id: hecho.documento_emitido_id,
      incremento_id: hecho.incremento_id,
      prorroga_id: hecho.prorroga_id,
      antes: aJson(hecho.antes),
      despues: aJson(hecho.despues),
      ocurrido_en: new Date(),
    },
    select: { id: true },
  });
}
