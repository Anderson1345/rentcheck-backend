import { ResultadoExtraccionTransaccion } from './evento-wompi';
import { leerReferenciaPago } from './referencia-pago';

export type EstadoPagoLocal =
  'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'REEMPLAZADO' | 'ANULADO';

export interface PagoParaDecision {
  id: string;
  estado: EstadoPagoLocal;
  montoCentavos: number;
}

export type AccionEvento =
  'CONFIRMAR_PAGO' | 'RECHAZAR_INTENTO' | 'IGNORAR' | 'REVISION_MANUAL';

export type MotivoDecision =
  | 'PAGO_NO_ENCONTRADO'
  | 'REFERENCIA_INVALIDA'
  | 'REFERENCIA_NO_COINCIDE'
  | 'ESTADO_NO_FINAL'
  | 'MONTO_NO_COINCIDE'
  | 'YA_APROBADO'
  | 'ESTADO_PAGO_NO_PERMITE'
  | 'APROBADO_POR_PASARELA'
  | 'RECHAZADO_POR_PASARELA'
  | 'ANULADO_POR_PASARELA'
  | 'ANULACION_DE_PAGO_APROBADO'
  | 'SIN_EFECTO';

export type DatosEventoWompi = Extract<
  ResultadoExtraccionTransaccion,
  { ok: true }
>['datos'];

export interface EntradaDecisionEvento {
  pago: PagoParaDecision | null;
  datosEvento: DatosEventoWompi;
}

export interface DecisionEvento {
  accion: AccionEvento;
  motivo: MotivoDecision;
}

function decision(
  accion: AccionEvento,
  motivo: MotivoDecision,
): DecisionEvento {
  return { accion, motivo };
}

export function decidirAccionPorEvento(
  entrada: EntradaDecisionEvento,
): DecisionEvento {
  try {
    const { pago, datosEvento } = entrada;
    if (pago === null) {
      return decision('REVISION_MANUAL', 'PAGO_NO_ENCONTRADO');
    }

    const referencia = leerReferenciaPago(datosEvento.referencia);
    if (referencia === null) {
      return decision('REVISION_MANUAL', 'REFERENCIA_INVALIDA');
    }
    if (referencia.pagoId !== pago.id) {
      return decision('REVISION_MANUAL', 'REFERENCIA_NO_COINCIDE');
    }

    if (
      datosEvento.estado === 'PENDING' ||
      datosEvento.estado === 'DESCONOCIDO'
    ) {
      return decision('IGNORAR', 'ESTADO_NO_FINAL');
    }

    switch (datosEvento.estado) {
      case 'APPROVED':
        if (datosEvento.montoCentavos !== pago.montoCentavos) {
          return decision('REVISION_MANUAL', 'MONTO_NO_COINCIDE');
        }
        switch (pago.estado) {
          case 'PENDIENTE':
            return decision('CONFIRMAR_PAGO', 'APROBADO_POR_PASARELA');
          case 'APROBADO':
            return decision('IGNORAR', 'YA_APROBADO');
          case 'RECHAZADO':
          case 'REEMPLAZADO':
          case 'ANULADO':
            return decision('REVISION_MANUAL', 'ESTADO_PAGO_NO_PERMITE');
          default:
            return decision('REVISION_MANUAL', 'ESTADO_PAGO_NO_PERMITE');
        }
      case 'DECLINED':
      case 'ERROR':
        return pago.estado === 'PENDIENTE'
          ? decision('RECHAZAR_INTENTO', 'RECHAZADO_POR_PASARELA')
          : decision('IGNORAR', 'SIN_EFECTO');
      case 'VOIDED':
        if (pago.estado === 'PENDIENTE') {
          return decision('RECHAZAR_INTENTO', 'ANULADO_POR_PASARELA');
        }
        if (pago.estado === 'APROBADO') {
          return decision('REVISION_MANUAL', 'ANULACION_DE_PAGO_APROBADO');
        }
        return decision('IGNORAR', 'SIN_EFECTO');
    }
  } catch {
    return decision('REVISION_MANUAL', 'REFERENCIA_INVALIDA');
  }

  return decision('REVISION_MANUAL', 'ESTADO_PAGO_NO_PERMITE');
}
