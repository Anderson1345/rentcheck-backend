import {
  EstadoActaEntrega,
  EstadoAcuerdoPago,
  EstadoAnulacionPazYSalvo,
  EstadoCobroArreglo,
  EstadoSolicitudMantenimiento,
  type Prisma,
  RolSolicitante,
} from '@prisma/client';
import {
  cuotasConEstado,
  cuotaVencida,
  SELECT_ACUERDOS_PARA_CUENTA,
} from './acuerdo-cuenta.util';
import type {
  AcuerdoPorResponderDto,
  CobroPorResponderDto,
  CuotaVencidaDto,
} from './dto-por-responder';

/** Lo que una parte propuso y la otra no ha respondido. Nunca lo que uno mismo propuso. */
const LA_OTRA: Record<RolSolicitante, RolSolicitante> = {
  ARRENDADOR: RolSolicitante.INQUILINO,
  INQUILINO: RolSolicitante.ARRENDADOR,
};

type ConContrato<T> = T & { contrato_id: string };
const primeroLoMasViejo = <T extends { desde: Date }>(cosas: T[]): T[] =>
  cosas.sort((a, b) => a.desde.getTime() - b.desde.getTime());

/**
 * Lo que espera a una de las partes en los contratos de `contrato` y vale igual para los dos roles (BK2 G8): una lectura
 * por bloque, sin importar cuántos sean, y primero lo más viejo.
 */
export async function porResponder(
  db: Prisma.TransactionClient,
  rol: RolSolicitante,
  contrato: Prisma.ContratoWhereInput,
  hoy: Date,
): Promise<{
  cobros: ConContrato<CobroPorResponderDto>[];
  acuerdos: ConContrato<AcuerdoPorResponderDto>[];
  cuotas: ConContrato<CuotaVencidaDto>[];
}> {
  const otra = LA_OTRA[rol];
  const [cobros, acuerdos, cuotas] = await Promise.all([
    db.cobroArreglo.findMany({
      where: {
        contrato,
        OR: [
          { estado: EstadoCobroArreglo.PROPUESTO, propuesto_por: otra },
          { estado: EstadoCobroArreglo.ACEPTADO, quitar_pedido_por: otra },
        ],
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        contrato_id: true,
        solicitud_id: true,
        sentido: true,
        estado: true,
        valor_centavos: true,
        creado_en: true,
        quitar_pedido_en: true,
      },
    }),
    db.acuerdoPago.findMany({
      where: {
        contrato,
        OR: [
          { estado: EstadoAcuerdoPago.PROPUESTO, propuesto_por: otra },
          { estado: EstadoAcuerdoPago.VIGENTE, terminar_pedido_por: otra },
        ],
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        contrato_id: true,
        estado: true,
        propuesto_en: true,
        terminar_pedido_en: true,
      },
    }),
    db.cuotaAcuerdo.findMany({
      where: {
        vence: { lt: hoy },
        acuerdo: { estado: EstadoAcuerdoPago.VIGENTE, contrato },
      },
      orderBy: [{ vence: 'asc' }, { numero: 'asc' }, { id: 'asc' }],
      select: {
        ...SELECT_ACUERDOS_PARA_CUENTA.select.cuotas.select,
        acuerdo: { select: { id: true, contrato_id: true } },
      },
    }),
  ]);
  return {
    cobros: primeroLoMasViejo(
      cobros.map((c) => {
        const propuesta = c.estado === EstadoCobroArreglo.PROPUESTO;
        return {
          contrato_id: c.contrato_id,
          cobro_id: c.id,
          solicitud_id: c.solicitud_id,
          que: propuesta ? 'PROPUESTA' : 'QUITAR_DESCUENTO',
          sentido: c.sentido,
          valor_centavos: c.valor_centavos,
          desde: propuesta ? c.creado_en : (c.quitar_pedido_en ?? c.creado_en),
        };
      }),
    ),
    acuerdos: primeroLoMasViejo(
      acuerdos.map((a) => {
        const propuesta = a.estado === EstadoAcuerdoPago.PROPUESTO;
        return {
          contrato_id: a.contrato_id,
          acuerdo_id: a.id,
          que: propuesta ? 'PROPUESTA' : 'TERMINAR',
          desde: propuesta
            ? a.propuesto_en
            : (a.terminar_pedido_en ?? a.propuesto_en),
        };
      }),
    ),
    cuotas: cuotasConEstado(cuotas, hoy)
      .filter(cuotaVencida)
      .map((c) => ({
        contrato_id: c.acuerdo.contrato_id,
        acuerdo_id: c.acuerdo.id,
        cuota_id: c.id,
        numero: c.numero,
        falta_centavos: c.pendiente_centavos,
        vence: c.vence,
      })),
  };
}

/** Lo que además espera solo a quien vive ahí. Va dentro de la lectura de sus contratos. */
export const SELECT_POR_RESPONDER_DEL_INQUILINO = {
  anulaciones_paz_y_salvo: {
    where: { estado: EstadoAnulacionPazYSalvo.PEDIDA },
    orderBy: [{ pedida_en: 'asc' }, { id: 'asc' }],
    select: { id: true, documento_id: true, pedida_en: true },
  },
  arreglos: {
    // Los de antes de BK2 no guardan su contrato: no se piden de repente respuestas de hace años.
    where: {
      estado: EstadoSolicitudMantenimiento.RESUELTO,
      respuesta_inquilino: null,
      resuelta_en: { not: null },
    },
    orderBy: [{ resuelta_en: 'asc' }, { id: 'asc' }],
    select: { id: true, resuelta_en: true },
  },
  actas_entrega: {
    where: { estado: EstadoActaEntrega.ENVIADA },
    orderBy: [{ enviada_en: 'asc' }, { id: 'asc' }],
    select: { id: true, momento: true, version: true, enviada_en: true },
  },
} satisfies Prisma.ContratoSelect;
