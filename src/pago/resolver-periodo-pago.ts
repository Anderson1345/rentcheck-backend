import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  ConceptoPago,
  EstadoContrato,
  EstadoPago,
  RolSolicitante,
} from '@prisma/client';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import {
  type ConOtrosCobros,
  exigirCobroCorresponde,
  exigirQueQuepaEnElCobro,
} from '../common/otros-cobros.util';
import {
  exigirQueQuepaEnElSaldo,
  mesDelSaldoAnterior,
  saldoAnteriorDe,
} from '../common/saldo-anterior.util';

function mismoMesUTC(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth()
  );
}

/** Lo mismo dicho a quien reporta (inquilino) y a quien anota (arrendador). */
const TEXTOS = {
  [RolSolicitante.INQUILINO]: {
    programado: (dia: string) =>
      `Tu contrato aún no está activo (empieza el ${dia}); todavía no puedes reportar pagos.`,
    cancelado: 'Este contrato fue cancelado; no puedes reportar pagos.',
    cerrado: 'No puedes reportar pagos, tu contrato ya no está activo.',
  },
  [RolSolicitante.ARRENDADOR]: {
    programado: (dia: string) =>
      `El contrato aún no está activo (empieza el ${dia}); todavía no puedes anotar pagos.`,
    cancelado: 'Este contrato fue cancelado; no puedes anotar pagos.',
    cerrado:
      'El contrato ya no está activo: solo puedes anotar el pago de un mes que quedó debiendo, y debes decir cuál.',
  },
} as const;

/**
 * Un contrato PROGRAMADO (aún no empieza) o CANCELADO no admite pagos: 409 `CONTRATO_NO_ACTIVO`.
 * Es la misma regla de `POST /pagos` (RP19-A la extrajo para reutilizarla en el lector de comprobantes).
 */
export function exigirContratoAdmitePagos(
  contrato: { estado: EstadoContrato; fecha_inicio: Date },
  quien: RolSolicitante = RolSolicitante.INQUILINO,
): void {
  if (
    contrato.estado === EstadoContrato.PROGRAMADO ||
    contrato.estado === EstadoContrato.CANCELADO
  ) {
    throw new ConflictException({
      codigo: 'CONTRATO_NO_ACTIVO',
      mensaje:
        contrato.estado === EstadoContrato.PROGRAMADO
          ? TEXTOS[quien].programado(
              contrato.fecha_inicio.toISOString().slice(0, 10),
            )
          : TEXTOS[quien].cancelado,
    });
  }
}

/**
 * Período que cubre un pago de un contrato, a partir de los períodos que calculó `calcularEstadoCuenta`:
 * el pedido (400 `PERIODO_INVALIDO` si no es de este contrato, 409 `PERIODO_YA_PAGADO` si ya está pagado)
 * o, sin pedido, el no pagado más antiguo (409 `SIN_PERIODOS_PENDIENTES` si no hay). Con el contrato ya no
 * activo (B-38) solo se admite un período explícito que haya quedado VENCIDO o PARCIAL al cierre
 * (409 `CONTRATO_NO_ACTIVO`). Función pura: el orden de las reglas es el que tenía `PagoService.crear`.
 */
export function resolverPeriodoDePago(
  periodos: PeriodoEstadoCuenta[],
  periodoSolicitado: Date | undefined,
  estadoContrato: EstadoContrato,
  quien: RolSolicitante = RolSolicitante.INQUILINO,
): PeriodoEstadoCuenta {
  let periodoEncontrado: PeriodoEstadoCuenta | undefined;

  if (periodoSolicitado) {
    periodoEncontrado = periodos.find((periodo) =>
      mismoMesUTC(periodo.periodo, periodoSolicitado),
    );
    if (!periodoEncontrado) {
      throw new BadRequestException({
        codigo: 'PERIODO_INVALIDO',
        mensaje:
          'El período indicado no corresponde a ningún período del contrato.',
      });
    }
    if (periodoEncontrado.estado === 'PAGADO') {
      throw new ConflictException({
        codigo: 'PERIODO_YA_PAGADO',
        mensaje: 'El período indicado ya está pagado.',
      });
    }
  } else {
    periodoEncontrado = periodos.find((periodo) => periodo.estado !== 'PAGADO');
    if (!periodoEncontrado) {
      throw new ConflictException({
        codigo: 'SIN_PERIODOS_PENDIENTES',
        mensaje: 'No hay períodos pendientes de pago para este contrato.',
      });
    }
  }

  // B-38: con el contrato ya no activo, solo se permite reportar un período explícito que haya quedado
  // VENCIDO o PARCIAL al cierre.
  if (estadoContrato !== EstadoContrato.ACTIVO) {
    const permitidoPorCierre =
      periodoSolicitado !== undefined &&
      (periodoEncontrado.estado === 'VENCIDO' ||
        periodoEncontrado.estado === 'PARCIAL');
    if (!permitidoPorCierre) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje: TEXTOS[quien].cerrado,
      });
    }
  }

  return periodoEncontrado;
}

/**
 * Todas las reglas de un pago de un contrato, en su orden: el contrato admite pagos, la fecha no es anterior al
 * inicio y el período se puede pagar. Es la misma para el reporte del inquilino y para lo que anota el arrendador.
 * Con `elegido` (el período resuelto antes de bloquear el contrato) el pago nunca se corre a otro mes: si ese ya
 * no se puede pagar, falla.
 * Un abono al saldo de antes o a un cobro aparte no elige mes: no pasa de lo que falta y se admite aunque el contrato
 * ya haya terminado.
 */
export function periodoParaPago(
  contrato: {
    estado: EstadoContrato;
    fecha_inicio: Date;
    cuentas_desde: Date | null;
    saldo_anterior_centavos: number | null;
    pagos: {
      concepto: ConceptoPago;
      estado: EstadoPago;
      monto_centavos: number;
    }[];
  } & ConOtrosCobros,
  periodos: PeriodoEstadoCuenta[],
  pago: {
    fecha: Date;
    periodo?: Date;
    concepto?: ConceptoPago;
    cobro_arreglo_id?: string;
    monto_centavos: number;
  },
  quien: RolSolicitante,
  elegido?: Date,
): Date {
  exigirContratoAdmitePagos(contrato, quien);
  if (pago.fecha.getTime() < contrato.fecha_inicio.getTime()) {
    throw new BadRequestException({
      codigo: 'FECHA_REPORTADA_ANTERIOR_A_INICIO',
      mensaje:
        'La fecha reportada no puede ser anterior a la fecha de inicio del contrato.',
    });
  }
  exigirCobroCorresponde(pago);
  if (pago.concepto && pago.concepto !== ConceptoPago.CANON) {
    if (pago.concepto === ConceptoPago.SALDO_ANTERIOR) {
      exigirQueQuepaEnElSaldo(saldoAnteriorDe(contrato), pago.monto_centavos);
    } else {
      exigirQueQuepaEnElCobro(
        contrato,
        pago.cobro_arreglo_id,
        pago.monto_centavos,
      );
    }
    // Un mes fuera de la cuenta: ni aquí ni en una app vieja se confunde con el arriendo de uno.
    return mesDelSaldoAnterior(contrato.cuentas_desde ?? contrato.fecha_inicio);
  }
  const { periodo } = resolverPeriodoDePago(
    periodos,
    pago.periodo,
    contrato.estado,
    quien,
  );
  if (elegido && elegido.getTime() !== periodo.getTime()) {
    resolverPeriodoDePago(periodos, elegido, contrato.estado, quien);
    return elegido;
  }
  return periodo;
}
