import { BadRequestException, ConflictException } from '@nestjs/common';
import { EstadoContrato } from '@prisma/client';
import type { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';

function mismoMesUTC(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth()
  );
}

/**
 * Un contrato PROGRAMADO (aún no empieza) o CANCELADO no admite pagos: 409 `CONTRATO_NO_ACTIVO`.
 * Es la misma regla de `POST /pagos` (RP19-A la extrajo para reutilizarla en el lector de comprobantes).
 */
export function exigirContratoAdmitePagos(contrato: {
  estado: EstadoContrato;
  fecha_inicio: Date;
}): void {
  if (
    contrato.estado === EstadoContrato.PROGRAMADO ||
    contrato.estado === EstadoContrato.CANCELADO
  ) {
    throw new ConflictException({
      codigo: 'CONTRATO_NO_ACTIVO',
      mensaje:
        contrato.estado === EstadoContrato.PROGRAMADO
          ? `Tu contrato aún no está activo (empieza el ${contrato.fecha_inicio.toISOString().slice(0, 10)}); todavía no puedes reportar pagos.`
          : 'Este contrato fue cancelado; no puedes reportar pagos.',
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
        mensaje: 'No puedes reportar pagos, tu contrato ya no está activo.',
      });
    }
  }

  return periodoEncontrado;
}
