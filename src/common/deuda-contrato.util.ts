import { EstadoContrato } from '@prisma/client';
import {
  calcularEstadoCuenta,
  DatosIncrementoParaEstadoCuenta,
  DatosPagoParaEstadoCuenta,
  PeriodoEstadoCuenta,
} from './estado-cuenta.util';
import { fechaFinParaEstadoCuenta } from './terminacion.util';

/** Lo que `calcularEstadoCuenta` necesita de un contrato del portal del inquilino. */
export interface ContratoParaCuenta {
  estado: EstadoContrato;
  fecha_inicio: Date;
  fecha_fin: Date;
  dia_pago: number;
  canon_centavos: number;
  terminacionAnticipadaConfirmadaEn: Date | null;
  terminacion_fecha_efectiva: Date | null;
  incrementos_ipc: DatosIncrementoParaEstadoCuenta[];
  pagos: DatosPagoParaEstadoCuenta[];
}

/**
 * Select de Prisma con lo justo para calcular la cuenta de un contrato (los campos de
 * `ContratoParaCuenta`). Los incrementos van con `canon_anterior_centavos`, como exige
 * `calcularEstadoCuenta`.
 */
export const SELECT_PARA_CUENTA = {
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  dia_pago: true,
  canon_centavos: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  incrementos_ipc: {
    select: {
      fecha_aplicacion: true,
      canon_anterior_centavos: true,
      canon_nuevo_centavos: true,
    },
    orderBy: { fecha_aplicacion: 'asc' },
  },
  pagos: { select: { periodo: true, estado: true, monto_centavos: true } },
} as const;

/**
 * Períodos del contrato hasta `hoy`. Un contrato terminado anticipadamente no genera períodos
 * después de su fecha efectiva (`fechaFinParaEstadoCuenta`).
 */
export function periodosDeContrato(
  contrato: ContratoParaCuenta,
  hoy: Date,
): PeriodoEstadoCuenta[] {
  return calcularEstadoCuenta(
    {
      fecha_inicio: contrato.fecha_inicio,
      fecha_fin: fechaFinParaEstadoCuenta({
        estado: contrato.estado,
        fecha_fin: contrato.fecha_fin,
        terminacionAnticipadaConfirmadaEn:
          contrato.terminacionAnticipadaConfirmadaEn,
        terminacion_fecha_efectiva: contrato.terminacion_fecha_efectiva,
      }),
      dia_pago: contrato.dia_pago,
      canon_centavos: contrato.canon_centavos,
    },
    contrato.incrementos_ipc,
    contrato.pagos,
    hoy,
  );
}

export interface ResumenDeuda {
  /** Períodos en mora: VENCIDO o PARCIAL (la regla del panel ACTIVO). */
  vencidos: PeriodoEstadoCuenta[];
  cantidad: number;
  total_pendiente_centavos: number;
}

/** La deuda vencida de un contrato: los períodos VENCIDO o PARCIAL y lo que falta por pagar. */
export function resumirDeuda(periodos: PeriodoEstadoCuenta[]): ResumenDeuda {
  const vencidos = periodos.filter(
    (p) => p.estado === 'VENCIDO' || p.estado === 'PARCIAL',
  );
  return {
    vencidos,
    cantidad: vencidos.length,
    total_pendiente_centavos: vencidos.reduce(
      (suma, p) =>
        suma +
        Math.max(0, p.canon_vigente_centavos - p.monto_aprobado_centavos),
      0,
    ),
  };
}

/**
 * Regla 11 ampliada (P1-B1): los datos de recaudo y la llave Bre-B se muestran al inquilino con el
 * contrato ACTIVO o, ya cerrado (VENCIDO o TERMINADO_ANTICIPADAMENTE), mientras le quede al menos un
 * período vencido sin pagar. Con un contrato PROGRAMADO o CANCELADO no se muestran.
 */
export function recaudoVisible(
  estado: EstadoContrato,
  periodosVencidos: number,
): boolean {
  if (estado === EstadoContrato.ACTIVO) {
    return true;
  }
  return (
    (estado === EstadoContrato.VENCIDO ||
      estado === EstadoContrato.TERMINADO_ANTICIPADAMENTE) &&
    periodosVencidos > 0
  );
}
