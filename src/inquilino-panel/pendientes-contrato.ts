import {
  ConceptoPago,
  EstadoActaEntrega,
  EstadoPago,
  EstadoParte,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import { resumirPendientes } from '../common/pendientes.util';
import {
  type porResponder,
  SELECT_POR_RESPONDER_DEL_INQUILINO,
} from '../common/por-responder';
import { idsDeLasUltimas } from '../entrega/vista-entrega';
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
  ...SELECT_POR_RESPONDER_DEL_INQUILINO,
  // También las respondidas: una versión reemplazada sigue ENVIADA y solo se sabe mirando las otras (BK4 J1).
  actas_entrega: {
    where: { estado: { not: EstadoActaEntrega.EN_ARMADO } },
    orderBy: [{ enviada_en: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      momento: true,
      version: true,
      estado: true,
      enviada_en: true,
    },
  },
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
    id: true;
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
  espera: Awaited<ReturnType<typeof porResponder>>,
): PendientesDelInquilinoDto {
  /** Lo de este contrato, sin repetir de cuál es. */
  const suyos = <T extends { contrato_id: string }>(cosas: T[]) =>
    resumirPendientes(
      cosas.filter((x) => x.contrato_id === contrato.id),
      ({ contrato_id, ...cosa }) => {
        void contrato_id;
        return cosa;
      },
    );
  const sinResponder = contrato.pagos
    .filter(
      (p) =>
        p.registrado_por === RolSolicitante.ARRENDADOR &&
        p.estado === EstadoPago.APROBADO &&
        p.respuesta_inquilino === null,
    )
    .sort((a, b) => a.creado_en.getTime() - b.creado_en.getTime());
  const ultimas = idsDeLasUltimas(contrato.actas_entrega);
  const entregas = contrato.actas_entrega.filter(
    ({ id, estado }) => estado === EstadoActaEntrega.ENVIADA && ultimas.has(id),
  );
  return {
    anulaciones_por_responder: resumirPendientes(
      contrato.anulaciones_paz_y_salvo,
      ({ id, ...a }) => ({ anulacion_id: id, ...a }),
    ),
    arreglos_por_responder: resumirPendientes(contrato.arreglos, (a) => ({
      solicitud_id: a.id,
      resuelta_en: a.resuelta_en!,
    })),
    cobros_por_responder: suyos(espera.cobros),
    entregas_por_responder: resumirPendientes(entregas, (a) => ({
      acta_id: a.id,
      momento: a.momento,
      version: a.version,
      enviada_en: a.enviada_en!,
    })),
    acuerdos_por_responder: suyos(espera.acuerdos),
    cuotas_vencidas: suyos(espera.cuotas),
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
