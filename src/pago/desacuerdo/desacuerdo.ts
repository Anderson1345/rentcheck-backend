import { ConflictException, Logger } from '@nestjs/common';
import {
  Desacuerdo,
  MedioHecho,
  Prisma,
  ResolucionDesacuerdo,
  RolSolicitante,
  TipoDesacuerdo,
  VersionDesacuerdo,
} from '@prisma/client';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { firmarTolerante } from '../../common/firma-tolerante';
import {
  ClienteDeTransaccion,
  QuienHizo,
  registrarHecho,
} from '../../hecho/registrar-hecho';
import type { DesacuerdoDto } from './dto';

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
  { tipos: TipoDesacuerdo[]; cede: RolSolicitante }
> = {
  SI_LO_RECIBI: { tipos: ['NO_LO_RECIBI'], cede: 'ARRENDADOR' },
  ME_EQUIVOQUE: { tipos: ['NO_LO_RECIBI'], cede: 'INQUILINO' },
  SI_FUE_ASI: { tipos: ['NO_LO_ENTREGUE'], cede: 'INQUILINO' },
  // Solo la escribe `anular`.
  PAGO_ANULADO: { tipos: ['NO_LO_ENTREGUE'], cede: 'ARRENDADOR' },
  ESTA_BIEN: {
    tipos: ['NO_DEBIO_ANULARSE', 'SALDO_NO_ES_ASI'],
    cede: 'INQUILINO',
  },
  // Solo la escribe la corrección del saldo de antes.
  SALDO_CORREGIDO: { tipos: ['SALDO_NO_ES_ASI'], cede: 'ARRENDADOR' },
};

export function errorSinDesacuerdo() {
  return new ConflictException({
    codigo: 'SIN_DESACUERDO_ABIERTO',
    mensaje: 'No hay un desacuerdo abierto.',
  });
}

export function errorDesacuerdoYaAbierto() {
  return new ConflictException({
    codigo: 'DESACUERDO_YA_ABIERTO',
    mensaje: 'Ya hay un desacuerdo abierto sobre esto.',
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

/** El desacuerdo abierto sobre el saldo de antes de un contrato (el único que no es de un pago). */
export function desacuerdoDeSaldoAbierto(
  tx: Pick<Prisma.TransactionClient, 'desacuerdo'>,
  contratoId: string,
): Promise<Desacuerdo | null> {
  return tx.desacuerdo.findFirst({
    where: { contrato_id: contratoId, pago_id: null, resuelto_en: null },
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
    /** null: es sobre el saldo de antes. */
    pago_id: string | null;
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
    pago_id: datos.pago_id ?? undefined,
    quien: datos.quien,
    antes: null,
    despues: { tipo: datos.tipo },
  });
}

/** Agrega lo que cuenta una parte a un desacuerdo abierto y registra el hecho. Lo ya contado no se toca. */
export async function agregarVersion(
  tx: ClienteDeTransaccion,
  desacuerdo: Desacuerdo,
  version: NuevaVersion,
  quien: QuienHizo,
): Promise<void> {
  await tx.versionDesacuerdo.create({
    data: {
      ...version,
      desacuerdo_id: desacuerdo.id,
      medio: medioDe(quien),
      creado_en: new Date(),
    },
  });
  await registrarHecho(tx, {
    tipo: 'DESACUERDO_VERSION_AGREGADA',
    contrato_id: desacuerdo.contrato_id,
    pago_id: desacuerdo.pago_id ?? undefined,
    quien,
    antes: null,
    despues: { tipo: desacuerdo.tipo, con_foto: Boolean(version.foto_ruta) },
  });
}

/** Forma pública de un desacuerdo: las fotos con URL firmada, nunca la ruta. */
export async function exponerDesacuerdo(
  desacuerdo: (Desacuerdo & { versiones: VersionDesacuerdo[] }) | undefined,
  almacenamiento: AlmacenamientoService,
  logger: Logger,
): Promise<DesacuerdoDto | null> {
  if (!desacuerdo) {
    return null;
  }
  return {
    id: desacuerdo.id,
    tipo: desacuerdo.tipo,
    abierto_por: desacuerdo.abierto_por,
    abierto_en: desacuerdo.abierto_en,
    resuelto_en: desacuerdo.resuelto_en,
    resuelto_por: desacuerdo.resuelto_por,
    resolucion: desacuerdo.resolucion,
    versiones: await Promise.all(
      desacuerdo.versiones.map(async (version) => ({
        id: version.id,
        autor: version.autor,
        medio: version.medio,
        texto: version.texto,
        foto_url: await firmarTolerante(
          almacenamiento,
          version.foto_ruta,
          logger,
          `la foto de la versión ${version.id}`,
        ),
        creado_en: version.creado_en,
      })),
    ),
  };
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
