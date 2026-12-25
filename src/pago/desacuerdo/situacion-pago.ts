import type { EstadoPago } from '@prisma/client';

export const SITUACIONES_PAGO = [
  'CONFIRMADO',
  'POR_CONFIRMAR',
  'EN_DESACUERDO',
  'ANULADO',
  'NO_APROBADO',
  'REEMPLAZADO',
] as const;

export type SituacionPago = (typeof SITUACIONES_PAGO)[number];

const POR_ESTADO: Record<EstadoPago, SituacionPago> = {
  PENDIENTE: 'POR_CONFIRMAR',
  APROBADO: 'CONFIRMADO',
  RECHAZADO: 'NO_APROBADO',
  REEMPLAZADO: 'REEMPLAZADO',
  ANULADO: 'ANULADO',
};

/**
 * Lo que se le dice a la persona de un pago. Un desacuerdo abierto manda sobre el estado, pero no cambia la cuenta:
 * para sumar se mira siempre `estado`.
 */
export function situacionDelPago(
  estado: EstadoPago,
  hayDesacuerdoAbierto: boolean,
): SituacionPago {
  return hayDesacuerdoAbierto ? 'EN_DESACUERDO' : POR_ESTADO[estado];
}
