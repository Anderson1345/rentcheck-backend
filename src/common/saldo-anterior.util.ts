import { ConflictException } from '@nestjs/common';
import type { ConceptoPago, EstadoPago, Prisma } from '@prisma/client';
import {
  abonadoPorAcuerdos,
  type AcuerdoParaCuenta,
  SELECT_ACUERDOS_PARA_CUENTA,
} from './acuerdo-cuenta.util';
import { sumar } from './sumar';

/**
 * El saldo de antes (BK1 F3): lo que se debía cuando el arriendo entró a RentCheck. No es un mes: no pone el
 * contrato en mora ni entra en `resumirDeuda`. Todo en centavos.
 */
export interface SaldoAnterior {
  inicial: number;
  pagado: number;
  pendiente: number;
}

/** Lo justo para `saldoAnteriorDe`. */
export const SELECT_PARA_SALDO_ANTERIOR = {
  saldo_anterior_centavos: true,
  pagos: { select: { concepto: true, estado: true, monto_centavos: true } },
  acuerdos_pago: SELECT_ACUERDOS_PARA_CUENTA,
} as const satisfies Prisma.ContratoSelect;

/** Además de los pagos con su concepto (los trae todo select de la cuenta): el saldo y si hay desacuerdo abierto. */
export const SELECT_RESUMEN_SALDO_ANTERIOR = {
  saldo_anterior_centavos: true,
  desacuerdos: {
    where: { pago_id: null, resuelto_en: null },
    select: { id: true },
    take: 1,
  },
} as const satisfies Prisma.ContratoSelect;

/** null si el contrato no tiene saldo de antes. Solo suma lo APROBADO, también en las cuotas de un acuerdo. */
export function saldoAnteriorDe(contrato: {
  saldo_anterior_centavos: number | null;
  pagos: {
    concepto: ConceptoPago;
    estado: EstadoPago;
    monto_centavos: number;
  }[];
  acuerdos_pago: AcuerdoParaCuenta[];
}): SaldoAnterior | null {
  const inicial = contrato.saldo_anterior_centavos;
  if (inicial === null) {
    return null;
  }
  const pagado =
    sumar(
      contrato.pagos
        .filter(
          (p) => p.concepto === 'SALDO_ANTERIOR' && p.estado === 'APROBADO',
        )
        .map((p) => p.monto_centavos),
    ) +
    abonadoPorAcuerdos(contrato.acuerdos_pago, { concepto: 'SALDO_ANTERIOR' });
  return { inicial, pagado, pendiente: Math.max(0, inicial - pagado) };
}

/** El `periodo` con que se guarda un abono al saldo: el mes anterior a `cuentas_desde`, que no es de la cuenta. */
export function mesDelSaldoAnterior(cuentasDesde: Date): Date {
  return new Date(
    Date.UTC(cuentasDesde.getUTCFullYear(), cuentasDesde.getUTCMonth() - 1, 1),
  );
}

/** 409 si el contrato no tiene saldo de antes o si el abono pasa de lo que falta. */
export function exigirQueQuepaEnElSaldo(
  saldo: SaldoAnterior | null,
  montoCentavos: number,
): void {
  if (!saldo) {
    throw new ConflictException({
      codigo: 'SIN_SALDO_ANTERIOR',
      mensaje: 'Este contrato no tiene un saldo de antes.',
    });
  }
  if (montoCentavos > saldo.pendiente) {
    throw new ConflictException({
      codigo: 'SUPERA_EL_SALDO',
      mensaje: 'El abono es mayor que lo que falta del saldo de antes.',
      detalles: { pendiente_centavos: saldo.pendiente },
    });
  }
}

/** Lo que llevan las respuestas de cuenta y de contrato; null si no hay saldo de antes. */
export function resumenSaldoAnterior(
  contrato: Parameters<typeof saldoAnteriorDe>[0] & { desacuerdos: unknown[] },
): (SaldoAnterior & { en_desacuerdo: boolean }) | null {
  const saldo = saldoAnteriorDe(contrato);
  return saldo && { ...saldo, en_desacuerdo: contrato.desacuerdos.length > 0 };
}
