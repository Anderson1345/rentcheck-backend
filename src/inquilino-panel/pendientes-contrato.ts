import {
  ConceptoPago,
  EstadoPago,
  EstadoParte,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import { resumirPendientes } from '../common/pendientes.util';
import { textoDelMes } from '../servicio/al-dia.util';
import { esDelUltimoReparto } from '../servicio/reparto/parte.util';
import type { PendientesDelInquilinoDto } from './dto/contrato-lista-inquilino.dto';

/** Lo que se lee de los pagos, además de lo que pide la cuenta, para saber cuáles faltan por responder. */
export const SELECT_PAGO_POR_RESPONDER = {
  id: true,
  registrado_por: true,
  respuesta_inquilino: true,
  fecha_reportada: true,
  creado_en: true,
} as const satisfies Prisma.PagoSelect;

/** Va dentro de la lectura de los contratos: una consulta por tabla, no una por contrato. */
export const SELECT_PENDIENTES_DEL_CONTRATO = {
  desacuerdos: {
    where: { resuelto_en: null },
    select: { id: true, pago_id: true, tipo: true, abierto_en: true },
    orderBy: [{ abierto_en: 'asc' }, { id: 'asc' }],
  },
  partes_factura: {
    where: {
      estado: EstadoParte.POR_DAR,
      reparto: { factura: { anulada_en: null } },
    },
    select: {
      id: true,
      valor_centavos: true,
      entregado_centavos: true,
      reparto: {
        select: {
          version: true,
          factura: {
            select: {
              id: true,
              servicio: true,
              mes: true,
              vence: true,
              repartos: { select: { version: true } },
            },
          },
        },
      },
    },
    orderBy: [{ reparto: { creado_en: 'asc' } }, { id: 'asc' }],
  },
} satisfies Prisma.ContratoSelect;

type ContratoConPendientes = Prisma.ContratoGetPayload<{
  select: typeof SELECT_PENDIENTES_DEL_CONTRATO & {
    pagos: {
      select: typeof SELECT_PAGO_POR_RESPONDER & {
        estado: true;
        periodo: true;
        concepto: true;
        monto_centavos: true;
        medio: true;
      };
    };
  };
}>;

/** Lo que le toca al inquilino en un contrato (BK1-C). */
export function pendientesDelContrato(
  contrato: ContratoConPendientes,
): PendientesDelInquilinoDto {
  const sinResponder = contrato.pagos
    .filter(
      (p) =>
        p.registrado_por === RolSolicitante.ARRENDADOR &&
        p.estado === EstadoPago.APROBADO &&
        p.respuesta_inquilino === null,
    )
    .sort((a, b) => a.creado_en.getTime() - b.creado_en.getTime());
  return {
    pagos_anotados_sin_responder: resumirPendientes(sinResponder, (p) => ({
      pago_id: p.id,
      concepto: p.concepto,
      mes: p.concepto === ConceptoPago.CANON ? textoDelMes(p.periodo) : null,
      monto_centavos: p.monto_centavos,
      medio: p.medio,
      fecha_reportada: p.fecha_reportada,
    })),
    desacuerdos_abiertos: resumirPendientes(contrato.desacuerdos, (d) => ({
      desacuerdo_id: d.id,
      pago_id: d.pago_id,
      tipo: d.tipo,
      abierto_en: d.abierto_en,
    })),
    partes_por_dar: resumirPendientes(
      contrato.partes_factura.filter(esDelUltimoReparto),
      ({ id, valor_centavos, entregado_centavos, reparto: { factura } }) => ({
        parte_id: id,
        factura_id: factura.id,
        servicio: factura.servicio,
        mes: textoDelMes(factura.mes),
        falta_centavos: valor_centavos - entregado_centavos,
        vence: factura.vence,
      }),
    ),
  };
}
