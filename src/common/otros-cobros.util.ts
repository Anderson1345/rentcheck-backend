import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  ConceptoPago,
  EstadoCobroArreglo,
  type EstadoContrato,
  EstadoPago,
  type Prisma,
  SentidoCobroArreglo,
} from '@prisma/client';
import {
  abonadoPorAcuerdos,
  acuerdoEnLaCuenta,
  SELECT_ACUERDOS_PARA_CUENTA,
} from './acuerdo-cuenta.util';
import { descuentosPorVenir, saldoAFavorDe } from './descuento-canon.util';
import type { ExtrasDeCuenta, PeriodoEstadoCuenta } from './estado-cuenta.util';
import { sumar } from './sumar';

/**
 * Los cobros aparte (BK2 G3): la parte de un arreglo que quien vive ahí aceptó pagar. No son un mes, no ponen el
 * contrato en mora ni entran en `resumirDeuda`. Uno que no se ha aceptado no se lee: no es deuda.
 */
export const SELECT_OTROS_COBROS = {
  acuerdos_pago: SELECT_ACUERDOS_PARA_CUENTA,
  cobros_arreglo: {
    where: {
      estado: EstadoCobroArreglo.ACEPTADO,
      sentido: SentidoCobroArreglo.LO_PAGA_EL_INQUILINO,
    },
    orderBy: [{ cerrado_en: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      solicitud_id: true,
      creado_en: true,
      cerrado_en: true,
      valor_centavos: true,
      perdonado_centavos: true,
      solicitud: { select: { titulo: true } },
      pagos: {
        where: { estado: EstadoPago.APROBADO },
        select: { monto_centavos: true },
      },
    },
  },
} satisfies Prisma.ContratoSelect;

export type ConOtrosCobros = Prisma.ContratoGetPayload<{
  select: typeof SELECT_OTROS_COBROS;
}>;

/** Todo en centavos. */
export interface OtroCobro {
  cobro_arreglo_id: string;
  solicitud_id: string;
  titulo: string | null;
  total: number;
  pagado: number;
  /** Casi siempre 0: solo si después de perdonar lo que faltaba se anuló un pago (BK3 H1). */
  perdonado: number;
  pendiente: number;
  /** Cuándo se aceptó. */
  desde: Date;
}

export function otrosCobrosDe({
  cobros_arreglo,
  acuerdos_pago,
}: ConOtrosCobros): OtroCobro[] {
  return cobros_arreglo.map((c) => {
    const pagado =
      sumar(c.pagos.map((p) => p.monto_centavos)) +
      abonadoPorAcuerdos(acuerdos_pago, {
        concepto: 'ARREGLO',
        cobro_arreglo_id: c.id,
      });
    const perdonado = c.perdonado_centavos ?? 0;
    return {
      cobro_arreglo_id: c.id,
      solicitud_id: c.solicitud_id,
      titulo: c.solicitud.titulo,
      total: c.valor_centavos,
      pagado,
      perdonado,
      pendiente: Math.max(0, c.valor_centavos - pagado - perdonado),
      desde: c.cerrado_en ?? c.creado_en,
    };
  });
}

/** Lo que llevan las respuestas de cuenta además de los meses. */
export function loAparteDeLaCuenta(
  contrato: ConOtrosCobros & ExtrasDeCuenta & { estado: EstadoContrato },
  periodos: PeriodoEstadoCuenta[],
  hoy: Date,
) {
  return {
    acuerdo_vigente: acuerdoEnLaCuenta(contrato.acuerdos_pago, hoy),
    otros_cobros: otrosCobrosDe(contrato),
    descuentos_por_venir: descuentosPorVenir(
      periodos,
      contrato.descuentos_canon,
    ),
    saldo_a_favor_centavos: saldoAFavorDe(
      contrato.estado,
      periodos,
      contrato.descuentos_canon,
    ),
  };
}

/** Un pago dice a qué cobro abona si, y solo si, es de un arreglo. */
export function exigirCobroCorresponde(pago: {
  concepto?: ConceptoPago;
  cobro_arreglo_id?: string | null;
}): void {
  const esDeArreglo = pago.concepto === ConceptoPago.ARREGLO;
  if (esDeArreglo !== Boolean(pago.cobro_arreglo_id)) {
    throw new BadRequestException({
      codigo: 'COBRO_INVALIDO',
      mensaje: esDeArreglo
        ? 'Di qué cobro de un arreglo estás pagando.'
        : 'Solo el pago de un arreglo lleva `cobro_arreglo_id`.',
    });
  }
}

/** 409 si ese cobro no está aceptado en este contrato o si el pago pasa de lo que falta. */
export function exigirQueQuepaEnElCobro(
  contrato: ConOtrosCobros,
  cobroId: string | null | undefined,
  montoCentavos: number,
): void {
  const cobro = otrosCobrosDe(contrato).find(
    (c) => c.cobro_arreglo_id === cobroId,
  );
  if (!cobro) {
    throw new ConflictException({
      codigo: 'SIN_COBRO_POR_PAGAR',
      mensaje: 'Ese cobro no se debe: no lo han aceptado o ya se perdonó.',
    });
  }
  if (montoCentavos > cobro.pendiente) {
    throw new ConflictException({
      codigo: 'SUPERA_EL_COBRO',
      mensaje: 'El pago es mayor que lo que falta de ese cobro.',
      detalles: { pendiente_centavos: cobro.pendiente },
    });
  }
}
