import { EstadoContrato } from '@prisma/client';
import { resumirDeuda } from '../common/deuda-contrato.util';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import type { SaldoAnterior } from '../common/saldo-anterior.util';
import { sumar } from '../common/sumar';
import { faltaDelMes } from '../common/valor-del-mes.util';

export type ProcedenciaPazYSalvo =
  | { procede: true }
  | { procede: false; motivo: 'ESTADO_CONTRATO' | 'ACUERDO_VIGENTE' }
  | {
      procede: false;
      motivo: 'DEUDA_VENCIDA';
      cantidad: number;
      /** Dinero siempre en centavos. */
      total_pendiente_centavos: number;
    }
  | { procede: false; motivo: 'PAGO_EN_REVISION' }
  | { procede: false; motivo: 'DESACUERDO_ABIERTO' }
  | {
      procede: false;
      motivo: 'SALDO_ANTERIOR_PENDIENTE';
      total_pendiente_centavos: number;
    }
  | {
      procede: false;
      motivo: 'OTROS_COBROS_PENDIENTES' | 'PARTES_SIN_DAR';
      cantidad: number;
      total_pendiente_centavos: number;
    };

const ESTADOS_QUE_ADMITEN = new Set<EstadoContrato>([
  EstadoContrato.ACTIVO,
  EstadoContrato.VENCIDO,
  EstadoContrato.TERMINADO_ANTICIPADAMENTE,
]);

/**
 * ¿Se puede emitir el paz y salvo con corte en `hoy`? (Regla de N1-B2.)
 * 1. El contrato debe estar ACTIVO, VENCIDO o TERMINADO_ANTICIPADAMENTE (ESTADO_CONTRATO).
 *    Con un acuerdo de pago vigente falta pagar, aunque esté al día (BK2 G5) → ACUERDO_VIGENTE.
 * 2. Ningún período en mora: VENCIDO o PARCIAL (la regla de `resumirDeuda`) ni PENDIENTE con fecha límite
 *    anterior a hoy (si el cálculo aún no lo marcó) → DEUDA_VENCIDA, con cantidad y total pendiente.
 * 3. Ningún período EN_REVISION: un comprobante sin resolver impide certificar → PAGO_EN_REVISION.
 *    También un efectivo por confirmar, que no pone el período en revisión (`pagoPorConfirmar`).
 * 4. Ningún desacuerdo abierto sobre un pago o sobre el saldo de antes → DESACUERDO_ABIERTO.
 * 5. Nada pendiente del saldo de antes → SALDO_ANTERIOR_PENDIENTE.
 * 6. Nada pendiente de un cobro aparte que se aceptó (BK2 G3) → OTROS_COBROS_PENDIENTES. Uno sin responder no bloquea.
 * 7. Solo en el completo (BK1 F13): ninguna parte de un recibo sin dar o sin confirmar → PARTES_SIN_DAR.
 * Los PENDIENTE con fecha límite de hoy o futura y los PAGADO no bloquean. Manda el orden de arriba.
 */
export function evaluarProcedencia(datos: {
  estadoContrato: EstadoContrato;
  periodos: PeriodoEstadoCuenta[];
  hoy: Date;
  conAcuerdoVigente?: boolean;
  pagoPorConfirmar?: boolean;
  desacuerdoAbierto?: boolean;
  saldoAnterior?: SaldoAnterior | null;
  otrosCobros?: { cantidad: number; total_centavos: number };
  partesSinDar?: { cantidad: number; total_centavos: number };
}): ProcedenciaPazYSalvo {
  if (!ESTADOS_QUE_ADMITEN.has(datos.estadoContrato)) {
    return { procede: false, motivo: 'ESTADO_CONTRATO' };
  }

  if (datos.conAcuerdoVigente) {
    return { procede: false, motivo: 'ACUERDO_VIGENTE' };
  }

  const deuda = resumirDeuda(datos.periodos);
  const pendientesVencidos = datos.periodos.filter(
    (p) =>
      p.estado === 'PENDIENTE' &&
      p.fecha_limite.getTime() < datos.hoy.getTime(),
  );
  const cantidad = deuda.cantidad + pendientesVencidos.length;
  if (cantidad > 0) {
    return {
      procede: false,
      motivo: 'DEUDA_VENCIDA',
      cantidad,
      total_pendiente_centavos:
        deuda.total_pendiente_centavos +
        sumar(pendientesVencidos.map(faltaDelMes)),
    };
  }

  if (
    datos.pagoPorConfirmar ||
    datos.periodos.some((p) => p.estado === 'EN_REVISION')
  ) {
    return { procede: false, motivo: 'PAGO_EN_REVISION' };
  }
  if (datos.desacuerdoAbierto) {
    return { procede: false, motivo: 'DESACUERDO_ABIERTO' };
  }
  if (datos.saldoAnterior && datos.saldoAnterior.pendiente > 0) {
    return {
      procede: false,
      motivo: 'SALDO_ANTERIOR_PENDIENTE',
      total_pendiente_centavos: datos.saldoAnterior.pendiente,
    };
  }
  for (const [motivo, falta] of [
    ['OTROS_COBROS_PENDIENTES', datos.otrosCobros],
    ['PARTES_SIN_DAR', datos.partesSinDar],
  ] as const) {
    if (falta && falta.cantidad > 0) {
      return {
        procede: false,
        motivo,
        cantidad: falta.cantidad,
        total_pendiente_centavos: falta.total_centavos,
      };
    }
  }
  return { procede: true };
}
