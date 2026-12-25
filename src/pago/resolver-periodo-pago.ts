import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  ConceptoPago,
  EstadoContrato,
  EstadoPago,
  RolSolicitante,
} from '@prisma/client';
import {
  type AcuerdoParaCuenta,
  acuerdoVigente,
  cuotasConEstado,
  enAcuerdo,
  laQueToca,
  type QueSeDebe,
} from '../common/acuerdo-cuenta.util';
import {
  faltaFueraDelAcuerdo,
  type PeriodoEstadoCuenta,
} from '../common/estado-cuenta.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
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

const enUnAcuerdo = (cuota_id: string | null) =>
  new ConflictException({
    codigo: 'MES_EN_ACUERDO',
    mensaje:
      'Eso ya se está pagando en un acuerdo. Paga la cuota que toca y se abona ahí.',
    detalles: { cuota_id },
  });

/** Queda algo de este mes por pagar directo, por fuera de un acuerdo de pago. */
export const sePagaDirecto = (periodo: PeriodoEstadoCuenta): boolean =>
  periodo.estado !== 'PAGADO' &&
  (!periodo.acuerdo || faltaFueraDelAcuerdo(periodo) > 0);

/** 409 MES_EN_ACUERDO si el pago de un mes toca lo que ya está en cuotas. */
export function exigirMesFueraDelAcuerdo(
  periodo: PeriodoEstadoCuenta | undefined,
  montoCentavos: number,
): void {
  if (periodo?.acuerdo && montoCentavos > faltaFueraDelAcuerdo(periodo)) {
    throw enUnAcuerdo(periodo.acuerdo.cuota_id);
  }
}

/** Lo mismo para el saldo de antes y los cobros, que entran completos. */
export function exigirFueraDelAcuerdo(
  acuerdos: AcuerdoParaCuenta[],
  que: QueSeDebe,
  hoy: Date,
): void {
  const cubierto = enAcuerdo(acuerdos, que, hoy);
  if (cubierto && cubierto.falta_centavos > 0) {
    throw enUnAcuerdo(cubierto.cuota_id);
  }
}

/** Un pago dice qué cuota paga si, y solo si, es de un acuerdo. */
function exigirCuotaCorresponde(pago: {
  concepto?: ConceptoPago;
  cuota_id?: string;
}): void {
  const esDeCuota = pago.concepto === ConceptoPago.CUOTA_ACUERDO;
  if (esDeCuota !== Boolean(pago.cuota_id)) {
    throw new BadRequestException({
      codigo: 'CUOTA_INVALIDA',
      mensaje: esDeCuota
        ? 'Di qué cuota del acuerdo estás pagando.'
        : 'Solo el pago de una cuota lleva `cuota_id`.',
    });
  }
}

/** La cuota es del acuerdo vigente y el pago cabe en ella. Con `enOrden`, además, las anteriores ya están completas. */
export function exigirQueQuepaEnLaCuota(
  acuerdos: AcuerdoParaCuenta[],
  cuotaId: string | null | undefined,
  montoCentavos: number,
  hoy: Date,
  enOrden: boolean,
): void {
  const cuotas = cuotasConEstado(acuerdoVigente(acuerdos)?.cuotas ?? [], hoy);
  const cuota = cuotas.find((c) => c.id === cuotaId);
  if (!cuota || cuota.pendiente_centavos === 0) {
    throw new ConflictException({
      codigo: 'SIN_CUOTA_POR_PAGAR',
      mensaje: 'Esa cuota ya está paga o su acuerdo ya no está vigente.',
    });
  }
  const toca = laQueToca(cuotas);
  if (enOrden && toca !== cuota.id) {
    throw new ConflictException({
      codigo: 'CUOTA_ANTERIOR_PENDIENTE',
      mensaje: 'Primero hay que completar la cuota anterior.',
      detalles: { cuota_id: toca },
    });
  }
  if (montoCentavos > cuota.pendiente_centavos) {
    throw new ConflictException({
      codigo: 'SUPERA_LA_CUOTA',
      mensaje: 'El pago es mayor que lo que falta de esa cuota.',
      detalles: { pendiente_centavos: cuota.pendiente_centavos },
    });
  }
}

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
 * o, sin pedido, el no pagado más antiguo que no esté en un acuerdo de pago (409 `MES_EN_ACUERDO` si solo quedan esos, 409 `SIN_PERIODOS_PENDIENTES` si no hay). Con el contrato ya no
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
    if (!sePagaDirecto(periodoEncontrado)) {
      throw enUnAcuerdo(periodoEncontrado.acuerdo?.cuota_id ?? null);
    }
  } else {
    periodoEncontrado = periodos.find(sePagaDirecto);
    if (!periodoEncontrado) {
      const cubierto = periodos.find((periodo) => periodo.estado !== 'PAGADO');
      if (cubierto) throw enUnAcuerdo(cubierto.acuerdo?.cuota_id ?? null);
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
 * Un abono al saldo de antes, a un cobro aparte o a una cuota no elige mes: no pasa de lo que falta y se admite aunque el contrato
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
    cuota_id?: string;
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
  exigirCuotaCorresponde(pago);
  if (pago.concepto && pago.concepto !== ConceptoPago.CANON) {
    const hoy = hoyEnBogota();
    const { concepto, cobro_arreglo_id, monto_centavos } = pago;
    exigirFueraDelAcuerdo(
      contrato.acuerdos_pago,
      { concepto, cobro_arreglo_id },
      hoy,
    );
    if (concepto === ConceptoPago.SALDO_ANTERIOR) {
      exigirQueQuepaEnElSaldo(saldoAnteriorDe(contrato), monto_centavos);
    } else if (concepto === ConceptoPago.ARREGLO) {
      exigirQueQuepaEnElCobro(contrato, cobro_arreglo_id, monto_centavos);
    } else {
      exigirQueQuepaEnLaCuota(
        contrato.acuerdos_pago,
        pago.cuota_id,
        monto_centavos,
        hoy,
        true,
      );
    }
    // Un mes fuera de la cuenta: ni aquí ni en una app vieja se confunde con el arriendo de uno.
    return mesDelSaldoAnterior(contrato.cuentas_desde ?? contrato.fecha_inicio);
  }
  let mes = resolverPeriodoDePago(
    periodos,
    pago.periodo,
    contrato.estado,
    quien,
  );
  if (elegido && elegido.getTime() !== mes.periodo.getTime()) {
    mes = resolverPeriodoDePago(periodos, elegido, contrato.estado, quien);
  }
  exigirMesFueraDelAcuerdo(mes, pago.monto_centavos);
  return mes.periodo;
}
