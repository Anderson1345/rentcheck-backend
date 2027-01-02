import { HttpException } from '@nestjs/common';
import {
  ConceptoPago,
  type IntentoPagoEnLinea,
  MotivoPorAclarar,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import { cuotasConEstado } from '../common/acuerdo-cuenta.util';
import { faltaFueraDelAcuerdo } from '../common/estado-cuenta.util';
import {
  otrosCobrosDe,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import {
  mesDelSaldoAnterior,
  saldoAnteriorDe,
} from '../common/saldo-anterior.util';
import { exigirAbonoPosible } from '../pago/abono-saldo';
import {
  exigirContratoAdmitePagos,
  periodoParaPago,
} from '../pago/resolver-periodo-pago';
import type { LoQueSePaga } from './en-curso';

export const SELECT_PARA_LO_QUE_FALTA = {
  ...SELECT_PARA_ESTADO_CUENTA,
  ...SELECT_OTROS_COBROS,
} as const satisfies Prisma.ContratoSelect;
type Contrato = Prisma.ContratoGetPayload<{
  select: typeof SELECT_PARA_LO_QUE_FALTA;
}>;

/**
 * Exactamente lo que falta de algo, con las mismas funciones de la cuenta; `null` si ya no se debe por aquí (el cobro se
 * perdonó, el acuerdo se dejó). De un mes, solo lo que no está en un acuerdo: lo demás se paga por cuotas.
 */
export function loQueFalta(
  contrato: Contrato,
  { concepto, periodo, cobro_arreglo_id, cuota_id }: LoQueSePaga,
  hoy: Date,
): number | null {
  switch (concepto) {
    case 'CANON': {
      const mes = periodosDelContrato(contrato, hoy).find(
        (p) => p.periodo.getTime() === periodo?.getTime(),
      );
      return mes ? faltaFueraDelAcuerdo(mes) : null;
    }
    case 'SALDO_ANTERIOR':
      return saldoAnteriorDe(contrato)?.pendiente ?? null;
    case 'ARREGLO':
      return (
        otrosCobrosDe(contrato).find(
          (c) => c.cobro_arreglo_id === cobro_arreglo_id,
        )?.pendiente ?? null
      );
    case 'CUOTA_ACUERDO': {
      for (const { estado, cuotas } of contrato.acuerdos_pago) {
        const cuota = cuotasConEstado(cuotas, hoy).find(
          (c) => c.id === cuota_id,
        );
        if (!cuota) continue;
        return estado === 'VIGENTE' || cuota.pendiente_centavos === 0
          ? cuota.pendiente_centavos
          : null;
      }
      return null;
    }
  }
}

/** Con las reglas y los errores de `POST /pagos`: qué se paga y cuánto es. El valor nunca lo dice quien paga. */
export function loQueSeVaAPagar(
  contrato: Contrato,
  pedido: {
    concepto?: ConceptoPago;
    periodo?: Date;
    cobro_arreglo_id?: string;
    cuota_id?: string;
  },
  hoy: Date,
): { periodo_del_pago: Date; valor_centavos: number } {
  const concepto = pedido.concepto ?? ConceptoPago.CANON;
  // Con un centavo basta para saber si procede: lo que falta se calcula después.
  const periodo_del_pago = periodoParaPago(
    contrato,
    periodosDelContrato(contrato, hoy),
    { ...pedido, fecha: hoy, monto_centavos: 1 },
    RolSolicitante.INQUILINO,
  );
  const falta = loQueFalta(
    contrato,
    { ...pedido, concepto, periodo: periodo_del_pago },
    hoy,
  );
  if (!falta) {
    throw new Error('Un pago que procede siempre tiene algo por pagar.');
  }
  return { periodo_del_pago, valor_centavos: falta };
}

/** El mes que lleva el pago: el suyo, o el de antes de la cuenta si no paga un mes. */
export const periodoDelPago = (
  contrato: { cuentas_desde: Date | null; fecha_inicio: Date },
  { periodo }: Pick<IntentoPagoEnLinea, 'periodo'>,
): Date =>
  periodo ??
  mesDelSaldoAnterior(contrato.cuentas_desde ?? contrato.fecha_inicio);

/**
 * Por qué lo que se aprobó ya no se puede aplicar, o `null` si se debe exactamente eso. Es la misma comprobación de aprobar
 * un pago (`exigirAbonoPosible`) y, para un mes, la de reportarlo. Quien llama ya bloqueó el contrato.
 */
export async function porQueNoSePuede(
  tx: Prisma.TransactionClient,
  contrato: Contrato & { id: string },
  intento: IntentoPagoEnLinea,
  hoy: Date,
): Promise<MotivoPorAclarar | null> {
  const falta = loQueFalta(contrato, intento, hoy);
  try {
    exigirContratoAdmitePagos(contrato);
    if (intento.concepto === ConceptoPago.CANON) {
      periodoParaPago(
        contrato,
        periodosDelContrato(contrato, hoy),
        {
          fecha: hoy,
          periodo: intento.periodo!,
          monto_centavos: intento.valor_centavos,
        },
        RolSolicitante.INQUILINO,
      );
    } else {
      await exigirAbonoPosible(tx, {
        ...intento,
        periodo: periodoDelPago(contrato, intento),
        monto_centavos: intento.valor_centavos,
      });
    }
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const { codigo } = error.getResponse() as { codigo?: string };
    if (codigo === 'CONTRATO_NO_ACTIVO') {
      return MotivoPorAclarar.CONTRATO_NO_SIGUE;
    }
    // Lo que pasó a un acuerdo no se pagó: ahora se debe por cuotas.
    return falta === 0 && !codigo?.endsWith('EN_ACUERDO')
      ? MotivoPorAclarar.YA_ESTABA_PAGADO
      : MotivoPorAclarar.CAMBIO_LO_QUE_FALTA;
  }
  return falta === intento.valor_centavos
    ? null
    : MotivoPorAclarar.CAMBIO_LO_QUE_FALTA;
}
