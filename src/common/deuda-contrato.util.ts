import { EstadoContrato } from '@prisma/client';
import {
  calcularCuenta,
  DatosIncrementoParaEstadoCuenta,
  DatosPagoParaEstadoCuenta,
  estaEnMora,
  extrasDe,
  type ExtrasDeCuenta,
  PeriodoEstadoCuenta,
  SELECT_EXTRAS_DE_CUENTA,
} from './estado-cuenta.util';
import { sumarDiasUTC } from './fechas-contrato.util';
import { sumar } from './sumar';
import { fechaFinParaEstadoCuenta } from './terminacion.util';
import { faltaDelMes } from './valor-del-mes.util';

/** Con todo lo que cambia la cuenta: así se lee siempre de la base. */
export type ContratoConExtras = ContratoParaCuenta & ExtrasDeCuenta;

/** Lo que la cuenta necesita de cualquier contrato. Los de la base usan `ContratoConExtras`. */
export interface ContratoParaCuenta extends Partial<ExtrasDeCuenta> {
  estado: EstadoContrato;
  fecha_inicio: Date;
  fecha_fin: Date;
  dia_pago: number;
  canon_centavos: number;
  cuentas_desde: Date | null;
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
  ...SELECT_EXTRAS_DE_CUENTA,
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  dia_pago: true,
  canon_centavos: true,
  cuentas_desde: true,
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
  pagos: {
    select: {
      periodo: true,
      estado: true,
      monto_centavos: true,
      medio: true,
      concepto: true,
    },
  },
} as const;

/**
 * Períodos del contrato hasta `hoy`. Un contrato terminado anticipadamente no genera períodos
 * después de su fecha efectiva (`fechaFinParaEstadoCuenta`).
 */
export function periodosDeContrato(
  contrato: ContratoConExtras,
  hoy: Date,
): PeriodoEstadoCuenta[] {
  return calcularCuenta(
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
      cuentas_desde: contrato.cuentas_desde,
    },
    contrato.incrementos_ipc,
    contrato.pagos,
    contrato,
    hoy,
  );
}

/** Tope de seguridad de períodos pagados por adelantado que se miran hacia delante. */
const MAXIMO_PERIODOS_ADELANTADOS = 60;

/**
 * El próximo período por pagar de un contrato ACTIVO o PROGRAMADO: el primero sin pagar cuya fecha límite no ha
 * pasado (lo ya vencido es mora: `resumirDeuda`). `calcularEstadoCuenta` solo genera períodos hasta el día que
 * recibe, así que si los generados ya están pagados o vencidos se le pide el siguiente. null si no queda ninguno.
 */
export function proximoPeriodoPorPagar(
  contrato: ContratoParaCuenta,
  hoy: Date,
): PeriodoEstadoCuenta | null {
  if (
    contrato.estado !== EstadoContrato.ACTIVO &&
    contrato.estado !== EstadoContrato.PROGRAMADO
  ) {
    return null;
  }
  // Desde el primer mes que existe: antes del inicio o de `cuentas_desde` no se genera ninguno.
  let corte = new Date(
    Math.max(
      hoy.getTime(),
      contrato.fecha_inicio.getTime(),
      contrato.cuentas_desde?.getTime() ?? 0,
    ),
  );
  for (let i = 0; i < MAXIMO_PERIODOS_ADELANTADOS; i += 1) {
    const periodos = periodosDeContrato(
      { ...contrato, ...extrasDe(contrato) },
      corte,
    );
    const proximo = periodos.find(
      (p) => p.fecha_limite.getTime() >= hoy.getTime() && p.estado !== 'PAGADO',
    );
    if (proximo) {
      return proximo;
    }
    const ultimo = periodos.at(-1);
    if (!ultimo) {
      return null;
    }
    const siguiente = sumarDiasUTC(ultimo.fecha_limite, 1);
    // No se generó ningún período nuevo: el contrato ya no tiene más.
    if (siguiente.getTime() <= corte.getTime()) {
      return null;
    }
    corte = siguiente;
  }
  return null;
}

export interface ResumenDeuda {
  /** Los que están en mora (`estaEnMora`). */
  vencidos: PeriodoEstadoCuenta[];
  cantidad: number;
  total_pendiente_centavos: number;
}

/** Los meses vencidos a los que les falta algo, también los que cubre un acuerdo y por eso no son mora. */
export const sinPagar = (
  periodos: PeriodoEstadoCuenta[],
): PeriodoEstadoCuenta[] =>
  periodos.filter((p) => p.estado === 'VENCIDO' || p.estado === 'PARCIAL');

/** La deuda vencida de un contrato: los períodos en mora y lo que falta por pagar. */
export function resumirDeuda(periodos: PeriodoEstadoCuenta[]): ResumenDeuda {
  const vencidos = periodos.filter(estaEnMora);
  return {
    vencidos,
    cantidad: vencidos.length,
    total_pendiente_centavos: sumar(vencidos.map(faltaDelMes)),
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
