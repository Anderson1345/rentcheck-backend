import { ConflictException } from '@nestjs/common';
import {
  Desacuerdo,
  MedioHecho,
  Prisma,
  ResolucionDesacuerdo,
  RolSolicitante,
  TipoDesacuerdo,
} from '@prisma/client';
import {
  ClienteDeTransaccion,
  QuienHizo,
  registrarHecho,
} from '../../hecho/registrar-hecho';

/** El desacuerdo más reciente de un pago (abierto o cerrado) con sus versiones, de la primera a la última. */
export const INCLUDE_DESACUERDO = {
  desacuerdos: {
    orderBy: { abierto_en: 'desc' },
    take: 1,
    include: { versiones: { orderBy: { creado_en: 'asc' } } },
  },
} as const satisfies Prisma.PagoInclude;

/** Qué desacuerdo cierra cada resolución y quién es la parte que cede. Nadie puede ceder por la otra. */
export const REGLA_DE_RESOLUCION: Record<
  ResolucionDesacuerdo,
  { tipo: TipoDesacuerdo; cede: RolSolicitante }
> = {
  SI_LO_RECIBI: { tipo: 'NO_LO_RECIBI', cede: 'ARRENDADOR' },
  ME_EQUIVOQUE: { tipo: 'NO_LO_RECIBI', cede: 'INQUILINO' },
  SI_FUE_ASI: { tipo: 'NO_LO_ENTREGUE', cede: 'INQUILINO' },
  // Solo la escribe `anular`.
  PAGO_ANULADO: { tipo: 'NO_LO_ENTREGUE', cede: 'ARRENDADOR' },
  ESTA_BIEN: { tipo: 'NO_DEBIO_ANULARSE', cede: 'INQUILINO' },
};

export function errorSinDesacuerdo() {
  return new ConflictException({
    codigo: 'SIN_DESACUERDO_ABIERTO',
    mensaje: 'Este pago no tiene un desacuerdo abierto.',
  });
}

/** El desacuerdo abierto de un pago. Para decidir algo con él, léelo con el contrato ya bloqueado. */
export function desacuerdoAbierto(
  tx: Pick<Prisma.TransactionClient, 'desacuerdo'>,
  pagoId: string,
): Promise<Desacuerdo | null> {
  return tx.desacuerdo.findFirst({
    where: { pago_id: pagoId, resuelto_en: null },
  });
}

export interface NuevaVersion {
  autor: RolSolicitante;
  texto?: string | null;
  foto_ruta?: string | null;
}

/** De dónde sale la versión: la app o un enlace privado. */
export function medioDe(quien: QuienHizo): MedioHecho {
  return quien.actor === 'SISTEMA'
    ? MedioHecho.SISTEMA
    : (quien.medio ?? MedioHecho.APP);
}

/**
 * Abre un desacuerdo con sus primeras versiones y registra el hecho. Quien llama ya bloqueó el contrato y comprobó
 * que no hay otro abierto (la base también lo impide con un índice único parcial).
 */
export async function abrirDesacuerdo(
  tx: ClienteDeTransaccion,
  datos: {
    contrato_id: string;
    pago_id: string;
    tipo: TipoDesacuerdo;
    abierto_por: RolSolicitante;
    quien: QuienHizo;
    versiones: NuevaVersion[];
  },
): Promise<void> {
  const ahora = Date.now();
  await tx.desacuerdo.create({
    data: {
      contrato_id: datos.contrato_id,
      pago_id: datos.pago_id,
      tipo: datos.tipo,
      abierto_por: datos.abierto_por,
      abierto_en: new Date(ahora),
      versiones: {
        create: datos.versiones.map((version, i) => ({
          ...version,
          medio: medioDe(datos.quien),
          // Un milisegundo entre una y otra: conservan el orden en que se cuentan.
          creado_en: new Date(ahora + i),
        })),
      },
    },
    select: { id: true },
  });
  await registrarHecho(tx, {
    tipo: 'DESACUERDO_ABIERTO',
    contrato_id: datos.contrato_id,
    pago_id: datos.pago_id,
    quien: datos.quien,
    antes: null,
    despues: { tipo: datos.tipo },
  });
}

/** Cierra un desacuerdo abierto (escritura condicionada) y registra el hecho. */
export async function cerrarDesacuerdo(
  tx: ClienteDeTransaccion,
  desacuerdo: Pick<Desacuerdo, 'id' | 'tipo' | 'contrato_id' | 'pago_id'>,
  resolucion: ResolucionDesacuerdo,
  quien: QuienHizo,
): Promise<void> {
  const { count } = await tx.desacuerdo.updateMany({
    where: { id: desacuerdo.id, resuelto_en: null },
    data: {
      resuelto_en: new Date(),
      resuelto_por: REGLA_DE_RESOLUCION[resolucion].cede,
      resolucion,
    },
  });
  if (count === 0) {
    throw errorSinDesacuerdo();
  }
  await registrarHecho(tx, {
    tipo: 'DESACUERDO_RESUELTO',
    contrato_id: desacuerdo.contrato_id,
    pago_id: desacuerdo.pago_id ?? undefined,
    quien,
    antes: { tipo: desacuerdo.tipo },
    despues: { resolucion },
  });
}
